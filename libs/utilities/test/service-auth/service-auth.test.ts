import http from 'http'
import type { AddressInfo } from 'net'
import Koa from 'koa'
import {
  SignJWT,
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  type JWTPayload,
  type JWTVerifyGetKey,
  type KeyLike,
} from 'jose'

import {
  requireCallerRole,
  serviceAuth,
  parseClientList,
  parseServiceAuthMode,
  SERVICE_AUTH_HEADER,
  type ServiceAuthMode,
  type ServiceCaller,
} from '../../src/service-auth'

const ISSUER = 'http://kc.test/realms/poc'
const AUDIENCE = 'services'

let privateKey: KeyLike
let otherKey: KeyLike
let keySet: JWTVerifyGetKey

beforeAll(async () => {
  const pair = await generateKeyPair('RS256')
  privateKey = pair.privateKey
  otherKey = (await generateKeyPair('RS256')).privateKey
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256' }
  keySet = createLocalJWKSet({ keys: [jwk] })
})

const sign = (
  claims: JWTPayload,
  opts: { key?: KeyLike; exp?: string | number } = {}
) =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(typeof claims.iss === 'string' ? claims.iss : ISSUER)
    .setAudience(claims.aud ?? AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? '5m')
    .sign(opts.key ?? privateKey)

const userToken = (roles: string[], extra: JWTPayload = {}) =>
  sign({ azp: 'login', sub: 'user-1', realm_access: { roles }, ...extra })
const serviceToken = (extra: JWTPayload = {}) =>
  sign({
    azp: 'core',
    sub: 'sa-1',
    realm_access: { roles: ['offline_access', 'keys-admin'] },
    ...extra,
  })

type Result = { status: number; header: string | null; caller?: ServiceCaller }

const start = async (mode: ServiceAuthMode) => {
  const app = new Koa()
  app.use(
    serviceAuth({
      mode,
      issuer: ISSUER,
      jwksUrl: 'http://unused.test/certs',
      audience: AUDIENCE,
      userClients: ['login'],
      serviceClients: ['core'],
      keySet,
    })
  )
  const respond = (ctx: Koa.Context) => {
    ctx.body = { caller: ctx.state.caller }
  }
  app.use(async (ctx, next) => {
    if (ctx.path === '/admin')
      return requireCallerRole('admin')(ctx, async () => respond(ctx))
    if (ctx.path === '/read')
      return requireCallerRole('reader', { allowService: true })(
        ctx,
        async () => respond(ctx)
      )
    if (ctx.path === '/health' || ctx.path === '/open') return respond(ctx)
    return next()
  })
  const server = http.createServer(app.callback())
  await new Promise<void>((resolve) => server.listen(0, resolve))
  const { port } = server.address() as AddressInfo
  const call = async (path: string, token?: string): Promise<Result> => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    const body = (await res.json()) as { caller?: ServiceCaller }
    return {
      status: res.status,
      header: res.headers.get(SERVICE_AUTH_HEADER),
      caller: body.caller,
    }
  }
  return {
    call,
    close: () => new Promise<void>((r) => server.close(() => r())),
  }
}

describe('serviceAuth in enforce mode', () => {
  let svc: Awaited<ReturnType<typeof start>>
  beforeAll(async () => (svc = await start('enforce')))
  afterAll(() => svc.close())

  it('sets a user caller with roles for a token from a user client', async () => {
    const res = await svc.call('/open', await userToken(['admin']))
    expect(res.status).toBe(200)
    expect(res.caller).toEqual({
      kind: 'user',
      client: 'login',
      sub: 'user-1',
      roles: ['admin'],
    })
  })

  it("accepts core's own token with a second audience, as Keycloak issues it", async () => {
    const res = await svc.call(
      '/open',
      await serviceToken({ aud: [AUDIENCE, 'account'] })
    )
    expect(res.caller).toEqual({ kind: 'service', client: 'core' })
  })

  it('sets a service caller without roles for a token from a service client', async () => {
    const res = await svc.call('/open', await serviceToken())
    expect(res.caller).toEqual({ kind: 'service', client: 'core' })
  })

  it.each([
    ['no token', async () => undefined],
    ['wrong audience', () => userToken(['admin'], { aud: 'account' })],
    [
      'wrong issuer',
      () => userToken(['admin'], { iss: 'http://other/realms/x' }),
    ],
    ['unknown client', () => userToken(['admin'], { azp: 'partner' })],
    [
      'a user token with a second audience (login token that asked for the scope)',
      () => userToken(['admin'], { aud: [AUDIENCE, 'account'] }),
    ],
    [
      'another signing key',
      () => sign({ azp: 'login', sub: 'u' }, { key: otherKey }),
    ],
    [
      'expired',
      () =>
        sign(
          { azp: 'login', sub: 'u' },
          { exp: Math.floor(Date.now() / 1000) - 60 }
        ),
    ],
  ])('rejects %s with 401 and the rejection header', async (_label, token) => {
    const res = await svc.call('/open', await token())
    expect(res.status).toBe(401)
    expect(res.header).toBe('rejected')
  })

  it('lets exempt paths through without a token', async () => {
    expect((await svc.call('/health')).status).toBe(200)
  })

  it('requireCallerRole lets a user with the role through', async () => {
    expect((await svc.call('/admin', await userToken(['admin']))).status).toBe(
      200
    )
  })

  it('requireCallerRole refuses a user without the role with 403, no rejection header', async () => {
    const res = await svc.call('/admin', await userToken(['reader']))
    expect(res.status).toBe(403)
    expect(res.header).toBeNull()
  })

  it('requireCallerRole refuses a service caller by default, even with the role in its token', async () => {
    expect((await svc.call('/admin', await serviceToken())).status).toBe(403)
  })

  it('requireCallerRole lets a service caller through when the route allows it', async () => {
    expect((await svc.call('/read', await serviceToken())).status).toBe(200)
  })
})

describe('serviceAuth in log mode', () => {
  let svc: Awaited<ReturnType<typeof start>>
  beforeAll(async () => (svc = await start('log')))
  afterAll(() => svc.close())

  it('lets an invalid token through without a caller', async () => {
    const res = await svc.call(
      '/open',
      await userToken(['admin'], { aud: 'account' })
    )
    expect(res.status).toBe(200)
    expect(res.caller).toBeUndefined()
  })

  it('lets a failed role check through', async () => {
    expect((await svc.call('/admin', await userToken(['reader']))).status).toBe(
      200
    )
  })
})

describe('serviceAuth in off mode', () => {
  let svc: Awaited<ReturnType<typeof start>>
  beforeAll(async () => (svc = await start('off')))
  afterAll(() => svc.close())

  it('does not check tokens or roles', async () => {
    expect((await svc.call('/admin')).status).toBe(200)
  })
})

describe('config parsing', () => {
  it('defaults the mode to off for anything unrecognised', () => {
    expect(parseServiceAuthMode('enforce')).toBe('enforce')
    expect(parseServiceAuthMode('log')).toBe('log')
    expect(parseServiceAuthMode('ENFORCE')).toBe('off')
    expect(parseServiceAuthMode(undefined)).toBe('off')
  })

  it('splits client lists', () => {
    expect(parseClientList(' a, b ,,c ')).toEqual(['a', 'b', 'c'])
    expect(parseClientList(['a', 1])).toEqual(['a'])
    expect(parseClientList(undefined)).toEqual([])
  })
})
