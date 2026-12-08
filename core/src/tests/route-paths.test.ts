import KoaRouter from '@koa/router'
import { Context, Next } from 'koa'
import request from 'supertest'

// The role gate (route-roles.ts) picks the role by path, which only holds while
// routes have absolute paths. Token extraction and requireAuth are replaced
// with a stub that puts the roles from the x-roles header on ctx.state.user;
// requireRole and the gate are the real implementations.

jest.mock('@onecore/utilities', () => ({
  ...jest.requireActual('@onecore/utilities'),
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
  generateRouteMetadata: jest.fn(() => ({})),
  loggerMiddlewares: {
    pre: async (_ctx: Context, next: Next) => next(),
    post: async (_ctx: Context, next: Next) => next(),
  },
}))

jest.mock('../middlewares/extract-token', () => ({
  extractToken: async (_ctx: Context, next: Next) => next(),
}))

jest.mock('../middlewares/keycloak-auth', () => {
  const actual = jest.requireActual('../middlewares/keycloak-auth')
  return {
    ...actual,
    requireAuth: async (ctx: Context, next: Next) => {
      const roles = String(ctx.get('x-roles') || '')
        .split(',')
        .filter(Boolean)
      ctx.state.user = { realm_access: { roles } }
      return next()
    },
  }
})

import app from '../app'

describe('route paths', () => {
  it('all start with a literal segment', () => {
    // Arrange: router.routes() exposes its router on the middleware it returns.
    const paths = app.middleware.flatMap(
      (mw) =>
        (mw as { router?: KoaRouter }).router?.stack.map((layer) =>
          String(layer.path)
        ) ?? []
    )

    // Act: a path that starts with a wildcard or a parameter ('(.*)/x',
    // '/:id/x', '/(.*)/x') would also match under another role's prefix.
    const matchingUnderAnyPrefix = paths.filter(
      (path) => !/^\/[^/:(*]+/.test(path)
    )

    // Assert
    expect(paths.length).toBeGreaterThan(100)
    expect(matchingUnderAnyPrefix).toEqual([])
  })

  // Each path is another route's path behind the prefix that a narrow role is
  // gated on. No route is registered there, so the role gate lets the request
  // through and the router answers 404.
  it.each([
    ['infobip-webhook', 'post', '/webhooks/infobip/sendBulkSms'],
    // /scan-receipt(.*) passes a GET on, so it must not land on GET /files.
    ['scanner-upload', 'get', '/scan-receipt/files'],
    ['contacts:read', 'get', '/v1/contacts/x/communication-log/dispatches/1'],
    ['contacts:write', 'post', '/v1/contacts/x/sendBulkSms'],
    ['csc:get', 'get', '/leases/for-csc/x/communication-log/dispatches/1'],
    ['invoice-notify:post', 'post', '/invoices/notify-batch/x/sendBulkSms'],
    [
      'tenant-notifications:lease-termination',
      'post',
      '/v1/tenant-notifications/lease-termination-confirmation/x/sendBulkSms',
    ],
    ['invoice-channels:read', 'post', '/invoice-channels/x/sendBulkSms'],
  ])(
    'keep a %s account to its own routes (%s %s)',
    async (role, method, path) => {
      // Act
      const res = await request(app.callback())
        [method as 'get' | 'post'](path)
        .set('x-roles', role)

      // Assert
      expect(res.status).toBe(404)
    }
  )

  it('serves health only at /health', async () => {
    // Act: no roles, as for the public health route.
    const res = await request(app.callback()).get('/x/health')

    // Assert: not the public route, so it needs api-access like everything else.
    expect(res.status).toBe(403)
  })
})
