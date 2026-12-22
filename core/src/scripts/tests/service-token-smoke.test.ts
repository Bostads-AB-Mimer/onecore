import nock from 'nock'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

import { serviceBaseUrls } from '../../adapters/service-auth'
import * as serviceToken from '../../services/auth-service/service-token'
import { main, runServiceTokenSmoke } from '../service-token-smoke'

jest.mock('@onecore/utilities', () => ({
  ...jest.requireActual('@onecore/utilities'),
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
}))

// Two mocks, one per transport. axios goes through node's http module, where
// other suites in the same jest worker leave nock interceptors behind; nock
// loaded here sits on top of those, so it answers the axios calls. msw
// answers the fetch calls (openapi-fetch), which nock does not see.
const mockServer = setupServer()
const TOKEN = 'svc-token'
const SMOKE_PATH = '/service-token-smoke'

type Transport = 'axios' | 'fetch'
type Answer =
  { status: number; headers?: Record<string, string> } | 'unreachable'
type Reply = (authorization: string | null, transport: Transport) => Answer

const notFound: Answer = { status: 404 }
const refused: Answer = {
  status: 401,
  headers: { 'x-onecore-service-auth': 'rejected' },
}
// An enforcing service: refuses a call without core's token, routes one with it.
const enforcing: Reply = (authorization) =>
  authorization === `Bearer ${TOKEN}` ? notFound : refused

/** Answers the smoke path on every service: `first` on the first service. */
const answer = (
  rest: Reply,
  first: Reply = rest,
  seen: (string | null)[] = []
) => {
  const [head] = serviceBaseUrls()
  for (const { url } of serviceBaseUrls()) {
    const reply = url === head.url ? first : rest
    mockServer.use(
      http.get(`${url}${SMOKE_PATH}`, ({ request }) => {
        const authorization = request.headers.get('Authorization')
        seen.push(authorization)
        const a = reply(authorization, 'fetch')
        return a === 'unreachable'
          ? HttpResponse.error()
          : new HttpResponse(null, { status: a.status, headers: a.headers })
      })
    )
    nock(url)
      .persist()
      .get(SMOKE_PATH)
      .reply(function (_uri, _body, callback) {
        const header = this.req.headers.authorization
        const authorization = typeof header === 'string' ? header : null
        seen.push(authorization)
        const a = reply(authorization, 'axios')
        if (a === 'unreachable') callback(new Error('unreachable'), [0, ''])
        else callback(null, [a.status, '', a.headers ?? {}])
      })
  }
}

beforeAll(() => mockServer.listen({ onUnhandledRequest: 'error' }))
beforeEach(() => {
  jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue(TOKEN)
})
afterEach(() => {
  mockServer.resetHandlers()
  nock.cleanAll()
  jest.restoreAllMocks()
  process.exitCode = undefined
})
afterAll(() => mockServer.close())

describe('runServiceTokenSmoke', () => {
  it('passes when every service refuses a bare call and accepts core’s token on both transports', async () => {
    // Arrange
    const seen: (string | null)[] = []
    answer(enforcing, enforcing, seen)

    // Act
    const { ok, results } = await runServiceTokenSmoke()

    // Assert
    expect(results.filter((r) => !r.ok)).toEqual([])
    expect(ok).toBe(true)
    const services = serviceBaseUrls().length
    expect(seen.filter((h) => h === null)).toHaveLength(services)
    expect(seen.filter((h) => h === `Bearer ${TOKEN}`)).toHaveLength(
      services * 2
    )
  })

  it('fails without calling any service when core gets no token', async () => {
    // Arrange
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue(undefined)
    const seen: (string | null)[] = []
    answer(enforcing, enforcing, seen)

    // Act
    const { ok } = await runServiceTokenSmoke()

    // Assert
    expect(ok).toBe(false)
    expect(seen).toEqual([])
  })

  it('fails when one service lets a call without a token through (log or off)', async () => {
    // Arrange
    answer(enforcing, () => notFound)

    // Act
    const { ok } = await runServiceTokenSmoke()

    // Assert
    expect(ok).toBe(false)
  })

  it.each<[string, Answer]>([
    ['refuses core’s token', refused],
    ['answers 200, so a route matched', { status: 200 }],
    ['cannot be reached', 'unreachable'],
  ])('fails when one service %s', async (_case, withToken) => {
    // Arrange
    answer(enforcing, (authorization) => (authorization ? withToken : refused))

    // Act
    const { ok } = await runServiceTokenSmoke()

    // Assert
    expect(ok).toBe(false)
  })

  it.each<Transport>(['axios', 'fetch'])(
    'fails when only the %s transport is refused',
    async (refusedTransport) => {
      // Arrange
      answer(enforcing, (authorization, transport) =>
        authorization && transport === refusedTransport
          ? refused
          : enforcing(authorization, transport)
      )

      // Act
      const { ok } = await runServiceTokenSmoke()

      // Assert
      expect(ok).toBe(false)
    }
  )
})

describe('main', () => {
  it('sets exit code 1 when the check fails', async () => {
    // Arrange
    answer(enforcing, () => notFound)

    // Act
    await main()

    // Assert
    expect(process.exitCode).toBe(1)
  })

  it('leaves the exit code alone when the check passes', async () => {
    // Arrange
    answer(enforcing)

    // Act
    await main()

    // Assert
    expect(process.exitCode).toBeUndefined()
  })
})
