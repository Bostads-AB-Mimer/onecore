import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import nock from 'nock'

import config from '../../common/config'
import * as serviceToken from '../../services/auth-service/service-token'
import * as communicationAdapter from '../communication-adapter'
import { contactsAdapter } from '../contacts-adapter'
import * as economyAdapter from '../economy-adapter'
import * as fileStorageAdapter from '../file-storage-adapter'
import * as inspectionAdapter from '../inspection-adapter'
import { getLease } from '../leasing-adapter/leases'
import * as propertyBaseAdapter from '../property-base-adapter'
import * as propertyManagementAdapter from '../property-management-adapter'
import * as workOrderAdapter from '../work-order-adapter'

const mockServer = setupServer()

beforeAll(() => mockServer.listen())
afterEach(() => {
  nock.cleanAll()
  mockServer.resetHandlers()
  jest.restoreAllMocks()
})
afterAll(() => mockServer.close())

type GuidesModule = typeof import('../communication-adapter/guides')

/**
 * communication's typed client is created when its module loads, and
 * openapi-fetch keeps the global fetch it finds then, so msw (which patches
 * fetch in listen()) never sees its requests if it loads first. This loads it
 * fresh, after listen(), with the token stubbed in the same module registry.
 */
const listGuidesLoadedAfterMsw: GuidesModule['listGuides'] = (query) => {
  let guides: GuidesModule | undefined
  jest.isolateModules(() => {
    jest
      .spyOn(
        jest.requireActual<typeof serviceToken>(
          '../../services/auth-service/service-token'
        ),
        'getServiceToken'
      )
      .mockResolvedValue('svc-token')
    guides = jest.requireActual<GuidesModule>('../communication-adapter/guides')
  })
  if (!guides) throw new Error('communication guides module did not load')
  return guides.listGuides(query)
}

// axios goes through node's http module, where other suites in the same jest
// worker leave nock interceptors behind, so it is recorded with nock here
// (which then answers first). fetch (openapi-fetch) is recorded with msw.
type Transport = 'http' | 'fetch'

const recordAuthorization = (
  transport: Transport,
  baseUrl: string,
  seen: (string | null)[]
) => {
  if (transport === 'fetch') {
    mockServer.use(
      http.all(`${baseUrl}/*`, ({ request }) => {
        seen.push(request.headers.get('Authorization'))
        return HttpResponse.json({})
      })
    )
    return
  }
  const record = function (this: nock.ReplyFnContext): [number, object] {
    const header = this.req.headers.authorization
    seen.push(typeof header === 'string' ? header : null)
    return [200, {}]
  }
  nock(baseUrl)
    .persist()
    .get(/.*/)
    .reply(record)
    .post(/.*/)
    .reply(record)
    .put(/.*/)
    .reply(record)
}

// One real adapter call per service and client style. The response body
// doesn't matter: only the Authorization header the service would see.
const calls: [string, Transport, () => string, () => Promise<unknown>][] = [
  [
    'leasing (loggedAxios)',
    'http',
    () => config.tenantsLeasesService.url,
    () => getLease('1'),
  ],
  [
    'contacts (own axios instance)',
    'http',
    () => config.contactsService.url,
    () => contactsAdapter.listContacts(['x']),
  ],
  [
    'economy (loggedAxios)',
    'http',
    () => config.economyService.url,
    () => economyAdapter.getInvoiceByInvoiceId('1'),
  ],
  [
    'file-storage (loggedAxios)',
    'http',
    () => config.fileStorageService.url,
    () => fileStorageAdapter.getFileMetadata('a.pdf'),
  ],
  [
    'property-management (loggedAxios)',
    'http',
    () => config.propertyInfoService.url,
    () => propertyManagementAdapter.getRentalProperty('1'),
  ],
  [
    'property-base (openapi-fetch)',
    'fetch',
    () => config.propertyBaseService.url,
    () => propertyBaseAdapter.getCompanies(),
  ],
  [
    'property-base (plain axios)',
    'http',
    () => config.propertyBaseService.url,
    () => propertyBaseAdapter.searchRentalBlocks({}),
  ],
  [
    'inspection (openapi-fetch)',
    'fetch',
    () => config.inspectionService.url,
    () => inspectionAdapter.getXpandInspectionById('1'),
  ],
  [
    'work-order (openapi-fetch)',
    'fetch',
    () => config.workOrderService.url,
    () => workOrderAdapter.getWorkOrdersByContactCode('P1'),
  ],
  [
    'communication (openapi-fetch)',
    'fetch',
    () => config.communicationService.url,
    () => listGuidesLoadedAfterMsw({ includeDrafts: false }),
  ],
  [
    'communication (loggedAxios)',
    'http',
    () => config.communicationService.url,
    () =>
      communicationAdapter.sendEmail({
        to: 'a@example.com',
        subject: 's',
        body: 'b',
      }),
  ],
]

describe('every service call carries the service token', () => {
  it.each(calls)('%s', async (_name, transport, baseUrl, call) => {
    // Arrange
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue('svc-token')
    const seen: (string | null)[] = []
    recordAuthorization(transport, baseUrl(), seen)

    // Act
    await call().catch(() => undefined)

    // Assert
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((h) => h === 'Bearer svc-token')).toBe(true)
  })
})
