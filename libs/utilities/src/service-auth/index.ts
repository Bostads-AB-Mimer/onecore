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
  /** Paths that never need a token. Matched exactly, case-insensitively. */
  exemptPaths?: string[]
  /** For tests: replaces the remote key set built from `jwksUrl`. */
  keySet?: JWTVerifyGetKey
}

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

const DEFAULT_EXEMPT_PATHS = ['/health', '/swagger', '/swagger.json']

type RejectionReason =
  | 'missing-token'
  | 'expired'
  | 'invalid-claims'
  | 'invalid-token'
  | 'unknown-client'
  | 'audience-not-exclusive'

export const parseServiceAuthMode = (value: unknown): ServiceAuthMode =>
  value === 'log' || value === 'enforce' ? value : 'off'

/** Splits a comma-separated config value into trimmed, non-empty entries. */
export const parseClientList = (value: unknown): string[] =>
  typeof value === 'string'
    ? value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : Array.isArray(value)
      ? value.filter((v): v is string => typeof v === 'string')
      : []

const realmRoles = (payload: JWTPayload): string[] => {
  const access = payload.realm_access
  if (typeof access !== 'object' || access === null) return []
  const roles = (access as { roles?: unknown }).roles
  return Array.isArray(roles)
    ? roles.filter((r): r is string => typeof r === 'string')
    : []
}

/**
 * Whether a verification error means the signing keys couldn't be fetched
 * (Keycloak down or unreachable) rather than a bad token. Same split as
 * core's own Keycloak verifier.
 */
const isKeySetUnavailable = (error: unknown): boolean =>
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

export const serviceAuth = (options: ServiceAuthOptions): Middleware => {
  const { mode } = options
  if (mode === 'off') {
    return async (ctx: Context, next: Next) => {
      ctx.state.serviceAuthMode = mode
      return next()
    }
  }

  const keySet =
    options.keySet ??
    createRemoteJWKSet(new URL(options.jwksUrl), {
      // Keys are refetched when a token names an unknown key id (rotation),
      // so there is no reason to expire them on a timer.
      cacheMaxAge: Infinity,
    })
  const exempt = new Set(
    (options.exemptPaths ?? DEFAULT_EXEMPT_PATHS).map((p) => p.toLowerCase())
  )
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
    if (exempt.has(ctx.path.toLowerCase())) return next()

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
 * Route guard on the caller `serviceAuth` set. A staff caller needs `role`.
 * A service caller (core's own token, no staff member behind it) is refused
 * unless the route opts in with `allowService`.
 */
export const requireCallerRole = (
  role: string,
  options: { allowService?: boolean } = {}
): Middleware => {
  return async (ctx: Context, next: Next) => {
    const mode = parseServiceAuthMode(ctx.state.serviceAuthMode)
    if (mode === 'off') return next()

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
      // serviceAuth didn't run before this guard: a wiring fault, not the caller's.
      ctx.status = 401
      ctx.set(SERVICE_AUTH_HEADER, SERVICE_AUTH_REJECTED)
      ctx.body = { error: 'unauthorized', reason: 'missing-token' }
      return
    }
    ctx.status = 403
    ctx.body = { error: 'forbidden', reason: 'insufficient-role' }
  }
}
