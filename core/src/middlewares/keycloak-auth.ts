import assert from 'node:assert'
import { Context, Next } from 'koa'
import jwt from 'jsonwebtoken'
import axios from 'axios'
import { errors as joseErrors } from 'jose'
import auth from '../services/auth-service/keycloak'
import { resolveSignature } from '../services/auth-service/signature'
import config from '../common/config'
import { logger } from '@onecore/utilities'

/**
 * Try Keycloak JWKS verification.
 * Sets ctx.state.user on success. Answers 401 for a token that is expired or
 * can't be verified, and 503 when Keycloak's signing keys can't be fetched, so
 * a request never continues without a user.
 */
async function verifyKeycloakToken(ctx: Context, next: Next) {
  if (ctx.state.user) return next()
  assert(
    ctx.state.accessToken,
    'verifyKeycloakToken requires ctx.state.accessToken'
  )

  try {
    const verifiedToken = await auth.jwksService.verifyToken(
      ctx.state.accessToken
    )
    ctx.state.user = {
      id: verifiedToken.sub,
      email: verifiedToken.email,
      name: verifiedToken.name,
      preferred_username: verifiedToken.preferred_username,
      // Xpand employee id (e.g. "YY2333") from the employeeId user attribute.
      // Not the same as signature below.
      // Requires the realm's employeeId token mapper — undefined until the
      // claim is present in the token (MIM-1851).
      employeeId: verifiedToken.employeeId,
      // What the user signs notes with: the signature user attribute (needs
      // the realm's signature token mapper), otherwise abbreviated from name.
      signature: resolveSignature(
        verifiedToken.name,
        verifiedToken.signature,
        verifiedToken.sub
      ),
      source: 'keycloak',
      realm_access: verifiedToken.realm_access,
    }
  } catch (error) {
    if (error instanceof joseErrors.JWTExpired) {
      ctx.status = 401
      ctx.body = { message: 'Token expired' }
      return
    }

    if (error instanceof joseErrors.JWTClaimValidationFailed) {
      logger.error(error, 'Keycloak token claim validation failed')
      ctx.status = 401
      ctx.body = { message: 'Invalid token' }
      return
    }

    // Fetching the signing keys failed: Keycloak is down or unreachable.
    // jose throws its base JOSEError (ERR_JOSE_GENERIC) when the key set
    // response isn't 200 or isn't JSON. Every other JOSEError is about the
    // token, which we can't trust.
    if (
      !(error instanceof joseErrors.JOSEError) ||
      error.code === joseErrors.JOSEError.code ||
      error instanceof joseErrors.JWKSTimeout ||
      error instanceof joseErrors.JWKSInvalid
    ) {
      // Not the raw error: fetching the keys can fail with an AxiosError.
      logger.warn(
        {
          status: axios.isAxiosError(error)
            ? error.response?.status
            : undefined,
          error: error instanceof Error ? error.message : String(error),
        },
        'Keycloak verification failed, service may be down'
      )
      ctx.status = 503
      ctx.body = { message: 'Authentication service unavailable' }
      return
    }

    // Legacy tokens never get here (see requireAuth), so this is a token signed
    // by a key Keycloak no longer has (e.g. after a key rotation), signed
    // elsewhere, or malformed.
    logger.info(
      { code: error.code, path: ctx.path },
      'Keycloak token could not be verified'
    )
    ctx.status = 401
    ctx.body = { message: 'Invalid token' }
    return
  }

  return next()
}

/**
 * Legacy JWT verification (tokens from /auth/generatetoken).
 * Passes through if ctx.state.user is already set.
 * TODO: Remove when internal portal uses Keycloak.
 */
async function verifyLegacyJwt(ctx: Context, next: Next) {
  if (ctx.state.user) return next()
  assert(
    ctx.state.accessToken,
    'verifyLegacyJwt requires ctx.state.accessToken'
  )

  try {
    const decoded = jwt.verify(ctx.state.accessToken, config.auth.secret) as {
      sub: string
      username: string
    }
    ctx.state.user = {
      id: decoded.sub,
      username: decoded.username,
      source: 'legacy-jwt',
      // REMOVE WHEN INTERNAL PORTAL USES KEYCLOAK
      realm_access: { roles: ['api-access'] },
      //TODO: Fix auth in internal portal to use keycloak! we cannot support roles in legacy tokens without a major refactor, so we just give them api-access for now
    }
    return next()
  } catch (error) {
    logger.error(error, 'Authentication error:')
    ctx.status = 401
    ctx.body = { message: 'Authentication required' }
  }
}

/**
 * Peek at the JWT header to determine token type without verifying.
 * Legacy tokens (from /auth/generateToken) use HS256,
 * Keycloak tokens use RS256/asymmetric algorithms.
 */
function isLegacyToken(token: string): boolean {
  try {
    const header = JSON.parse(
      Buffer.from(token.split('.')[0], 'base64url').toString()
    )
    return header.alg === 'HS256'
  } catch {
    return false
  }
}

/**
 * Middleware to protect routes. Must run after extractToken.
 * Routes legacy (HS256) tokens directly to legacy verification,
 * Keycloak tokens to JWKS verification.
 */
export const requireAuth = async (ctx: Context, next: Next) => {
  if (!ctx.state.accessToken) {
    ctx.status = 401
    // Browsers set Sec-Fetch-Mode automatically; machine clients don't.
    // Send the Basic auth challenge for non-browser clients to avoid
    if (!ctx.get('Sec-Fetch-Mode')) {
      ctx.set('WWW-Authenticate', 'Basic')
    }
    ctx.body = { message: 'Authentication required' }
    return
  }

  if (isLegacyToken(ctx.state.accessToken)) {
    await verifyLegacyJwt(ctx, next)
  } else {
    await verifyKeycloakToken(ctx, next)
  }
}

// Middleware to check for specific Keycloak realm roles.
// Must run after requireAuth.
export const requireRole = (requiredRoles: string | string[]) => {
  const roles = Array.isArray(requiredRoles) ? requiredRoles : [requiredRoles]

  return async (ctx: Context, next: Next) => {
    assert(
      ctx.state.user,
      'requireRole middleware must run after requireAuth — ctx.state.user is not set'
    )

    try {
      const userRoles: string[] = ctx.state.user?.realm_access?.roles || []
      const hasRequiredRole = roles.some((role) => userRoles.includes(role))

      if (!hasRequiredRole) {
        ctx.status = 403
        ctx.body = { message: 'Insufficient permissions' }
        return
      }

      return next()
    } catch (error) {
      logger.error(error, 'Role verification error:')
      ctx.status = 403
      ctx.body = { message: 'Insufficient permissions' }
    }
  }
}
