import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import * as jose from 'jose'
import { loggingStorage } from '@onecore/utilities'

import config from '../../../common/config'
import {
  getServiceToken,
  handleServiceAuthRejection,
  rememberUserToken,
  resetServiceTokenCache,
} from '../service-token'

const { url, realm } = config.auth.keycloak
const tokenUrl = `${url}/realms/${realm}/protocol/openid-connect/token`
const LOGIN_CLIENT = config.auth.keycloak.clientId

const token = (claims: jose.JWTPayload, ttlSeconds = 300) =>
  new jose.UnsecuredJWT(claims)
    .setExpirationTime(Math.floor(Date.now() / 1000) + ttlSeconds)
    .encode()

type TokenRequest = Record<string, string>
const mockServer = setupServer()
let requests: TokenRequest[] = []

/** Answers client-credentials and exchange requests; records each one. */
const tokenEndpoint = (
  opts: { exchangeStatus?: number; ownToken?: string } = {}
) =>
  http.post(tokenUrl, async ({ request }) => {
    const form = Object.fromEntries(
      // msw gives the raw form body; every value is a string.
      new URLSearchParams(await request.text())
    ) as TokenRequest
    requests.push(form)
    if (form.grant_type === 'client_credentials') {
      return HttpResponse.json({
        access_token: opts.ownToken ?? token({ azp: 'core-own' }),
      })
    }
    if (opts.exchangeStatus && opts.exchangeStatus !== 200) {
      return HttpResponse.json(
        { error: 'access_denied' },
        { status: opts.exchangeStatus }
      )
    }
    return HttpResponse.json({
      access_token: token({
        azp: LOGIN_CLIENT,
        aud: 'services',
        exchanged: true,
      }),
    })
  })

/** Runs fn as if inside a request, like core's logging middleware does. */
const inRequest = <T>(userToken: string | undefined, fn: () => Promise<T>) =>
  loggingStorage.run({ correlationId: 'test' }, async () => {
    if (userToken) rememberUserToken(userToken)
    return fn()
  })

const grantOf = (t: string | undefined) => (t ? jose.decodeJwt(t) : undefined)

const original = { ...config.auth.keycloak.serviceTokens }
/** Turns service tokens on; exchange is on while `audience` is set. */
const enable = (exchange: boolean) => {
  config.auth.keycloak.serviceTokens = {
    clientId: 'core-own',
    clientSecret: 'core-secret',
    audience: exchange ? 'services' : '',
    scope: 'services-aud',
  }
}

beforeAll(() => mockServer.listen())
afterAll(() => mockServer.close())
beforeEach(() => {
  requests = []
  resetServiceTokenCache()
  mockServer.resetHandlers(tokenEndpoint())
})
afterEach(() => {
  config.auth.keycloak.serviceTokens = { ...original }
  jest.restoreAllMocks()
})

/** Moves Date.now() forward by ms from here on. */
const advanceClock = (ms: number) => {
  const now = Date.now()
  jest.spyOn(Date, 'now').mockReturnValue(now + ms)
}

describe('getServiceToken', () => {
  it('returns undefined and calls nothing while service tokens are off', async () => {
    const result = await inRequest(token({ azp: LOGIN_CLIENT }), () =>
      getServiceToken()
    )
    expect(result).toBeUndefined()
    expect(requests).toHaveLength(0)
  })

  it("uses core's own token for a request without a staff token, once per lifetime", async () => {
    enable(true)
    const first = await inRequest(undefined, () => getServiceToken())
    const second = await inRequest(undefined, () => getServiceToken())
    expect(grantOf(first)?.azp).toBe('core-own')
    expect(second).toBe(first)
    expect(requests.map((r) => r.grant_type)).toEqual(['client_credentials'])
  })

  it('exchanges a staff token issued to the login client, asking for audience and scope', async () => {
    enable(true)
    const staff = token({ azp: LOGIN_CLIENT, sub: 'staff-1' })
    const result = await inRequest(staff, () => getServiceToken())
    expect(grantOf(result)?.exchanged).toBe(true)
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      client_id: LOGIN_CLIENT,
      subject_token: staff,
      audience: 'services',
      scope: 'services-aud',
    })
  })

  it('caches the exchange per staff token and shares one in-flight exchange', async () => {
    enable(true)
    const staff = token({ azp: LOGIN_CLIENT, sub: 'staff-1' })
    const results = await inRequest(staff, () =>
      Promise.all([getServiceToken(), getServiceToken(), getServiceToken()])
    )
    const again = await inRequest(staff, () => getServiceToken())
    expect(new Set([...results, again]).size).toBe(1)
    expect(requests).toHaveLength(1)

    await inRequest(token({ azp: LOGIN_CLIENT, sub: 'staff-2' }), () =>
      getServiceToken()
    )
    expect(requests).toHaveLength(2)
  })

  it("uses core's own token for a partner's token issued to another client", async () => {
    enable(true)
    const result = await inRequest(token({ azp: 'scanner-partner' }), () =>
      getServiceToken()
    )
    expect(grantOf(result)?.azp).toBe('core-own')
  })

  it("uses core's own token for staff when no audience is set", async () => {
    enable(false)
    const result = await inRequest(token({ azp: LOGIN_CLIENT }), () =>
      getServiceToken()
    )
    expect(grantOf(result)?.azp).toBe('core-own')
  })

  it("returns undefined when the exchange is refused, without falling back to core's own token", async () => {
    enable(true)
    mockServer.resetHandlers(tokenEndpoint({ exchangeStatus: 400 }))
    const result = await inRequest(token({ azp: LOGIN_CLIENT }), () =>
      getServiceToken()
    )
    expect(result).toBeUndefined()
    expect(requests.map((r) => r.grant_type)).not.toContain(
      'client_credentials'
    )
  })

  it("returns undefined when Keycloak's token has no exp", async () => {
    enable(true)
    mockServer.resetHandlers(
      tokenEndpoint({ ownToken: new jose.UnsecuredJWT({}).encode() })
    )
    expect(await inRequest(undefined, () => getServiceToken())).toBeUndefined()
  })

  it("doesn't ask Keycloak again for a while after it didn't answer", async () => {
    enable(true)
    mockServer.resetHandlers(
      http.post(tokenUrl, () => {
        requests.push({})
        return HttpResponse.error()
      })
    )
    expect(await inRequest(undefined, () => getServiceToken())).toBeUndefined()
    expect(await inRequest(undefined, () => getServiceToken())).toBeUndefined()
    expect(requests).toHaveLength(1)

    mockServer.resetHandlers(tokenEndpoint())
    advanceClock(11_000)
    const result = await inRequest(undefined, () => getServiceToken())
    expect(grantOf(result)?.azp).toBe('core-own')
  })

  it('still uses cached tokens while Keycloak is unreachable', async () => {
    enable(true)
    const cachedOwn = await inRequest(undefined, () => getServiceToken())

    mockServer.resetHandlers(
      http.post(tokenUrl, () => {
        requests.push({})
        return HttpResponse.error()
      })
    )
    // A new staff token needs an exchange, which fails and starts the back-off.
    const staff = await inRequest(token({ azp: LOGIN_CLIENT }), () =>
      getServiceToken()
    )
    expect(staff).toBeUndefined()

    expect(await inRequest(undefined, () => getServiceToken())).toBe(cachedOwn)
  })

  describe('a cached token due for renewal', () => {
    // Keycloak's tokens here live 300 s; renewal starts 30 s before expiry.
    const INSIDE_RENEW_MARGIN_MS = 280_000
    const PAST_EXPIRY_MS = 301_000

    const failingKeycloak = () =>
      mockServer.resetHandlers(
        http.post(tokenUrl, () => {
          requests.push({})
          return HttpResponse.error()
        })
      )

    it('is still used when its renewal gets no answer from Keycloak', async () => {
      // Arrange
      enable(true)
      const cachedOwn = await inRequest(undefined, () => getServiceToken())
      failingKeycloak()
      advanceClock(INSIDE_RENEW_MARGIN_MS)

      // Act
      const result = await inRequest(undefined, () => getServiceToken())

      // Assert
      expect(result).toBe(cachedOwn)
      expect(requests).toHaveLength(2)
    })

    it('is still used during the back-off that follows', async () => {
      // Arrange
      enable(true)
      const cachedOwn = await inRequest(undefined, () => getServiceToken())
      failingKeycloak()
      advanceClock(INSIDE_RENEW_MARGIN_MS)
      await inRequest(undefined, () => getServiceToken())

      // Act
      const result = await inRequest(undefined, () => getServiceToken())

      // Assert
      expect(result).toBe(cachedOwn)
      // The second call didn't ask Keycloak: it is backed off.
      expect(requests).toHaveLength(2)
    })

    it('is still used when Keycloak refuses the renewal', async () => {
      // Arrange
      enable(true)
      const staff = token({ azp: LOGIN_CLIENT, sub: 'staff-1' })
      const cachedExchange = await inRequest(staff, () => getServiceToken())
      mockServer.resetHandlers(tokenEndpoint({ exchangeStatus: 400 }))
      advanceClock(INSIDE_RENEW_MARGIN_MS)

      // Act
      const result = await inRequest(staff, () => getServiceToken())

      // Assert
      expect(result).toBe(cachedExchange)
    })

    it('is not used once it has expired', async () => {
      // Arrange
      enable(true)
      await inRequest(undefined, () => getServiceToken())
      failingKeycloak()
      advanceClock(PAST_EXPIRY_MS)

      // Act
      const result = await inRequest(undefined, () => getServiceToken())

      // Assert
      expect(result).toBeUndefined()
    })
  })

  it('keeps asking after a refusal, which is about that request only', async () => {
    enable(true)
    mockServer.resetHandlers(tokenEndpoint({ exchangeStatus: 400 }))
    await inRequest(token({ azp: LOGIN_CLIENT }), () => getServiceToken())
    await inRequest(token({ azp: LOGIN_CLIENT }), () => getServiceToken())
    expect(requests).toHaveLength(2)
  })
})

describe('handleServiceAuthRejection', () => {
  const rejected = { service: 'keys', method: 'GET', path: '/x', status: 401 }

  it("evicts core's own refused token once it is a few seconds old", async () => {
    enable(true)
    const first = await inRequest(undefined, () => getServiceToken())
    advanceClock(11_000)
    handleServiceAuthRejection(first, rejected)
    await inRequest(undefined, () => getServiceToken())
    expect(requests).toHaveLength(2)
  })

  it('evicts a refused exchanged token, so the staff token is exchanged again', async () => {
    enable(true)
    const staff = token({ azp: LOGIN_CLIENT, sub: 'staff-1' })
    const first = await inRequest(staff, () => getServiceToken())
    advanceClock(11_000)
    handleServiceAuthRejection(first, rejected)
    await inRequest(staff, () => getServiceToken())
    expect(requests).toHaveLength(2)
  })

  it('keeps a token fetched moments ago, so a misconfigured service does not cost a token request per call', async () => {
    enable(true)
    const first = await inRequest(undefined, () => getServiceToken())
    handleServiceAuthRejection(first, rejected)
    await inRequest(undefined, () => getServiceToken())
    expect(requests).toHaveLength(1)
  })

  it('evicts nothing when the call went out without a token', async () => {
    enable(true)
    await inRequest(undefined, () => getServiceToken())
    advanceClock(11_000)
    handleServiceAuthRejection(undefined, rejected)
    await inRequest(undefined, () => getServiceToken())
    expect(requests).toHaveLength(1)
  })
})
