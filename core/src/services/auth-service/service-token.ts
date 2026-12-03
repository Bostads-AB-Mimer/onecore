import crypto from 'node:crypto'
import axios from 'axios'
import * as jose from 'jose'
import { logger, loggingStorage } from '@onecore/utilities'
import config from '../../common/config'

/**
 * Tokens core attaches to its calls to the services.
 *
 * - A request made by a staff member who logged in through core's login
 *   client: the staff member's token is exchanged (Keycloak standard token
 *   exchange) for one whose only audience is the services. The services can
 *   then check the staff member's own roles.
 * - Every other request (legacy tokens, partners using Basic auth, jobs):
 *   core's own client-credentials token, which carries no staff member.
 *
 * Off unless `auth.keycloak.serviceTokens.clientId` is set.
 */

/** The per-request store the logging middleware creates (AsyncLocalStorage). */
type RequestStore = { correlationId?: string; keycloakUserToken?: string }

// Renew this long before a token expires, so it can't lapse in flight.
const RENEW_MARGIN_MS = 30_000

// The request waits for this, and when Keycloak is down it can't succeed
// anyway, so fail fast rather than hold the caller.
const TOKEN_REQUEST_TIMEOUT_MS = 3_000

type CachedToken = { value: string; expiresAt: number }

export class ServiceTokenError extends Error {
  constructor(
    message: string,
    readonly kind: 'exchange' | 'client-credentials'
  ) {
    super(message)
    this.name = 'ServiceTokenError'
  }
}

const settings = () => config.auth.keycloak.serviceTokens

export const serviceTokensEnabled = (): boolean => Boolean(settings()?.clientId)

const tokenEndpoint = () =>
  `${config.auth.keycloak.url}/realms/${config.auth.keycloak.realm}/protocol/openid-connect/token`

/**
 * Remembers the staff member's Keycloak token for the rest of this request,
 * so service calls made while handling it can carry the staff member.
 * Call after the token has been verified.
 */
export const rememberUserToken = (token: string) => {
  const store = loggingStorage.getStore() as RequestStore | undefined
  if (store) store.keycloakUserToken = token
}

const currentUserToken = (): string | undefined =>
  (loggingStorage.getStore() as RequestStore | undefined)?.keycloakUserToken

const expiresAt = (token: string): number => {
  const { exp } = jose.decodeJwt(token)
  if (typeof exp !== 'number') {
    throw new ServiceTokenError('Token has no exp claim', 'exchange')
  }
  return exp * 1000
}

const postToTokenEndpoint = async (
  params: Record<string, string>,
  kind: ServiceTokenError['kind']
): Promise<string> => {
  try {
    const res = await axios.post<{ access_token?: string }>(
      tokenEndpoint(),
      new URLSearchParams(params),
      {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: TOKEN_REQUEST_TIMEOUT_MS,
        // leasing-adapter lowers the process-wide default; be explicit.
        validateStatus: (status) => status >= 200 && status < 300,
      }
    )
    if (!res.data.access_token) {
      throw new ServiceTokenError('No access_token in response', kind)
    }
    return res.data.access_token
  } catch (err: unknown) {
    if (err instanceof ServiceTokenError) throw err
    const status = axios.isAxiosError(err) ? err.response?.status : undefined
    const error = axios.isAxiosError(err)
      ? (err.response?.data as { error?: string } | undefined)?.error
      : undefined
    // No status means Keycloak didn't answer (down, timeout); a status means
    // it refused.
    logger.error(
      { status, error, kind },
      'service-token: token request to Keycloak failed'
    )
    throw new ServiceTokenError(`Token request failed: ${kind}`, kind)
  }
}

// --- core's own client-credentials token ---

let ownToken: CachedToken | null = null
let ownTokenInFlight: Promise<string> | null = null

const clientCredentialsToken = async (): Promise<string> => {
  if (ownToken && Date.now() < ownToken.expiresAt - RENEW_MARGIN_MS) {
    return ownToken.value
  }
  if (!ownTokenInFlight) {
    const { clientId, clientSecret } = settings()
    ownTokenInFlight = postToTokenEndpoint(
      {
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
      },
      'client-credentials'
    )
      .then((value) => {
        ownToken = { value, expiresAt: expiresAt(value) }
        return value
      })
      .finally(() => (ownTokenInFlight = null))
  }
  return ownTokenInFlight
}

// --- exchanged staff tokens ---

// Keyed by a hash of the staff member's token, so a cache dump holds no
// usable subject token, and a new login token gets a new exchange.
const exchanged = new Map<string, CachedToken>()
const exchangesInFlight = new Map<string, Promise<string>>()

const sweepExpired = (now: number) => {
  for (const [key, cached] of exchanged) {
    if (now >= cached.expiresAt - RENEW_MARGIN_MS) exchanged.delete(key)
  }
}

const exchangeUserToken = async (subjectToken: string): Promise<string> => {
  const key = crypto.createHash('sha256').update(subjectToken).digest('hex')
  const now = Date.now()
  const cached = exchanged.get(key)
  if (cached && now < cached.expiresAt - RENEW_MARGIN_MS) return cached.value

  const pending = exchangesInFlight.get(key)
  if (pending) return pending

  const { audience, scope } = settings()
  const started = Date.now()
  const request = postToTokenEndpoint(
    {
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      // The login client may exchange tokens issued to itself without being
      // in their audience (Keycloak's "own token" rule).
      client_id: config.auth.keycloak.clientId,
      client_secret: config.auth.keycloak.clientSecret,
      subject_token: subjectToken,
      subject_token_type: 'urn:ietf:params:oauth:token-type:access_token',
      // Both are needed: `scope` makes the services audience available
      // (optional client scope), `audience` narrows the token to it.
      audience,
      scope,
    },
    'exchange'
  )
    .then((value) => {
      sweepExpired(Date.now())
      exchanged.set(key, { value, expiresAt: expiresAt(value) })
      logger.info(
        { durationMs: Date.now() - started, cached: exchanged.size },
        'service-token: exchanged staff token'
      )
      return value
    })
    .finally(() => exchangesInFlight.delete(key))
  exchangesInFlight.set(key, request)
  return request
}

const issuedToLoginClient = (token: string): boolean => {
  try {
    return jose.decodeJwt(token).azp === config.auth.keycloak.clientId
  } catch {
    return false
  }
}

/**
 * The token to attach to a service call made while handling the current
 * request, or undefined when service tokens are off.
 *
 * Throws ServiceTokenError when Keycloak refuses. A failed exchange never
 * falls back to core's own token: that would turn a staff call into a
 * service call, which routes may treat more permissively.
 */
export const getServiceToken = async (): Promise<string | undefined> => {
  if (!serviceTokensEnabled()) return undefined

  const userToken = currentUserToken()
  // A partner's Basic-auth token is also a Keycloak token, but issued to the
  // partner's own client; only the login client's tokens can be exchanged.
  if (
    settings().exchangeEnabled === true &&
    userToken &&
    issuedToLoginClient(userToken)
  ) {
    return exchangeUserToken(userToken)
  }
  return clientCredentialsToken()
}

/** For tests. */
export const resetServiceTokenCache = () => {
  ownToken = null
  ownTokenInFlight = null
  exchanged.clear()
  exchangesInFlight.clear()
}
