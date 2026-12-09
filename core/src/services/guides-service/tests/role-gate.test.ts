import { Context, Next } from 'koa'
import request from 'supertest'

// Writes are gated route-bound with requireGuidesAdmin, behind token extraction
// and requireAuth. Both are replaced with a stub that puts the roles from the
// x-roles header on ctx.state.user; requireRole itself is the real
// implementation, and @koa/router matches the path case-insensitively.

// app.ts pulls in modules that need the real utilities exports; the global
// jest setup only stubs a few of them.
jest.mock('@onecore/utilities', () => ({
  ...jest.requireActual('@onecore/utilities'),
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
  generateRouteMetadata: jest.fn(() => ({})),
  loggerMiddlewares: {
    pre: async (_ctx: Context, next: Next) => next(),
    post: async (_ctx: Context, next: Next) => next(),
  },
}))

jest.mock('../../../middlewares/extract-token', () => ({
  extractToken: async (_ctx: Context, next: Next) => next(),
}))

jest.mock('../../../middlewares/keycloak-auth', () => {
  const actual = jest.requireActual('../../../middlewares/keycloak-auth')
  return {
    ...actual,
    requireAuth: async (ctx: Context, next: Next) => {
      const roles = String(ctx.get('x-roles') || '')
        .split(',')
        .filter(Boolean)
      ctx.state.user = { name: 'Anna', realm_access: { roles } }
      return next()
    },
  }
})

import * as communicationAdapter from '../../../adapters/communication-adapter'
import app from '../../../app'

const asReader = { 'x-roles': 'api-access' }

describe('guides-admin role gate', () => {
  it('rejects writes for users without the role, whatever the path casing', async () => {
    const uuid = '3f1d9b3e-1f9a-4f5c-9a6e-2c2a5b6d7e8f'

    const post = await request(app.callback())
      .post('/GUIDES')
      .set(asReader)
      .send({})
    expect(post.status).toBe(403)

    const del = await request(app.callback())
      .delete(`/Guides/${uuid}`)
      .set(asReader)
    expect(del.status).toBe(403)
  })

  it('rejects image writes for users without the role', async () => {
    const uuid = '3f1d9b3e-1f9a-4f5c-9a6e-2c2a5b6d7e8f'

    const addImage = await request(app.callback())
      .post(`/guides/${uuid}/steps/${uuid}/images`)
      .set(asReader)
      .send({})
    expect(addImage.status).toBe(403)

    const delImage = await request(app.callback())
      .delete(`/guides/${uuid}/images/${uuid}`)
      .set(asReader)
    expect(delImage.status).toBe(403)
  })

  it('lets readers through on GET', async () => {
    jest
      .spyOn(communicationAdapter.guides, 'listCategories')
      .mockResolvedValue({ ok: true, data: [] })

    const res = await request(app.callback())
      .get('/guides/categories')
      .set(asReader)

    expect(res.status).toBe(200)
  })

  // Enumerated from the mounted routes so a future /guides write route added
  // without requireGuidesAdmin fails here instead of defaulting to api-access.
  it('gates every mounted non-GET /guides route on the role', async () => {
    const writeMethods = ['POST', 'PUT', 'DELETE']
    const layers = app.middleware.flatMap(
      (mw) =>
        (
          mw as {
            router?: { stack: Array<{ path: string; methods: string[] }> }
          }
        ).router?.stack ?? []
    )
    const guidesWrites = layers.filter(
      (layer) =>
        /^\/guides(\/|$)/.test(layer.path) &&
        layer.methods.some((m) => writeMethods.includes(m))
    )
    // 3 in guides.ts + 2 in images.ts (handlers), plus the 2 image guard layers.
    expect(guidesWrites.length).toBeGreaterThanOrEqual(5)

    for (const layer of guidesWrites) {
      const method = layer.methods
        .find((m) => writeMethods.includes(m))!
        .toLowerCase() as 'post' | 'put' | 'delete'
      const path = layer.path.replace(/:[^/]+/g, 'x')
      const res = await request(app.callback())[method](path).set(asReader)
      expect(res.status).toBe(403)
    }
  })
})
