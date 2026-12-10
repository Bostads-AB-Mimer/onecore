import axios, { AxiosError } from 'axios'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import * as jose from 'jose'

import config from '../../common/config'
import * as serviceToken from '../../services/auth-service/service-token'
import type { paths as InspectionPaths } from '../inspection-adapter/generated/api-types'
import {
  serviceAxios,
  serviceClient,
  serviceForUrl,
  withServiceAuth,
  type ServiceName,
} from '../service-auth'

const mockServer = setupServer()
const rejected = () =>
  HttpResponse.json(
    { error: 'unauthorized', reason: 'invalid-token' },
    { status: 401, headers: { 'x-onecore-service-auth': 'rejected' } }
  )

/** Records the Authorization header of every request to `url`. */
const recordAuthorization = (url: string, seen: (string | null)[]) =>
  http.all(url, ({ request }) => {
    seen.push(request.headers.get('Authorization'))
    return HttpResponse.json({})
  })

const originalUrls = {
  tenantsLeasesService: config.tenantsLeasesService.url,
  contactsService: config.contactsService.url,
}

beforeAll(() => mockServer.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  mockServer.resetHandlers()
  jest.restoreAllMocks()
  config.tenantsLeasesService.url = originalUrls.tenantsLeasesService
  config.contactsService.url = originalUrls.contactsService
})
afterAll(() => mockServer.close())

describe('serviceForUrl', () => {
  const services: [ServiceName, () => string][] = [
    ['leasing', () => config.tenantsLeasesService.url],
    ['property-management', () => config.propertyInfoService.url],
    ['contacts', () => config.contactsService.url],
    ['communication', () => config.communicationService.url],
    ['work-order', () => config.workOrderService.url],
    ['property-base', () => config.propertyBaseService.url],
    ['economy', () => config.economyService.url],
    ['inspection', () => config.inspectionService.url],
    ['keys', () => config.keysService.url],
    ['file-storage', () => config.fileStorageService.url],
  ]

  it.each(services)('maps the %s URL to its service', (name, baseUrl) => {
    expect(serviceForUrl(`${baseUrl()}/x?y=1`)).toBe(name)
  })

  it('ignores other URLs', () => {
    config.tenantsLeasesService.url = 'http://localhost:5020'
    const { url, realm } = config.auth.keycloak
    expect(serviceForUrl('http://localhost:50201/x')).toBeUndefined()
    expect(
      serviceForUrl(`${url}/realms/${realm}/protocol/openid-connect/token`)
    ).toBeUndefined()
    expect(
      serviceForUrl(`${config.documentsService.url}/floorplan/1`)
    ).toBeUndefined()
    expect(serviceForUrl(config.minaSidor.url)).toBeUndefined()
    expect(
      serviceForUrl('https://graph.microsoft.com/v1.0/users')
    ).toBeUndefined()
  })

  it('never throws', () => {
    expect(serviceForUrl('not a url')).toBeUndefined()
    expect(serviceForUrl('/relative')).toBeUndefined()
  })

  it('accepts a base URL with a trailing slash or a path', () => {
    config.tenantsLeasesService.url = 'http://svc/'
    expect(serviceForUrl('http://svc/a')).toBe('leasing')
    config.tenantsLeasesService.url = 'http://svc/api'
    expect(serviceForUrl('http://svc/api/a')).toBe('leasing')
    expect(serviceForUrl('http://svc/apix')).toBeUndefined()
  })
})

describe('serviceAxios', () => {
  it('attaches the token to a service URL', async () => {
    // Arrange
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue('svc-token')
    const url = `${config.economyService.url}/invoices/1`
    const seen: (string | null)[] = []
    mockServer.use(recordAuthorization(url, seen))

    // Act
    await serviceAxios.get(url)

    // Assert
    expect(seen).toEqual(['Bearer svc-token'])
  })

  it('sends nothing to a non-service URL', async () => {
    // Arrange
    const getToken = jest
      .spyOn(serviceToken, 'getServiceToken')
      .mockResolvedValue('svc-token')
    const url = `${config.documentsService.url}/floorplan/1`
    const seen: (string | null)[] = []
    mockServer.use(recordAuthorization(url, seen))

    // Act
    await serviceAxios.get(url)

    // Assert
    expect(seen).toEqual([null])
    expect(getToken).not.toHaveBeenCalled()
  })

  it.each(['/health', '/swagger.json', '/openapi.json', '/HEALTH'])(
    'asks for no token for %s, which the service leaves open',
    async (path) => {
      // Arrange
      const getToken = jest
        .spyOn(serviceToken, 'getServiceToken')
        .mockResolvedValue('svc-token')
      const url = `${config.economyService.url}${path}`
      const seen: (string | null)[] = []
      mockServer.use(recordAuthorization(url, seen))

      // Act
      await serviceAxios.get(url)

      // Assert
      expect(seen).toEqual([null])
      expect(getToken).not.toHaveBeenCalled()
    }
  )

  it('matches the open paths below a base URL with a path', async () => {
    // Arrange
    const getToken = jest
      .spyOn(serviceToken, 'getServiceToken')
      .mockResolvedValue('svc-token')
    config.contactsService.url = 'http://contacts.test/api'
    const seen: (string | null)[] = []
    mockServer.use(
      recordAuthorization('http://contacts.test/api/health', seen),
      recordAuthorization('http://contacts.test/health', seen)
    )

    // Act
    await serviceAxios.get('http://contacts.test/api/health')

    // Assert
    expect(seen).toEqual([null])
    expect(getToken).not.toHaveBeenCalled()
  })

  it('attaches the token to a path that only starts like an open one', async () => {
    // Arrange
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue('svc-token')
    const url = `${config.economyService.url}/health/details`
    const seen: (string | null)[] = []
    mockServer.use(recordAuthorization(url, seen))

    // Act
    await serviceAxios.get(url)

    // Assert
    expect(seen).toEqual(['Bearer svc-token'])
  })

  it('keeps an Authorization header the caller set', async () => {
    // Arrange
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue('svc-token')
    const url = `${config.economyService.url}/invoices/1`
    const seen: (string | null)[] = []
    mockServer.use(recordAuthorization(url, seen))

    // Act
    await serviceAxios.get(url, { headers: { Authorization: 'Bearer own' } })

    // Assert
    expect(seen).toEqual(['Bearer own'])
  })

  it('handles a rejection on a thrown response', async () => {
    // Arrange
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue('svc-token')
    const handleRejection = jest.spyOn(
      serviceToken,
      'handleServiceAuthRejection'
    )
    const url = `${config.contactsService.url}/contacts`
    mockServer.use(http.get(url, rejected))

    // Act
    const error = await serviceAxios.get(url).catch((e: unknown) => e)

    // Assert
    expect(error).toBeInstanceOf(AxiosError)
    expect((error as AxiosError).response?.status).toBe(502)
    expect(handleRejection).toHaveBeenCalledWith('svc-token', {
      service: 'contacts',
      method: 'GET',
      path: '/contacts',
      status: 401,
    })
  })

  it("rejects a refusal as 502 under leasing's process-wide validateStatus", async () => {
    // Arrange
    // leasing-adapter sets this on the shared instance: anything below 500
    // resolves, so a refusal left as 401 would resolve with no data.
    const originalValidateStatus = axios.defaults.validateStatus
    axios.defaults.validateStatus = (status) => status >= 200 && status < 500
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue('svc-token')
    const url = `${config.tenantsLeasesService.url}/leases`
    mockServer.use(http.get(url, rejected))

    try {
      // Act
      const error = await serviceAxios.get(url).catch((e: unknown) => e)

      // Assert
      expect(error).toBeInstanceOf(AxiosError)
      expect((error as AxiosError).response?.status).toBe(502)
    } finally {
      axios.defaults.validateStatus = originalValidateStatus
    }
  })

  it("does not treat a route's own 401 as a rejection", async () => {
    // Arrange
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue('svc-token')
    const handleRejection = jest.spyOn(
      serviceToken,
      'handleServiceAuthRejection'
    )
    const url = `${config.contactsService.url}/contacts`
    mockServer.use(http.get(url, () => HttpResponse.json({}, { status: 401 })))

    // Act
    await serviceAxios.get(url).catch(() => undefined)

    // Assert
    expect(handleRejection).not.toHaveBeenCalled()
  })
})

describe('withServiceAuth', () => {
  it('resolves baseURL plus a relative path', async () => {
    // Arrange
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue('svc-token')
    const instance = withServiceAuth(
      axios.create({ baseURL: config.contactsService.url })
    )
    const seen: (string | null)[] = []
    mockServer.use(
      recordAuthorization(`${config.contactsService.url}/contacts`, seen)
    )

    // Act
    await instance.get('/contacts')

    // Assert
    expect(seen).toEqual(['Bearer svc-token'])
  })

  it('handles a rejection on a fulfilled response', async () => {
    // Arrange
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue('svc-token')
    const handleRejection = jest.spyOn(
      serviceToken,
      'handleServiceAuthRejection'
    )
    const instance = withServiceAuth(
      axios.create({
        baseURL: config.contactsService.url,
        validateStatus: () => true,
      })
    )
    mockServer.use(http.get(`${config.contactsService.url}/contacts`, rejected))

    // Act
    const response = await instance.get('/contacts')

    // Assert
    expect(response.status).toBe(502)
    expect(handleRejection).toHaveBeenCalledWith('svc-token', {
      service: 'contacts',
      method: 'GET',
      path: '/contacts',
      status: 401,
    })
  })

  it('adds its interceptors only once per instance', async () => {
    // Arrange
    const getToken = jest
      .spyOn(serviceToken, 'getServiceToken')
      .mockResolvedValue('svc-token')
    const instance = axios.create()
    withServiceAuth(withServiceAuth(instance))
    const url = `${config.economyService.url}/invoices/1`
    mockServer.use(recordAuthorization(url, []))

    // Act
    await instance.get(url)

    // Assert
    expect(getToken).toHaveBeenCalledTimes(1)
  })
})

describe('the Keycloak token request on the same instance', () => {
  const { url, realm } = config.auth.keycloak
  const tokenUrl = `${url}/realms/${realm}/protocol/openid-connect/token`
  const original = { ...config.auth.keycloak.serviceTokens }
  const ownToken = new jose.UnsecuredJWT({ azp: 'onecore-core' })
    .setExpirationTime(Math.floor(Date.now() / 1000) + 300)
    .encode()

  afterEach(() => {
    config.auth.keycloak.serviceTokens = { ...original }
    serviceToken.resetServiceTokenCache()
  })

  it('does not re-enter on the Keycloak token request', async () => {
    // Arrange
    serviceToken.resetServiceTokenCache()
    config.auth.keycloak.serviceTokens = {
      clientId: 'onecore-core',
      clientSecret: 'secret',
      audience: '',
      scope: '',
    }
    const tokenRequestAuth: (string | null)[] = []
    const seen: (string | null)[] = []
    const leaseUrl = `${config.tenantsLeasesService.url}/leases/1`
    mockServer.use(
      http.post(tokenUrl, ({ request }) => {
        tokenRequestAuth.push(request.headers.get('Authorization'))
        return HttpResponse.json({ access_token: ownToken })
      }),
      recordAuthorization(leaseUrl, seen)
    )

    // Core's token request goes out on axios's default instance, which is
    // the instance serviceAxios wraps.

    // Act
    await withServiceAuth(axios).get(leaseUrl)

    // Assert
    expect(seen).toEqual([`Bearer ${ownToken}`])
    expect(tokenRequestAuth).toEqual([null])
  })
})

describe('serviceClient', () => {
  const inspectionUrl = `${config.inspectionService.url}/inspections/xpand/1`

  it('attaches the token', async () => {
    // Arrange
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue('svc-token')
    const seen: (string | null)[] = []
    mockServer.use(recordAuthorization(inspectionUrl, seen))

    // Act
    await serviceClient<InspectionPaths>('inspection', {
      baseUrl: config.inspectionService.url,
    }).GET('/inspections/xpand/{inspectionId}', {
      params: { path: { inspectionId: '1' } },
    })

    // Assert
    expect(seen).toEqual(['Bearer svc-token'])
  })

  // A paths type for the open paths, which no generated type lists.
  type OpenPaths = {
    [P in '/health' | '/swagger.json']: {
      get: { responses: { 200: { content: never } } }
    }
  }

  it.each(['/health', '/swagger.json'] as const)(
    'sends no token to %s and does not ask for one',
    async (path) => {
      // Arrange
      const getToken = jest
        .spyOn(serviceToken, 'getServiceToken')
        .mockResolvedValue('svc-token')
      const seen: (string | null)[] = []
      mockServer.use(
        recordAuthorization(`${config.inspectionService.url}${path}`, seen)
      )

      // Act
      await serviceClient<OpenPaths>('inspection', {
        baseUrl: config.inspectionService.url,
      }).GET(path)

      // Assert
      expect(seen).toEqual([null])
      expect(getToken).not.toHaveBeenCalled()
    }
  )

  it('keeps an Authorization header the caller set', async () => {
    // Arrange
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue('svc-token')
    const seen: (string | null)[] = []
    mockServer.use(recordAuthorization(inspectionUrl, seen))

    // Act
    await serviceClient<InspectionPaths>('inspection', {
      baseUrl: config.inspectionService.url,
    }).GET('/inspections/xpand/{inspectionId}', {
      params: { path: { inspectionId: '1' } },
      headers: { Authorization: 'Bearer own' },
    })

    // Assert
    expect(seen).toEqual(['Bearer own'])
  })

  it('maps a rejection to 502', async () => {
    // Arrange
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue('svc-token')
    const handleRejection = jest.spyOn(
      serviceToken,
      'handleServiceAuthRejection'
    )
    mockServer.use(http.get(inspectionUrl, rejected))

    // Act
    const { response } = await serviceClient<InspectionPaths>('inspection', {
      baseUrl: config.inspectionService.url,
    }).GET('/inspections/xpand/{inspectionId}', {
      params: { path: { inspectionId: '1' } },
    })

    // Assert
    expect(response.status).toBe(502)
    expect(handleRejection).toHaveBeenCalledWith('svc-token', {
      service: 'inspection',
      method: 'GET',
      path: '/inspections/xpand/1',
      status: 401,
    })
  })
})
