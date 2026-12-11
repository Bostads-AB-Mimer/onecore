import http from 'http'
import type { AddressInfo } from 'net'
import Koa from 'koa'
import {
  SignJWT,
  createLocalJWKSet,
  createRemoteJWKSet,
  jwtVerify,
  exportJWK,
  generateKeyPair,
  type JWTPayload,
  type JWTVerifyGetKey,
  type KeyLike,
} from 'jose'

import {
  keepKeySetFresh,
  requireCallerRole,
  serviceAuth,
  serviceAuthFromConfig,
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

const start = async (mode: ServiceAuthMode, middleware?: Koa.Middleware) => {
  const app = new Koa()
  app.use(
    middleware ??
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
    // Exempt from serviceAuth by default, so no caller is ever set here.
    if (ctx.path === '/swagger')
      return requireCallerRole('admin')(ctx, async () => respond(ctx))
    if (
      ctx.path === '/health' ||
      ctx.path === '/openapi.json' ||
      ctx.path === '/open'
    )
      return respond(ctx)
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

  it('requireCallerRole on an exempt path fails closed with 500, no rejection header', async () => {
    const res = await svc.call('/swagger', await userToken(['admin']))
    expect(res.status).toBe(500)
    expect(res.header).toBeNull()
  })
})

describe('requireCallerRole without serviceAuth', () => {
  it('fails closed with 500, no rejection header', async () => {
    const app = new Koa()
    app.use(requireCallerRole('admin'))
    app.use((ctx) => {
      ctx.body = {}
    })
    const server = http.createServer(app.callback())
    await new Promise<void>((resolve) => server.listen(0, resolve))
    // listen(0) on a TCP server always gives an AddressInfo.
    const { port } = server.address() as AddressInfo
    const res = await fetch(`http://127.0.0.1:${port}/`)
    await new Promise<void>((r) => server.close(() => r()))
    expect(res.status).toBe(500)
    expect(res.headers.get(SERVICE_AUTH_HEADER)).toBeNull()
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
  it('reads an empty mode as off', () => {
    expect(parseServiceAuthMode('')).toBe('off')
    expect(parseServiceAuthMode(' enforce ')).toBe('enforce')
  })

  it('throws on an unrecognised mode instead of turning auth off', () => {
    expect(() => parseServiceAuthMode('Enforce')).toThrow(/Invalid/)
  })

  it('splits client lists', () => {
    expect(parseClientList(' a, b ,,c ')).toEqual(['a', 'b', 'c'])
    expect(parseClientList('')).toEqual([])
  })
})

describe('keepKeySetFresh', () => {
  type Jwk = Awaited<ReturnType<typeof exportJWK>>
  let jwks: { keys: Jwk[] }
  let jwksUp: boolean
  let server: http.Server
  let jwksUrl: URL
  let timer: NodeJS.Timeout | undefined
  let signingKey: KeyLike

  beforeAll(async () => {
    server = http.createServer((_req, res) => {
      if (!jwksUp) {
        res.writeHead(503).end()
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(jwks))
    })
    await new Promise<void>((resolve) => server.listen(0, resolve))
    // listen(0) on a TCP server always gives an AddressInfo.
    const { port } = server.address() as AddressInfo
    jwksUrl = new URL(`http://127.0.0.1:${port}/certs`)
  })
  afterAll(() => new Promise<void>((r) => server.close(() => r())))

  beforeEach(async () => {
    const pair = await generateKeyPair('RS256')
    signingKey = pair.privateKey
    jwks = {
      keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256' }],
    }
    jwksUp = true
  })
  afterEach(() => clearInterval(timer))

  const settle = () => new Promise((r) => setTimeout(r, 100))
  const verify = async (keySet: JWTVerifyGetKey) =>
    jwtVerify(await sign({ azp: 'core' }, { key: signingKey }), keySet, {
      issuer: ISSUER,
      audience: AUDIENCE,
    })

  it('drops a key Keycloak has removed', async () => {
    const keySet = createRemoteJWKSet(jwksUrl, { cacheMaxAge: Infinity })
    await verify(keySet)
    timer = keepKeySetFresh(keySet, 20)

    jwks = { keys: [] }
    await settle()

    await expect(verify(keySet)).rejects.toThrow()
  })

  it('keeps the keys it has while Keycloak is down', async () => {
    const keySet = createRemoteJWKSet(jwksUrl, { cacheMaxAge: Infinity })
    await verify(keySet)
    timer = keepKeySetFresh(keySet, 20)

    jwksUp = false
    await settle()

    await expect(verify(keySet)).resolves.toBeDefined()
  })
})

describe('serviceAuthFromConfig', () => {
  const settings = {
    mode: 'enforce',
    issuer: ISSUER,
    jwksUrl: 'http://unused.test/certs',
    audience: AUDIENCE,
    userClients: 'login',
    serviceClients: 'core',
  }
  let svc: Awaited<ReturnType<typeof start>> | undefined
  afterEach(async () => {
    await svc?.close()
    svc = undefined
  })

  it("with mode 'off' lets a request without a token through", async () => {
    svc = await start(
      'off',
      serviceAuthFromConfig({ ...settings, mode: 'off' }, keySet)
    )
    expect((await svc.call('/open')).status).toBe(200)
  })

  it('in enforce rejects a request without a token', async () => {
    svc = await start('enforce', serviceAuthFromConfig(settings, keySet))
    const res = await svc.call('/open')
    expect(res.status).toBe(401)
    expect(res.header).toBe('rejected')
  })

  it('splits the client lists', async () => {
    svc = await start(
      'enforce',
      serviceAuthFromConfig(
        { ...settings, serviceClients: 'a, onecore-core' },
        keySet
      )
    )
    const res = await svc.call(
      '/open',
      await serviceToken({ azp: 'onecore-core' })
    )
    expect(res.status).toBe(200)
    expect(res.caller).toEqual({ kind: 'service', client: 'onecore-core' })
  })

  it('does not check /openapi.json', async () => {
    svc = await start('enforce', serviceAuthFromConfig(settings, keySet))
    expect((await svc.call('/openapi.json')).status).toBe(200)
  })

  it('throws on an unknown mode', () => {
    expect(() =>
      serviceAuthFromConfig({ ...settings, mode: 'Enforce' }, keySet)
    ).toThrow('Invalid service auth mode')
  })

  it.each([
    ['log', 'issuer'],
    ['log', 'audience'],
    ['log', 'jwksUrl'],
    ['enforce', 'issuer'],
    ['enforce', 'audience'],
    ['enforce', 'jwksUrl'],
  ])('in %s throws at startup when %s is empty', (mode, field) => {
    // Arrange
    const incomplete = { ...settings, mode, [field]: ' ' }

    // Act
    const build = () => serviceAuthFromConfig(incomplete)

    // Assert
    expect(build).toThrow(`service auth ${field} is not set`)
  })

  it.each(['log', 'enforce'])(
    'in %s throws at startup when both client lists are empty',
    (mode) => {
      // Arrange
      const noClients = {
        ...settings,
        mode,
        userClients: ' , ',
        serviceClients: '',
      }

      // Act
      const build = () => serviceAuthFromConfig(noClients)

      // Assert
      expect(build).toThrow('service auth has no user or service clients')
    }
  )

  it('starts with only one of the client lists set', () => {
    // Arrange
    const onlyService = { ...settings, mode: 'enforce', userClients: '' }

    // Act
    const build = () => serviceAuthFromConfig(onlyService)

    // Assert
    expect(build).not.toThrow()
  })

  it("with mode 'off' needs no issuer, audience or key set URL", async () => {
    // Arrange
    const empty = {
      ...settings,
      mode: 'off',
      issuer: '',
      audience: '',
      jwksUrl: '',
    }

    // Act
    svc = await start('off', serviceAuthFromConfig(empty))

    // Assert
    expect((await svc.call('/open')).status).toBe(200)
  })
})
