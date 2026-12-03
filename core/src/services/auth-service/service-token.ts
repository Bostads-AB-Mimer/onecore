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
 *
 * When Keycloak can't give a token, the call goes out without one rather
 * than failing in core: a service in `log` mode lets it through, and one in
 * `enforce` mode refuses it, which core turns into a 502.
 */

/** The per-request store the logging middleware creates (AsyncLocalStorage). */
type RequestStore = { correlationId?: string; keycloakUserToken?: string }

// loggingStorage is typed loosely in @onecore/utilities; core's logging
// middleware is what creates the store, always with this shape.
const requestStore = () => loggingStorage.getStore() as RequestStore | undefined

// Renew this long before a token expires, so it can't lapse in flight.
const RENEW_MARGIN_MS = 30_000

// The request waits for this, and when Keycloak is down it can't succeed
// anyway, so fail fast rather than hold the caller.
const TOKEN_REQUEST_TIMEOUT_MS = 3_000

// After Keycloak doesn't answer at all (down, timeout), don't ask it again
// for this long, so service calls don't each wait for the timeout.
const UNREACHABLE_BACKOFF_MS = 10_000

// A token Keycloak issued this recently is not evicted when a service
// refuses it: a new one would be refused the same way (the service is
// misconfigured), and evicting it would mean a token request per call.
const MIN_AGE_TO_EVICT_MS = 10_000

type CachedToken = { value: string; expiresAt: number; fetchedAt: number }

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
  const store = requestStore()
  if (store) store.keycloakUserToken = token
}

const currentUserToken = (): string | undefined =>
  requestStore()?.keycloakUserToken

let keycloakUnreachableUntil = 0

const toCached = (
  value: string,
  kind: ServiceTokenError['kind']
): CachedToken => {
  let exp: unknown
  try {
    exp = jose.decodeJwt(value).exp
  } catch {
    exp = undefined
  }
  if (typeof exp !== 'number') {
    throw new ServiceTokenError('Token from Keycloak has no readable exp', kind)
  }
  return { value, expiresAt: exp * 1000, fetchedAt: Date.now() }
}

const postToTokenEndpoint = async (
  params: Record<string, string>,
  kind: ServiceTokenError['kind']
): Promise<CachedToken> => {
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
    return toCached(res.data.access_token, kind)
  } catch (err: unknown) {
    if (err instanceof ServiceTokenError) {
      logger.error(
        { kind, error: err.message },
        'service-token: Keycloak answered without a usable token'
      )
      throw err
    }
    const status = axios.isAxiosError(err) ? err.response?.status : undefined
    const error = axios.isAxiosError(err)
      ? // Keycloak's OAuth error body; only `error` is read, if present.
        (err.response?.data as { error?: string } | undefined)?.error
      : undefined
    // No status means Keycloak didn't answer (down, timeout); a status means
    // it refused.
    if (status === undefined) {
      keycloakUnreachableUntil = Date.now() + UNREACHABLE_BACKOFF_MS
    }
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
      .then((token) => {
        ownToken = token
        return token.value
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
    .then((token) => {
      sweepExpired(Date.now())
      exchanged.set(key, token)
      logger.info(
        { durationMs: Date.now() - started, cached: exchanged.size },
        'service-token: exchanged staff token'
      )
      return token.value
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
 * request, or undefined when service tokens are off or Keycloak couldn't
 * give one. Never throws: the call then goes out without a token (see the
 * top of this file).
 *
 * A failed exchange never falls back to core's own token: that would turn a
 * staff call into a service call, which routes may treat more permissively.
 */
export const getServiceToken = async (): Promise<string | undefined> => {
  if (!serviceTokensEnabled()) return undefined

  const userToken = currentUserToken()
  // A partner's Basic-auth token is also a Keycloak token, but issued to the
  // partner's own client; only the login client's tokens can be exchanged.
  const exchange =
    settings().exchangeEnabled === true &&
    userToken !== undefined &&
    issuedToLoginClient(userToken)
  const kind: ServiceTokenError['kind'] = exchange
    ? 'exchange'
    : 'client-credentials'

  if (Date.now() < keycloakUnreachableUntil) {
    logger.warn(
      { kind },
      'service-token: Keycloak unreachable recently, sending the call without a token'
    )
    return undefined
  }
  try {
    return exchange && userToken
      ? await exchangeUserToken(userToken)
      : await clientCredentialsToken()
  } catch (err: unknown) {
    // postToTokenEndpoint has already logged why.
    if (!(err instanceof ServiceTokenError)) throw err
    logger.warn({ kind }, 'service-token: sending the call without a token')
    return undefined
  }
}

/**
 * Drops a cached token a service has refused, so the next call fetches a new
 * one (after a signing-key rotation, say) instead of reusing it until it
 * expires. A token fetched in the last few seconds is kept: see
 * MIN_AGE_TO_EVICT_MS.
 */
export const invalidateServiceToken = (token: string) => {
  const now = Date.now()
  const evictable = (cached: CachedToken) =>
    cached.value === token && now - cached.fetchedAt >= MIN_AGE_TO_EVICT_MS
  if (ownToken && evictable(ownToken)) ownToken = null
  for (const [key, cached] of exchanged) {
    if (evictable(cached)) exchanged.delete(key)
  }
}

/**
 * For a service response carrying the service-auth rejection header: evicts
 * the token that was sent, if any, and logs. The caller maps the response to
 * 502, never 401, which a frontend would take as "logged out".
 */
export const handleServiceAuthRejection = (
  sentToken: string | undefined,
  details: { service: string; method: string; path: string; status: number }
) => {
  if (sentToken) invalidateServiceToken(sentToken)
  logger.error(
    details,
    sentToken
      ? 'service-token: service rejected the service token'
      : 'service-token: service rejected a call sent without a service token'
  )
}

/** For tests. */
export const resetServiceTokenCache = () => {
  keycloakUnreachableUntil = 0
  ownToken = null
  ownTokenInFlight = null
  exchanged.clear()
  exchangesInFlight.clear()
}
