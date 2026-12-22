import axios from 'axios'
jest.mock('@onecore/utilities', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
  loggedAxios: axios,
  axiosTypes: axios,
  // service-auth.ts compares response headers against these.
  SERVICE_AUTH_HEADER:
    jest.requireActual('@onecore/utilities').SERVICE_AUTH_HEADER,
  SERVICE_AUTH_REJECTED:
    jest.requireActual('@onecore/utilities').SERVICE_AUTH_REJECTED,
  isServiceAuthExemptPath:
    jest.requireActual('@onecore/utilities').isServiceAuthExemptPath,
}))

import nock from 'nock'

import config from '../../../common/config'
import { sendLeaseTerminationConfirmationEmail } from '../../communication-adapter'

const email = {
  to: 'tenant@example.com',
  contactCode: 'P123456',
  firstName: 'Anna',
  leaseId: '307-002-11-0201/11',
  endDate: new Date('2026-10-31'),
  rentalType: 'Bilplats' as const,
  lastName: 'Andersson',
  preferredMoveOutDate: '2026-10-15',
  rentalObjectAddress: 'Bilvägen 3',
  tenants: [
    {
      contactCode: 'P123456',
      fullName: 'Anna Andersson',
      birthDate: '1985-03-14',
      street: 'Storgatan 1',
      zipCode: '722 11',
      city: 'Västerås',
    },
  ],
}

afterEach(() => {
  nock.cleanAll()
  jest.restoreAllMocks()
})

describe('sendLeaseTerminationConfirmationEmail', () => {
  it('returns ok:true when communication service responds 204', async () => {
    nock(config.communicationService.url)
      .post('/sendLeaseTerminationConfirmation', (body) => {
        expect(body).toMatchObject({
          contactCode: 'P123456',
          leaseId: '307-002-11-0201/11',
          endDate: '2026-10-31',
          rentalType: 'Bilplats',
          preferredMoveOutDate: '2026-10-15',
          tenants: [expect.objectContaining({ birthDate: '1985-03-14' })],
        })
        return true
      })
      .reply(204)

    const result = await sendLeaseTerminationConfirmationEmail({ ...email })

    expect(result).toEqual({ ok: true, data: null })
  })

  it('redirects tenant email to tenantDefault outside production', async () => {
    const originalEnv = process.env.NODE_ENV
    process.env.NODE_ENV = 'test'

    nock(config.communicationService.url)
      .post('/sendLeaseTerminationConfirmation', (body) => {
        expect(body.to).toBe(config.emailAddresses.tenantDefault)
        return true
      })
      .reply(204)

    await sendLeaseTerminationConfirmationEmail({ ...email })

    process.env.NODE_ENV = originalEnv
  })

  it('returns ok:false when communication service responds non-204', async () => {
    nock(config.communicationService.url)
      .post('/sendLeaseTerminationConfirmation')
      .reply(500, { error: 'Infobip down' })

    const result = await sendLeaseTerminationConfirmationEmail({ ...email })

    expect(result).toEqual({ ok: false, err: 'unknown', statusCode: 500 })
  })

  it('returns ok:false when the HTTP call fails', async () => {
    nock(config.communicationService.url)
      .post('/sendLeaseTerminationConfirmation')
      .replyWithError('network error')

    const result = await sendLeaseTerminationConfirmationEmail({ ...email })

    expect(result).toEqual({ ok: false, err: 'unknown', statusCode: 500 })
  })
})
