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
 *   then check the staff member's own roles. Only while `audience` is set.
 * - Every other request (legacy tokens, partners using Basic auth, jobs):
 *   core's own client-credentials token, which carries no staff member.
 *
 * Off unless `auth.keycloak.serviceTokens.clientId` is set.
 *
 * When Keycloak can't give a new token, a cached one is used until it
 * expires, even once it is due for renewal. Without one, the call goes out
 * without a token rather than failing in core:a service in `log` mode lets it through, and one in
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
// for this long, so service calls don't each wait for the timeout. Tokens
// already cached are still used until they expire, even inside the renew
// margin.
const UNREACHABLE_BACKOFF_MS = 10_000

type TokenKind = 'exchange' | 'client-credentials'
type CachedToken = { value: string; expiresAt: number; fetchedAt: number }

// A token Keycloak issued this recently is not evicted when a service
// refuses it: a new one would be refused the same way (the service is
// misconfigured), and evicting it would mean a token request per call.
const MIN_AGE_TO_EVICT_MS = 10_000

const settings = () => config.auth.keycloak.serviceTokens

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

// Core's own token under one key; exchanged tokens under a hash of the staff
// member's token, so the map holds no staff token and a new login token gets
// a new exchange. The cached values themselves are usable service tokens.
const OWN_TOKEN_KEY = 'client-credentials'
const cache = new Map<string, CachedToken>()
const inFlight = new Map<string, Promise<string | undefined>>()
let keycloakUnreachableUntil = 0

const isFresh = (cached: CachedToken, now: number) =>
  now < cached.expiresAt - RENEW_MARGIN_MS

/**
 * The token cached under `key` if it has not expired yet, even when it is
 * due for renewal: while a renewal can't be had, it beats sending none.
 */
const unexpired = (key: string, now: number): string | undefined => {
  const cached = cache.get(key)
  return cached && now < cached.expiresAt ? cached.value : undefined
}

const expiresAt = (token: string): number | undefined => {
  try {
    const { exp } = jose.decodeJwt(token)
    return typeof exp === 'number' ? exp * 1000 : undefined
  } catch {
    return undefined
  }
}

/** Asks Keycloak for a token. Logs and returns undefined on any failure. */
const requestToken = async (
  params: Record<string, string>,
  kind: TokenKind
): Promise<CachedToken | undefined> => {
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
    const value = res.data.access_token
    const exp = value ? expiresAt(value) : undefined
    if (!value || exp === undefined) {
      logger.error(
        { kind },
        'service-token: Keycloak answered without a usable token'
      )
      return undefined
    }
    return { value, expiresAt: exp, fetchedAt: Date.now() }
  } catch (err: unknown) {
    const status = axios.isAxiosError(err) ? err.response?.status : undefined
    const error = axios.isAxiosError(err)
      ? // Keycloak's OAuth error body; only `error` is read, if present.
        (err.response?.data as { error?: string } | undefined)?.error
      : undefined
    // No status means Keycloak didn't answer (down, timeout); a status means
    // it refused, which is about this request only.
    if (status === undefined) {
      keycloakUnreachableUntil = Date.now() + UNREACHABLE_BACKOFF_MS
    }
    logger.error(
      { status, error, kind },
      'service-token: token request to Keycloak failed'
    )
    return undefined
  }
}

/**
 * The cached token under `key` while it is fresh, else one fetched from
 * Keycloak, shared by every caller asking for the same key meanwhile. When
 * no new token can be had (Keycloak backed off, or the request failed), the
 * cached one is still returned until it expires.
 */
const cachedToken = (
  key: string,
  kind: TokenKind,
  params: Record<string, string>
): Promise<string | undefined> => {
  const now = Date.now()
  const cached = cache.get(key)
  if (cached && isFresh(cached, now)) return Promise.resolve(cached.value)

  const pending = inFlight.get(key)
  if (pending) return pending

  if (now < keycloakUnreachableUntil) {
    return Promise.resolve(unexpired(key, now))
  }

  const request = requestToken(params, kind)
    .then((token) => {
      // Date.now() again: the request may have taken up to its timeout.
      if (!token) return unexpired(key, Date.now())
      // Only expired entries: one that is merely due for renewal may still
      // be needed if its own renewal fails.
      for (const [k, c] of cache) if (Date.now() >= c.expiresAt) cache.delete(k)
      cache.set(key, token)
      logger.info(
        { kind, durationMs: Date.now() - now, cached: cache.size },
        'service-token: fetched token'
      )
      return token.value
    })
    .finally(() => inFlight.delete(key))
  inFlight.set(key, request)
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
  const { clientId, clientSecret, audience, scope } = settings()
  if (!clientId) return undefined

  const userToken = requestStore()?.keycloakUserToken
  // A partner's Basic-auth token is also a Keycloak token, but issued to the
  // partner's own client; only the login client's tokens can be exchanged.
  const exchange =
    Boolean(audience) &&
    userToken !== undefined &&
    issuedToLoginClient(userToken)
  const kind: TokenKind = exchange ? 'exchange' : 'client-credentials'

  const token =
    exchange && userToken
      ? await cachedToken(
          crypto.createHash('sha256').update(userToken).digest('hex'),
          kind,
          {
            grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
            // The login client may exchange tokens issued to itself without
            // being in their audience (Keycloak's "own token" rule).
            client_id: config.auth.keycloak.clientId,
            client_secret: config.auth.keycloak.clientSecret,
            subject_token: userToken,
            subject_token_type: 'urn:ietf:params:oauth:token-type:access_token',
            // Both are needed: `scope` makes the services audience available
            // (optional client scope), `audience` narrows the token to it.
            audience,
            scope,
          }
        )
      : await cachedToken(OWN_TOKEN_KEY, kind, {
          grant_type: 'client_credentials',
          client_id: clientId,
          client_secret: clientSecret,
        })

  if (!token) {
    logger.warn(
      { kind, keycloakUnreachable: Date.now() < keycloakUnreachableUntil },
      'service-token: sending the call without a token'
    )
  }
  return token
}

/**
 * For a service response carrying the service-auth rejection header: evicts
 * the token that was sent, so the next call fetches a new one instead of
 * reusing it until it expires (after a signing-key rotation, or a change to
 * the issuer or audience the service expects), and logs. A token fetched in
 * the last few seconds is kept: see MIN_AGE_TO_EVICT_MS.
 *
 * The caller maps the response to 502, never 401, which a frontend would
 * take as "logged out".
 */
export const handleServiceAuthRejection = (
  sentToken: string | undefined,
  details: { service: string; method: string; path: string; status: number }
) => {
  if (sentToken) {
    const now = Date.now()
    for (const [key, cached] of cache) {
      if (
        cached.value === sentToken &&
        now - cached.fetchedAt >= MIN_AGE_TO_EVICT_MS
      ) {
        cache.delete(key)
      }
    }
  }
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
  cache.clear()
  inFlight.clear()
}
