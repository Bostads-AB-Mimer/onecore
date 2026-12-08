import nock from 'nock'
import * as jose from 'jose'

import config from '../../common/config'
import { sendEmail } from '../../adapters/communication-adapter'
import {
  getInvoiceRecipientsMissingAsCustomers,
  importInvoices,
} from '../../adapters/economy-adapter'
import {
  getExpiredListingsWithNoOffers,
  getHomeInsuranceExport,
  handleExpiredOffers,
} from '../../adapters/leasing-adapter'
import { resetServiceTokenCache } from '../../services/auth-service/service-token'

// The CronJobs run these adapter calls with no request behind them (no
// request store), so they must carry core's own client-credentials token.
// The scripts themselves are not imported: several run on import.

const { url, realm } = config.auth.keycloak
const tokenUrl = `${url}/realms/${realm}/protocol/openid-connect/token`
const ownToken = new jose.UnsecuredJWT({ azp: 'onecore-core' })
  .setExpirationTime(Math.floor(Date.now() / 1000) + 300)
  .encode()

const original = { ...config.auth.keycloak.serviceTokens }
let grantTypes: string[] = []

// axios goes through node's http module, where other suites in the same jest
// worker leave nock interceptors behind, so nock records the calls here.
const keycloak = new URL(tokenUrl)
const recordAuthorization = (baseUrl: string, seen: (string | null)[]) => {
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

beforeEach(() => {
  resetServiceTokenCache()
  grantTypes = []
  config.auth.keycloak.serviceTokens = {
    clientId: 'onecore-core',
    clientSecret: 's',
    audience: 'onecore-services',
    scope: 'onecore-services-aud',
  }
  nock(keycloak.origin)
    .persist()
    .post(keycloak.pathname)
    .reply((_uri, body) => {
      grantTypes.push(new URLSearchParams(String(body)).get('grant_type') ?? '')
      return [200, { access_token: ownToken }]
    })
})
afterEach(() => {
  nock.cleanAll()
  config.auth.keycloak.serviceTokens = { ...original }
})

const jobCalls: [string, () => string, () => Promise<unknown>][] = [
  [
    'handle-expire-offers: handleExpiredOffers',
    () => config.tenantsLeasesService.url,
    () => handleExpiredOffers(),
  ],
  [
    'start-offer-batches: getExpiredListingsWithNoOffers',
    () => config.tenantsLeasesService.url,
    () => getExpiredListingsWithNoOffers(),
  ],
  [
    'lf-insurance-export: getHomeInsuranceExport',
    () => config.tenantsLeasesService.url,
    () => getHomeInsuranceExport(),
  ],
  [
    'export-rental-invoice-accounting: importInvoices',
    () => config.economyService.url,
    () => importInvoices('001'),
  ],
  [
    'export-rental-invoice-accounting: getInvoiceRecipientsMissingAsCustomers',
    () => config.economyService.url,
    () => getInvoiceRecipientsMissingAsCustomers('001'),
  ],
  [
    'export-rental-invoice-accounting: sendEmail',
    () => config.communicationService.url,
    () => sendEmail({ to: 'a@example.com', subject: 's', body: 'b' }),
  ],
]

describe("CronJob adapter calls carry core's own token", () => {
  it.each(jobCalls)('%s', async (_name, baseUrl, call) => {
    // Arrange
    const seen: (string | null)[] = []
    recordAuthorization(baseUrl(), seen)

    // Act
    await call().catch(() => undefined)

    // Assert
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((h) => h === `Bearer ${ownToken}`)).toBe(true)
    expect(grantTypes).toEqual(['client_credentials'])
  })
})
