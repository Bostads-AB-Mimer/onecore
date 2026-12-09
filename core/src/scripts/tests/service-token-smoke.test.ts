import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

import { serviceBaseUrls } from '../../adapters/service-auth'
import * as serviceToken from '../../services/auth-service/service-token'
import { runServiceTokenSmoke } from '../service-token-smoke'

const mockServer = setupServer()
const smokeUrl = (url: string) => `${url}/service-token-smoke`

/** Answers the smoke path on every service with `reply`, recording headers. */
const answerAll = (
  reply: (url: string) => Response,
  seen: (string | null)[] = []
) =>
  mockServer.use(
    ...serviceBaseUrls().map(({ url }) =>
      http.get(smokeUrl(url), ({ request }) => {
        seen.push(request.headers.get('Authorization'))
        return reply(url)
      })
    )
  )

const notFound = () => new HttpResponse(null, { status: 404 })
const rejected = () =>
  HttpResponse.json(
    { error: 'unauthorized', reason: 'invalid-token' },
    { status: 401, headers: { 'x-onecore-service-auth': 'rejected' } }
  )

beforeAll(() => mockServer.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  mockServer.resetHandlers()
  jest.restoreAllMocks()
})
afterAll(() => mockServer.close())

describe('runServiceTokenSmoke', () => {
  it('passes when every service accepts core’s token through both transports', async () => {
    // Arrange
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue('svc-token')
    const seen: (string | null)[] = []
    answerAll(notFound, seen)

    // Act
    const ok = await runServiceTokenSmoke()

    // Assert
    expect(ok).toBe(true)
    expect(seen).toHaveLength(serviceBaseUrls().length * 2)
    expect(seen.every((h) => h === 'Bearer svc-token')).toBe(true)
  })

  it('fails without calling any service when core gets no token', async () => {
    // Arrange
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue(undefined)
    const seen: (string | null)[] = []
    answerAll(notFound, seen)

    // Act
    const ok = await runServiceTokenSmoke()

    // Assert
    expect(ok).toBe(false)
    expect(seen).toEqual([])
  })

  it.each([
    ['refuses the token', rejected],
    [
      'answers 200 (a route matched, so the check was not shown)',
      () => HttpResponse.json({}),
    ],
    ['cannot be reached', () => HttpResponse.error()],
  ])('fails when one service %s', async (_case, reply) => {
    // Arrange
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue('svc-token')
    const [first] = serviceBaseUrls()
    answerAll((url) => (url === first.url ? reply() : notFound()))

    // Act
    const ok = await runServiceTokenSmoke()

    // Assert
    expect(ok).toBe(false)
  })
})
