import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

import { serviceBaseUrls } from '../../adapters/service-auth'
import * as serviceToken from '../../services/auth-service/service-token'
import { main, runServiceTokenSmoke } from '../service-token-smoke'

jest.mock('@onecore/utilities', () => ({
  ...jest.requireActual('@onecore/utilities'),
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
}))

const mockServer = setupServer()
const TOKEN = 'svc-token'

const notFound = () => new HttpResponse(null, { status: 404 })
const rejected = () =>
  HttpResponse.json(
    { error: 'unauthorized', reason: 'missing-token' },
    { status: 401, headers: { 'x-onecore-service-auth': 'rejected' } }
  )
// An enforcing service: refuses a call without core's token, routes one with it.
const enforcing = (request: Request) =>
  request.headers.get('Authorization') === `Bearer ${TOKEN}`
    ? notFound()
    : rejected()

type Reply = (request: Request) => Response
const isAxios = (request: Request) =>
  request.headers.get('user-agent')?.startsWith('axios/') ?? false

/** Answers the smoke path on every service, `first` on the first service. */
const answer = (rest: Reply, first: Reply = rest, seen: Request[] = []) => {
  const [head] = serviceBaseUrls()
  mockServer.use(
    ...serviceBaseUrls().map(({ url }) =>
      http.get(`${url}/service-token-smoke`, ({ request }) => {
        seen.push(request)
        return (url === head.url ? first : rest)(request)
      })
    )
  )
}

beforeAll(() => mockServer.listen({ onUnhandledRequest: 'error' }))
beforeEach(() => {
  jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue(TOKEN)
})
afterEach(() => {
  mockServer.resetHandlers()
  jest.restoreAllMocks()
  process.exitCode = undefined
})
afterAll(() => mockServer.close())

describe('runServiceTokenSmoke', () => {
  it('passes when every service refuses a bare call and accepts core’s token on both transports', async () => {
    // Arrange
    const seen: Request[] = []
    answer(enforcing, enforcing, seen)

    // Act
    const { ok, results } = await runServiceTokenSmoke()

    // Assert
    expect(results.filter((r) => !r.ok)).toEqual([])
    expect(ok).toBe(true)
    const authorizations = seen.map((r) => r.headers.get('Authorization'))
    const services = serviceBaseUrls().length
    expect(authorizations.filter((h) => h === null)).toHaveLength(services)
    expect(authorizations.filter((h) => h === `Bearer ${TOKEN}`)).toHaveLength(
      services * 2
    )
  })

  it('fails without calling any service when core gets no token', async () => {
    // Arrange
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue(undefined)
    const seen: Request[] = []
    answer(enforcing, enforcing, seen)

    // Act
    const { ok } = await runServiceTokenSmoke()

    // Assert
    expect(ok).toBe(false)
    expect(seen).toEqual([])
  })

  it('fails when one service lets a call without a token through (log or off)', async () => {
    // Arrange
    answer(enforcing, notFound)

    // Act
    const { ok } = await runServiceTokenSmoke()

    // Assert
    expect(ok).toBe(false)
  })

  it.each<[string, Reply]>([
    ['refuses core’s token', rejected],
    ['answers 200, so a route matched', () => HttpResponse.json({})],
    ['cannot be reached', () => HttpResponse.error()],
  ])('fails when one service %s', async (_case, reply) => {
    // Arrange
    answer(enforcing, (request) =>
      request.headers.get('Authorization') ? reply(request) : rejected()
    )

    // Act
    const { ok } = await runServiceTokenSmoke()

    // Assert
    expect(ok).toBe(false)
  })

  it.each([
    // axios names itself in the user-agent; fetch does not.
    ['axios', (r: Request) => isAxios(r)],
    ['fetch', (r: Request) => !isAxios(r)],
  ])(
    'fails when only the %s transport is refused',
    async (_transport, isThisTransport) => {
      // Arrange
      answer(enforcing, (request) =>
        request.headers.get('Authorization') && isThisTransport(request)
          ? rejected()
          : enforcing(request)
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
    answer(enforcing, notFound)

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
