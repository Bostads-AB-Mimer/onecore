import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import * as jose from 'jose'
import { loggingStorage } from '@onecore/utilities'

import config from '../../../common/config'
import {
  getServiceToken,
  rememberUserToken,
  resetServiceTokenCache,
  ServiceTokenError,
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
const tokenEndpoint = (opts: { exchangeStatus?: number } = {}) =>
  http.post(tokenUrl, async ({ request }) => {
    const form = Object.fromEntries(
      new URLSearchParams(await request.text())
    ) as TokenRequest
    requests.push(form)
    if (form.grant_type === 'client_credentials') {
      return HttpResponse.json({ access_token: token({ azp: 'core-own' }) })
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
const enable = (exchangeEnabled: boolean) => {
  config.auth.keycloak.serviceTokens = {
    clientId: 'core-own',
    clientSecret: 'core-secret',
    audience: 'services',
    scope: 'services-aud',
    exchangeEnabled,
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
})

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

  it("uses core's own token for staff when exchange is switched off", async () => {
    enable(false)
    const result = await inRequest(token({ azp: LOGIN_CLIENT }), () =>
      getServiceToken()
    )
    expect(grantOf(result)?.azp).toBe('core-own')
  })

  it("throws when the exchange is refused, without falling back to core's own token", async () => {
    enable(true)
    mockServer.resetHandlers(tokenEndpoint({ exchangeStatus: 400 }))
    await expect(
      inRequest(token({ azp: LOGIN_CLIENT }), () => getServiceToken())
    ).rejects.toBeInstanceOf(ServiceTokenError)
    expect(requests.map((r) => r.grant_type)).not.toContain(
      'client_credentials'
    )
  })
})
