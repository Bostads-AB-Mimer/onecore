import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import config from '../../../common/config'
import * as keysAdapter from '../../keys-adapter'
import * as serviceToken from '../../../services/auth-service/service-token'

const keySystemsUrl = `${config.keysService.url}/key-systems`
const emptyPage = {
  content: [],
  _meta: { totalRecords: 0, page: 1, limit: 20, count: 0 },
  _links: [],
}

const mockServer = setupServer()

describe('keys-adapter service auth', () => {
  beforeAll(() => mockServer.listen())
  afterEach(() => {
    mockServer.resetHandlers()
    jest.restoreAllMocks()
  })
  afterAll(() => mockServer.close())

  it('attaches the service token as a bearer token', async () => {
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue('svc-token')
    let authorization: string | null = null
    mockServer.use(
      http.get(keySystemsUrl, ({ request }) => {
        authorization = request.headers.get('Authorization')
        return HttpResponse.json(emptyPage)
      })
    )

    const result = await keysAdapter.KeySystemsApi.list({})

    expect(result.ok).toBe(true)
    expect(authorization).toBe('Bearer svc-token')
  })

  it('sends no Authorization header without a service token', async () => {
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue(undefined)
    let hasAuthorization = true
    mockServer.use(
      http.get(keySystemsUrl, ({ request }) => {
        hasAuthorization = request.headers.has('Authorization')
        return HttpResponse.json(emptyPage)
      })
    )

    await keysAdapter.KeySystemsApi.list({})

    expect(hasAuthorization).toBe(false)
  })

  it('never passes on a service-auth 401 as unauthorized, and logs it', async () => {
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue('svc-token')
    const handleRejection = jest.spyOn(
      serviceToken,
      'handleServiceAuthRejection'
    )
    mockServer.use(
      http.get(keySystemsUrl, () =>
        HttpResponse.json(
          { error: 'unauthorized', reason: 'invalid-token' },
          { status: 401, headers: { 'x-onecore-service-auth': 'rejected' } }
        )
      )
    )

    const result = await keysAdapter.KeySystemsApi.list({})

    expect(result).toEqual({ ok: false, err: 'unknown' })
    expect(handleRejection).toHaveBeenCalledWith('svc-token', {
      service: 'keys',
      method: 'GET',
      path: '/key-systems',
      status: 401,
    })
  })

  it("passes a route's own 401 through unchanged", async () => {
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue('svc-token')
    const handleRejection = jest.spyOn(
      serviceToken,
      'handleServiceAuthRejection'
    )
    mockServer.use(
      http.get(keySystemsUrl, () =>
        HttpResponse.json({ error: 'unauthorized' }, { status: 401 })
      )
    )

    const result = await keysAdapter.KeySystemsApi.list({})

    expect(result).toEqual({ ok: false, err: 'unauthorized' })
    expect(handleRejection).not.toHaveBeenCalled()
  })
})
