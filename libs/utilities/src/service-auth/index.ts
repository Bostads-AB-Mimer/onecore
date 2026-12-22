import type { Context, Middleware, Next } from 'koa'
import { createRemoteJWKSet, errors as joseErrors, jwtVerify } from 'jose'
import type { JWTPayload, JWTVerifyGetKey } from 'jose'
import { logger } from '../logging/logger'

/**
 * Service-side check of the Keycloak token core attaches to service calls.
 *
 * - `off`: does nothing. The default, so wiring it into a service changes
 *   nothing until an environment turns it on.
 * - `log`: verifies and logs what it would have rejected, but lets every
 *   request through.
 * - `enforce`: rejects requests without a valid token meant for this service.
 *
 * Why and how, with core's side: core/src/adapters/DOCS_Service_Auth.md.
 */
export type ServiceAuthMode = 'off' | 'log' | 'enforce'

export type ServiceAuthOptions = {
  mode: ServiceAuthMode
  /** Expected `iss`, e.g. https://auth.example/realms/onecore */
  issuer: string
  jwksUrl: string
  /** Expected `aud`: the services' shared audience client. */
  audience: string
  /** `azp` values of tokens that carry a staff member (exchanged by core). */
  userClients: string[]
  /** `azp` values of tokens that carry only a service identity (core's own). */
  serviceClients: string[]
  /** For tests: replaces the remote key set built from `jwksUrl`. */
  keySet?: JWTVerifyGetKey
}

// How often the signing keys are refetched in the background, so a key
// Keycloak has removed stops verifying within this time. Same as jose's
// default cache age.
const KEY_REFRESH_INTERVAL_MS = 10 * 60 * 1000

export type ServiceCaller =
  | { kind: 'user'; client: string; sub: string; roles: string[] }
  | { kind: 'service'; client: string }

/**
 * Set on responses that service auth rejected, so core can tell "my own
 * service token was refused" (a wiring fault, mapped to 502) from a 401 the
 * route itself returned.
 */
export const SERVICE_AUTH_HEADER = 'x-onecore-service-auth'
export const SERVICE_AUTH_REJECTED = 'rejected'

// Paths that never need a token (core's health check calls /health; the
// API docs are /swagger.json, or /openapi.json in the koa-okapi-router
// services). Matched exactly, case-insensitively.
const EXEMPT_PATHS = new Set([
  '/health',
  '/swagger',
  '/swagger.json',
  '/openapi.json',
])

/**
 * Whether `serviceAuth` lets a request to `path` (relative to the service's
 * root) through without a token. Core uses it to send none there.
 */
export const isServiceAuthExemptPath = (path: string): boolean =>
  EXEMPT_PATHS.has(path.toLowerCase())

type RejectionReason =
  | 'missing-token'
  | 'expired'
  | 'invalid-claims'
  | 'invalid-token'
  | 'unknown-client'
  | 'audience-not-exclusive'

const isServiceAuthMode = (value: unknown): value is ServiceAuthMode =>
  value === 'off' || value === 'log' || value === 'enforce'

/**
 * Reads the mode from config: empty means `off`. Anything else unrecognised
 * throws, so a typo fails at startup instead of silently turning auth off.
 */
export const parseServiceAuthMode = (value: string): ServiceAuthMode => {
  const mode = value.trim() || 'off'
  if (!isServiceAuthMode(mode)) {
    throw new Error(
      `Invalid service auth mode "${value}": expected off, log or enforce`
    )
  }
  return mode
}

/** Splits a comma-separated config value into trimmed, non-empty entries. */
export const parseClientList = (value: string): string[] =>
  value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

const realmRoles = (payload: JWTPayload): string[] => {
  const access = payload.realm_access
  if (typeof access !== 'object' || access === null) return []
  // Narrowed to a non-null object above; `roles` is checked below.
  const roles = (access as { roles?: unknown }).roles
  return Array.isArray(roles)
    ? roles.filter((r): r is string => typeof r === 'string')
    : []
}

/**
 * Whether a jose verification error means the signing keys couldn't be
 * fetched (Keycloak down or unreachable) rather than a bad token. jose throws
 * its base JOSEError (ERR_JOSE_GENERIC) when the key set response isn't 200
 * or isn't JSON. Every other JOSEError is about the token, which can't be
 * trusted.
 */
export const isKeySetUnavailable = (error: unknown): boolean =>
  !(error instanceof joseErrors.JOSEError) ||
  error.code === joseErrors.JOSEError.code ||
  error instanceof joseErrors.JWKSTimeout ||
  error instanceof joseErrors.JWKSInvalid

const rejectionReason = (error: unknown): RejectionReason => {
  if (error instanceof joseErrors.JWTExpired) return 'expired'
  if (error instanceof joseErrors.JWTClaimValidationFailed)
    return 'invalid-claims'
  return 'invalid-token'
}

/**
 * Whether the token is meant for the services and nothing else. An exchanged
 * staff token always is. A login token that asked for the services scope
 * itself also carries `account`, and must not be usable here without going
 * through core's exchange.
 */
const onlyAudience = (payload: JWTPayload, audience: string): boolean =>
  payload.aud === audience ||
  (Array.isArray(payload.aud) &&
    payload.aud.length === 1 &&
    payload.aud[0] === audience)

const bearerToken = (ctx: Context): string | undefined => {
  const header = ctx.get('Authorization')
  return header.startsWith('Bearer ')
    ? header.slice('Bearer '.length)
    : undefined
}

/**
 * Refetches a remote key set on a timer, keeping the keys it has when a
 * refetch fails. Exported for tests.
 */
export const keepKeySetFresh = (
  keySet: { reload: () => Promise<void> },
  intervalMs: number = KEY_REFRESH_INTERVAL_MS
): ReturnType<typeof setInterval> => {
  const timer = setInterval(() => {
    keySet.reload().catch((error: unknown) => {
      logger.warn(
        { error: error instanceof Error ? error.message : String(error) },
        'service-auth: could not refresh signing keys, keeping the current ones'
      )
    })
  }, intervalMs)
  // Never keep the process alive just to refresh keys.
  timer.unref()
  return timer
}

/**
 * The signing keys from Keycloak.
 *
 * jose's own cache age would, once passed, refetch on every request and
 * reject every token while the refetch fails, so a Keycloak outage would take
 * the service down. Instead the cache never expires on its own (a token
 * naming an unknown key id still triggers a refetch, which covers rotation),
 * and a background refresh drops keys Keycloak has removed. While Keycloak is
 * down, the last keys fetched keep working.
 */
const remoteKeySet = (jwksUrl: string): JWTVerifyGetKey => {
  const keySet = createRemoteJWKSet(new URL(jwksUrl), {
    cacheMaxAge: Infinity,
  })
  keepKeySetFresh(keySet)
  return keySet
}

export const serviceAuth = (options: ServiceAuthOptions): Middleware => {
  const { mode } = options
  if (mode === 'off') {
    return async (ctx: Context, next: Next) => {
      ctx.state.serviceAuthMode = mode
      return next()
    }
  }

  const keySet = options.keySet ?? remoteKeySet(options.jwksUrl)
  const userClients = new Set(options.userClients)
  const serviceClients = new Set(options.serviceClients)

  const reject = (ctx: Context, reason: RejectionReason, next: Next) => {
    logger.warn(
      { path: ctx.path, method: ctx.method, reason, mode },
      mode === 'enforce'
        ? 'service-auth: request rejected'
        : 'service-auth: request would be rejected'
    )
    if (mode === 'log') return next()
    ctx.status = 401
    ctx.set(SERVICE_AUTH_HEADER, SERVICE_AUTH_REJECTED)
    ctx.body = { error: 'unauthorized', reason }
  }

  return async (ctx: Context, next: Next) => {
    ctx.state.serviceAuthMode = mode
    if (isServiceAuthExemptPath(ctx.path)) return next()

    const token = bearerToken(ctx)
    if (!token) return reject(ctx, 'missing-token', next)

    let payload: JWTPayload
    try {
      ;({ payload } = await jwtVerify(token, keySet, {
        issuer: options.issuer,
        audience: options.audience,
      }))
    } catch (error: unknown) {
      if (isKeySetUnavailable(error)) {
        logger.error(
          {
            path: ctx.path,
            error: error instanceof Error ? error.message : String(error),
          },
          'service-auth: signing keys unavailable'
        )
        if (mode === 'log') return next()
        ctx.status = 503
        ctx.body = { error: 'unavailable', reason: 'auth-keys-unavailable' }
        return
      }
      return reject(ctx, rejectionReason(error), next)
    }

    const client = typeof payload.azp === 'string' ? payload.azp : ''
    let caller: ServiceCaller
    if (userClients.has(client) && typeof payload.sub === 'string') {
      if (!onlyAudience(payload, options.audience)) {
        return reject(ctx, 'audience-not-exclusive', next)
      }
      caller = {
        kind: 'user',
        client,
        sub: payload.sub,
        roles: realmRoles(payload),
      }
    } else if (serviceClients.has(client)) {
      // A service token carries the realm's default roles too; they are not a
      // staff member's permissions, so they are deliberately dropped.
      caller = { kind: 'service', client }
    } else {
      return reject(ctx, 'unknown-client', next)
    }

    ctx.state.caller = caller
    logger.info(
      {
        path: ctx.path,
        method: ctx.method,
        // Not `caller`: pino-pretty reserves that key.
        serviceCaller:
          caller.kind === 'user'
            ? { kind: caller.kind, client: caller.client, sub: caller.sub }
            : caller,
      },
      'service-auth: caller'
    )
    return next()
  }
}

/**
 * The service-auth settings as a service reads them from its config: every
 * value a string, as environment variables give them (`SERVICE_AUTH__*`).
 */
export type ServiceAuthSettings = {
  /** `off`, `log` or `enforce`; empty means `off`. */
  mode: string
  issuer: string
  jwksUrl: string
  audience: string
  /** Comma-separated `azp` values of exchanged staff tokens. */
  userClients: string
  /** Comma-separated `azp` values of core's own client-credentials tokens. */
  serviceClients: string
}

/**
 * `serviceAuth` built from a service's config. Mount it after the routes
 * that must stay public and the logger middlewares (its log lines carry
 * their correlation id), ahead of the body parser and the API routes.
 * Throws at startup in `log` or `enforce` when the issuer, audience or key
 * set URL is empty, or when neither client list names a client.
 */
export const serviceAuthFromConfig = (
  settings: ServiceAuthSettings,
  /** For tests: replaces the remote key set built from `jwksUrl`. */
  keySet?: JWTVerifyGetKey
): Middleware => {
  const mode = parseServiceAuthMode(settings.mode)
  if (mode !== 'off') {
    // jose skips the issuer and audience checks when given an empty string,
    // so a missing setting would quietly weaken the check instead of failing.
    const required = ['issuer', 'audience', 'jwksUrl'] as const
    for (const field of required) {
      if (!settings[field].trim()) {
        throw new Error(`service auth ${field} is not set (mode ${mode})`)
      }
    }
  }
  const userClients = parseClientList(settings.userClients)
  const serviceClients = parseClientList(settings.serviceClients)
  // With no client listed, every token is refused as unknown-client.
  if (mode !== 'off' && userClients.length + serviceClients.length === 0) {
    throw new Error(
      `service auth has no user or service clients (mode ${mode})`
    )
  }
  return serviceAuth({
    mode,
    issuer: settings.issuer,
    jwksUrl: settings.jwksUrl,
    audience: settings.audience,
    userClients,
    serviceClients,
    keySet,
  })
}

/**
 * Route guard on the caller `serviceAuth` set. A staff caller needs `role`.
 * A service caller (core's own token, no staff member behind it) is refused
 * unless the route opts in with `allowService`.
 */
export const requireCallerRole = (
  role: string,
  options: { allowService?: boolean } = {}
): Middleware => {
  return async (ctx: Context, next: Next) => {
    const mode: unknown = ctx.state.serviceAuthMode
    if (!isServiceAuthMode(mode)) {
      // serviceAuth never ran for this request: the route sits on a router
      // mounted before it, or the service doesn't use it. Fail closed. Not a
      // 401 with the rejection header: core would take that as its token
      // being refused.
      logger.error(
        { path: ctx.path, method: ctx.method, role },
        'service-auth: role check on a route serviceAuth does not cover'
      )
      ctx.status = 500
      ctx.body = { error: 'internal-error', reason: 'service-auth-not-wired' }
      return
    }
    if (mode === 'off') return next()

    // Only serviceAuth sets `caller`, always to a ServiceCaller.
    const caller = ctx.state.caller as ServiceCaller | undefined
    const allowed =
      caller !== undefined &&
      (caller.kind === 'user'
        ? caller.roles.includes(role)
        : options.allowService === true)
    if (allowed) return next()

    logger.warn(
      {
        path: ctx.path,
        method: ctx.method,
        role,
        callerKind: caller?.kind ?? 'none',
        mode,
      },
      mode === 'enforce'
        ? 'service-auth: role check failed'
        : 'service-auth: role check would fail'
    )
    if (mode === 'log') return next()
    if (!caller) {
      // serviceAuth ran but set no caller: the path is in its exempt list. A
      // wiring fault in the service, not the caller's token, so no 401.
      logger.error(
        { path: ctx.path, method: ctx.method, role },
        'service-auth: role check on a path exempt from serviceAuth'
      )
      ctx.status = 500
      ctx.body = { error: 'internal-error', reason: 'service-auth-not-wired' }
      return
    }
    ctx.status = 403
    ctx.body = { error: 'forbidden', reason: 'insufficient-role' }
  }
}
