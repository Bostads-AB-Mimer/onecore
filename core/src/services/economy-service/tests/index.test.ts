import axios from 'axios'
jest.mock('@onecore/utilities', () => {
  return {
    logger: {
      info: () => {
        return
      },
      error: () => {
        return
      },
    },
    loggedAxios: axios,
    axiosTypes: axios,
    // service-auth.ts compares response headers against these.
    SERVICE_AUTH_HEADER:
      jest.requireActual('@onecore/utilities').SERVICE_AUTH_HEADER,
    SERVICE_AUTH_REJECTED:
      jest.requireActual('@onecore/utilities').SERVICE_AUTH_REJECTED,
    isServiceAuthExemptPath:
      jest.requireActual('@onecore/utilities').isServiceAuthExemptPath,
    generateRouteMetadata: jest.fn(() => ({})),
    makeSuccessResponseBody: jest.fn((content, metadata) => ({
      content,
      ...metadata,
    })),
  }
})

import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'
import type { Contact } from '@onecore/contacts/domain'
import { economy } from '@onecore/types'

import { routes } from '../index'
import * as economyAdapter from '../../../adapters/economy-adapter'
import * as leasingAdapter from '../../../adapters/leasing-adapter'
import * as communicationAdapter from '../../../adapters/communication-adapter'
import { tenantAwareContactLookup } from '../../../processes/contacts/protected-tenants'

const INVOICE_DEFERRAL_ROLE = 'invoice-deferral'

const TEST_USER = {
  email: 'admin@mimer.nu',
  name: 'Admin',
  preferred_username: 'admin',
  realm_access: { roles: ['api-access', INVOICE_DEFERRAL_ROLE] },
}

let mockUser: typeof TEST_USER = TEST_USER

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(bodyParser())
app.use((ctx, next) => {
  ctx.state.user = mockUser
  return next()
})
app.use(router.routes())

describe('economy-service routes', () => {
  afterEach(() => jest.restoreAllMocks())

  describe('GET /invoices/:ocr/pdf', () => {
    const pdfBuffer = Buffer.from('%PDF-1.4 mock')
    const contentDisposition = 'attachment; filename=Hyresavi.pdf'

    it('returns 200 with pdf bytes and headers on success', async () => {
      jest.spyOn(economyAdapter, 'getInvoicePdf').mockResolvedValueOnce({
        ok: true,
        data: { data: pdfBuffer, contentDisposition },
      })

      const res = await request(app.callback()).get(
        '/invoices/552606001476999/pdf'
      )

      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toMatch('application/pdf')
      expect(res.headers['content-disposition']).toBe(
        'attachment; filename="Hyresavi.pdf"'
      )
      expect(Buffer.from(res.body)).toEqual(pdfBuffer)
    })

    it('quotes an upstream filename that browsers would reject', async () => {
      jest.spyOn(economyAdapter, 'getInvoicePdf').mockResolvedValueOnce({
        ok: true,
        data: {
          data: pdfBuffer,
          contentDisposition:
            'attachment; filename=Hyresavi 2026-11-30 - Avtal(1298, 1299).pdf',
        },
      })

      const res = await request(app.callback()).get(
        '/invoices/552606001476999/pdf'
      )

      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toMatch('application/pdf')
      expect(res.headers['content-disposition']).toBe(
        'attachment; filename="Hyresavi 2026-11-30 - Avtal(1298, 1299).pdf"'
      )
    })

    it('returns 404 when invoice is not found', async () => {
      jest.spyOn(economyAdapter, 'getInvoicePdf').mockResolvedValueOnce({
        ok: false,
        err: 'not-found',
      })

      const res = await request(app.callback()).get('/invoices/NONEXISTENT/pdf')

      expect(res.status).toBe(404)
    })

    it('returns 500 on unknown error', async () => {
      jest.spyOn(economyAdapter, 'getInvoicePdf').mockResolvedValueOnce({
        ok: false,
        err: 'unknown',
      })

      const res = await request(app.callback()).get(
        '/invoices/552606001476999/pdf'
      )

      expect(res.status).toBe(500)
    })
  })

  describe('GET /invoices/by-contact-code/:contactCode', () => {
    it.each([
      ['not-found' as const, 404],
      ['unavailable' as const, 503],
      ['unknown' as const, 500],
    ])('returns %s as %i with the reason', async (err, status) => {
      jest
        .spyOn(economyAdapter, 'getInvoicesByContactCode')
        .mockResolvedValueOnce({ ok: false, err })

      const res = await request(app.callback()).get(
        '/invoices/by-contact-code/P123456'
      )

      expect(res.status).toBe(status)
      expect(res.body.reason).toBe(err)
    })
  })

  describe('GET /invoices/:contactCode/credit-check', () => {
    it('returns 503 with the reason when invoices are unavailable', async () => {
      jest
        .spyOn(economyAdapter, 'getInvoicesSentToDebtCollection')
        .mockResolvedValueOnce({ ok: false, err: 'unavailable' })

      const res = await request(app.callback()).get(
        '/invoices/P123456/credit-check'
      )

      expect(res.status).toBe(503)
      expect(res.body.reason).toBe('unavailable')
    })

    it('returns 500 on unknown error', async () => {
      jest
        .spyOn(economyAdapter, 'getInvoicesSentToDebtCollection')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        '/invoices/P123456/credit-check'
      )

      expect(res.status).toBe(500)
    })
  })

  describe('PUT /invoices/:invoiceId/deferral', () => {
    beforeEach(() => {
      jest.clearAllMocks()
      mockUser = TEST_USER
    })

    const validBody = {
      endDate: '2026-06-30',
      reason: 'Betalningsplan överenskommen.',
    }

    const mockSuccess = () => {
      jest
        .spyOn(economyAdapter, 'deferInvoice')
        .mockResolvedValue({ ok: true, data: true })
    }

    it('returns 400 when endDate is missing', async () => {
      const res = await request(app.callback())
        .put('/invoices/55123456/deferral')
        .send({})

      expect(res.status).toBe(400)
    })

    it('returns 400 when reason is missing', async () => {
      const res = await request(app.callback())
        .put('/invoices/55123456/deferral')
        .send({ endDate: validBody.endDate })

      expect(res.status).toBe(400)
    })

    it('returns 403 when user lacks invoice-deferral role', async () => {
      mockUser = {
        ...TEST_USER,
        realm_access: { roles: ['api-access'] },
      }

      const res = await request(app.callback())
        .put('/invoices/55123456/deferral')
        .send(validBody)

      expect(res.status).toBe(403)
    })

    it('returns 403 rather than 400 for an invalid body without the invoice-deferral role', async () => {
      // Arrange
      mockUser = {
        ...TEST_USER,
        realm_access: { roles: ['api-access'] },
      }

      // Act
      const res = await request(app.callback())
        .put('/invoices/55123456/deferral')
        .send({})

      // Assert
      expect(res.status).toBe(403)
    })

    it('returns 403 without the invoice-deferral role when the path has a trailing slash', async () => {
      // Arrange
      mockUser = {
        ...TEST_USER,
        realm_access: { roles: ['api-access'] },
      }
      const deferSpy = jest.spyOn(economyAdapter, 'deferInvoice')

      // Act: the router is not strict, so this still matches the route.
      const res = await request(app.callback())
        .put('/invoices/55123456/deferral/')
        .send(validBody)

      // Assert
      expect(res.status).toBe(403)
      expect(deferSpy).not.toHaveBeenCalled()
    })

    it('returns 200 when both Xledger and Tenfast succeed', async () => {
      mockSuccess()

      const res = await request(app.callback())
        .put('/invoices/55123456/deferral')
        .send(validBody)

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual({ ok: true })
    })

    it('calls economy deferInvoice with invoiceId, endDate, madeByEmail from token and reason', async () => {
      mockSuccess()
      const spy = jest.spyOn(economyAdapter, 'deferInvoice')

      await request(app.callback())
        .put('/invoices/55123456/deferral')
        .send(validBody)

      expect(spy).toHaveBeenCalledWith({
        invoiceId: '55123456',
        endDate: validBody.endDate,
        madeByEmail: TEST_USER.email,
        reason: validBody.reason,
      })
    })

    it('returns 500 with code xledger-failed and sends notification when Xledger fails', async () => {
      jest.spyOn(economyAdapter, 'deferInvoice').mockResolvedValue({
        ok: false,
        err: 'xledger-failed',
        statusCode: 500,
      })
      const emailSpy = jest
        .spyOn(communicationAdapter, 'sendEmail')
        .mockResolvedValue({ ok: true, data: null })

      const res = await request(app.callback())
        .put('/invoices/55123456/deferral')
        .send(validBody)

      expect(res.status).toBe(500)
      expect(res.body.code).toBe('xledger-failed')
      expect(emailSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: 'Fel: anstånd kunde inte registreras i Xledger',
          body: expect.stringContaining('55123456'),
        })
      )
    })

    it('returns 500 with code tenfast-failed and sends notification when Tenfast fails', async () => {
      jest.spyOn(economyAdapter, 'deferInvoice').mockResolvedValue({
        ok: false,
        err: 'tenfast-failed',
        statusCode: 500,
      })
      const emailSpy = jest
        .spyOn(communicationAdapter, 'sendEmail')
        .mockResolvedValue({ ok: true, data: null })

      const res = await request(app.callback())
        .put('/invoices/55123456/deferral')
        .send(validBody)

      expect(res.status).toBe(500)
      expect(res.body.code).toBe('tenfast-failed')
      expect(emailSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: 'Fel: anstånd kunde inte registreras i Tenfast',
        })
      )
    })

    it('returns 422 with code invoice-not-eligible when economy rejects invoice', async () => {
      jest.spyOn(economyAdapter, 'deferInvoice').mockResolvedValue({
        ok: false,
        err: 'invoice-not-eligible',
        statusCode: 422,
      })

      const res = await request(app.callback())
        .put('/invoices/55123456/deferral')
        .send(validBody)

      expect(res.status).toBe(422)
      expect(res.body.code).toBe('invoice-not-eligible')
    })

    it('returns 404 with code invoice-not-found when economy cannot find invoice', async () => {
      jest.spyOn(economyAdapter, 'deferInvoice').mockResolvedValue({
        ok: false,
        err: 'invoice-not-found',
        statusCode: 404,
      })

      const res = await request(app.callback())
        .put('/invoices/55123456/deferral')
        .send(validBody)

      expect(res.status).toBe(404)
      expect(res.body.code).toBe('invoice-not-found')
    })

    it('still returns 500 even if notification email itself fails', async () => {
      jest.spyOn(economyAdapter, 'deferInvoice').mockResolvedValue({
        ok: false,
        err: 'xledger-failed',
        statusCode: 500,
      })
      jest
        .spyOn(communicationAdapter, 'sendEmail')
        .mockRejectedValue(new Error('email down'))

      const res = await request(app.callback())
        .put('/invoices/55123456/deferral')
        .send(validBody)

      expect(res.status).toBe(500)
    })
  })

  describe('POST /invoices/notify-batch', () => {
    const mockInvoice = {
      invoiceId: '552606001476999',
      leaseIds: ['705-024-01-0101/14'],
      expirationDate: '2026-02-28T00:00:00.000Z',
      amount: 5432,
    }

    const mockLease = {
      tenantContactIds: ['P174691'],
      rentalObject: { address: 'Testgatan 1' },
    }

    // Only the fields the notification reads.
    const mockContact = (
      overrides: Partial<{
        emails: { emailAddress: string; isPrimary: boolean }[]
        protectedIdentity: boolean
        fullName: string
      }> = {}
    ) =>
      ({
        contactCode: 'P174691',
        type: 'individual',
        protectedIdentity: overrides.protectedIdentity ?? false,
        personal: {
          firstName: 'Anna',
          lastName: 'Andersson',
          fullName: overrides.fullName ?? 'Anna Andersson',
        },
        communication: {
          emailAddresses: (
            overrides.emails ?? [
              { emailAddress: 'anna@example.com', isPrimary: true },
            ]
          ).map((e) => ({ ...e, type: 'private' })),
          phoneNumbers: [],
          specialAttention: false,
        },
      }) as unknown as Contact

    const mockPdf = {
      data: Buffer.from('%PDF-1.4 mock'),
      contentDisposition: 'attachment; filename=Hyresavi.pdf',
    }

    const setupHappyPath = () => {
      jest
        .spyOn(economyAdapter, 'getInvoiceByOcr')
        .mockResolvedValue({ ok: true, data: mockInvoice as any })
      jest
        .spyOn(economyAdapter, 'getInvoicePdf')
        .mockResolvedValue({ ok: true, data: mockPdf })
      jest.spyOn(leasingAdapter, 'getLease').mockResolvedValue(mockLease as any)
      jest
        .spyOn(tenantAwareContactLookup, 'getByContactCode')
        .mockResolvedValue({ ok: true, data: mockContact() })
      jest
        .spyOn(communicationAdapter, 'sendInvoiceNotificationEmail')
        .mockResolvedValue({ ok: true, data: null })
    }

    it('returns 400 when ocrs is missing', async () => {
      const res = await request(app.callback())
        .post('/invoices/notify-batch')
        .send({})
      expect(res.status).toBe(400)
    })

    it('returns 400 when ocrs is empty array', async () => {
      const res = await request(app.callback())
        .post('/invoices/notify-batch')
        .send({ ocrs: [] })
      expect(res.status).toBe(400)
    })

    it('returns 400 when ocrs exceeds 1000 items', async () => {
      const res = await request(app.callback())
        .post('/invoices/notify-batch')
        .send({ ocrs: Array.from({ length: 1001 }, (_, i) => String(i)) })
      expect(res.status).toBe(400)
    })

    it('returns 400 when ocrs contains non-strings', async () => {
      const res = await request(app.callback())
        .post('/invoices/notify-batch')
        .send({ ocrs: [123] })
      expect(res.status).toBe(400)
    })

    it('returns 200 with sent list on success', async () => {
      setupHappyPath()

      const res = await request(app.callback())
        .post('/invoices/notify-batch')
        .send({ ocrs: ['552606001476999'] })

      expect(res.status).toBe(200)
      expect(res.body.content.sent).toEqual(['552606001476999'])
      expect(res.body.content.failed).toEqual([])
      expect(res.body.content.totalSent).toBe(1)
      expect(res.body.content.totalFailed).toBe(0)
    })

    it('adds to failed when invoice not found', async () => {
      jest
        .spyOn(economyAdapter, 'getInvoiceByOcr')
        .mockResolvedValue({ ok: false, err: 'not-found' })
      jest
        .spyOn(economyAdapter, 'getInvoicePdf')
        .mockResolvedValue({ ok: true, data: mockPdf })

      const res = await request(app.callback())
        .post('/invoices/notify-batch')
        .send({ ocrs: ['MISSING'] })

      expect(res.status).toBe(200)
      expect(res.body.content.sent).toEqual([])
      expect(res.body.content.failed).toEqual([
        { ocr: 'MISSING', error: 'not-found' },
      ])
    })

    it('adds to failed when lease not found', async () => {
      jest
        .spyOn(economyAdapter, 'getInvoiceByOcr')
        .mockResolvedValue({ ok: true, data: mockInvoice as any })
      jest
        .spyOn(economyAdapter, 'getInvoicePdf')
        .mockResolvedValue({ ok: true, data: mockPdf })
      jest.spyOn(leasingAdapter, 'getLease').mockResolvedValue(null)

      const res = await request(app.callback())
        .post('/invoices/notify-batch')
        .send({ ocrs: ['552606001476999'] })

      expect(res.status).toBe(200)
      expect(res.body.content.failed).toEqual([
        { ocr: '552606001476999', error: 'lease-not-found' },
      ])
    })

    it('adds to failed when contact has no email', async () => {
      jest
        .spyOn(economyAdapter, 'getInvoiceByOcr')
        .mockResolvedValue({ ok: true, data: mockInvoice as any })
      jest
        .spyOn(economyAdapter, 'getInvoicePdf')
        .mockResolvedValue({ ok: true, data: mockPdf })
      jest.spyOn(leasingAdapter, 'getLease').mockResolvedValue(mockLease as any)
      jest
        .spyOn(tenantAwareContactLookup, 'getByContactCode')
        .mockResolvedValue({ ok: true, data: mockContact({ emails: [] }) })

      const res = await request(app.callback())
        .post('/invoices/notify-batch')
        .send({ ocrs: ['552606001476999'] })

      expect(res.status).toBe(200)
      expect(res.body.content.failed).toEqual([
        { ocr: '552606001476999', error: 'no-email' },
      ])
    })

    it('emails the primary address of the tenant from the contacts service', async () => {
      setupHappyPath()

      await request(app.callback())
        .post('/invoices/notify-batch')
        .send({ ocrs: ['552606001476999'] })

      expect(tenantAwareContactLookup.getByContactCode).toHaveBeenCalledWith(
        'P174691'
      )
      expect(
        communicationAdapter.sendInvoiceNotificationEmail
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          firstName: 'Anna',
          address: 'Testgatan 1',
        })
      )
    })

    it('adds to failed when the tenant is a protected identity returned redacted', async () => {
      setupHappyPath()
      jest
        .spyOn(tenantAwareContactLookup, 'getByContactCode')
        .mockResolvedValue({
          ok: true,
          data: mockContact({
            protectedIdentity: true,
            fullName: 'redacted',
            emails: [{ emailAddress: 'redacted', isPrimary: true }],
          }),
        })

      const res = await request(app.callback())
        .post('/invoices/notify-batch')
        .send({ ocrs: ['552606001476999'] })

      expect(res.status).toBe(200)
      expect(res.body.content.failed).toEqual([
        { ocr: '552606001476999', error: 'protected-identity' },
      ])
      expect(
        communicationAdapter.sendInvoiceNotificationEmail
      ).not.toHaveBeenCalled()
    })

    it.each([
      ['not-found', 'not-found'],
      ['unknown', 'unknown'],
    ] as const)(
      'adds to failed when the contact lookup answers %s',
      async (lookupError, batchError) => {
        setupHappyPath()
        jest
          .spyOn(tenantAwareContactLookup, 'getByContactCode')
          .mockResolvedValue({ ok: false, err: lookupError })

        const res = await request(app.callback())
          .post('/invoices/notify-batch')
          .send({ ocrs: ['552606001476999'] })

        expect(res.body.content.failed).toEqual([
          { ocr: '552606001476999', error: batchError },
        ])
      }
    )

    it('adds to failed when invoice has no expiration date', async () => {
      jest.spyOn(economyAdapter, 'getInvoiceByOcr').mockResolvedValue({
        ok: true,
        data: { ...mockInvoice, expirationDate: undefined } as any,
      })
      jest
        .spyOn(economyAdapter, 'getInvoicePdf')
        .mockResolvedValue({ ok: true, data: mockPdf })
      jest.spyOn(leasingAdapter, 'getLease').mockResolvedValue(mockLease as any)
      jest
        .spyOn(tenantAwareContactLookup, 'getByContactCode')
        .mockResolvedValue({ ok: true, data: mockContact() })

      const res = await request(app.callback())
        .post('/invoices/notify-batch')
        .send({ ocrs: ['552606001476999'] })

      expect(res.status).toBe(200)
      expect(res.body.content.failed).toEqual([
        { ocr: '552606001476999', error: 'missing-expiration-date' },
      ])
    })

    it('handles mix of successful and failed invoices', async () => {
      jest
        .spyOn(economyAdapter, 'getInvoiceByOcr')
        .mockResolvedValueOnce({ ok: true, data: mockInvoice as any })
        .mockResolvedValueOnce({ ok: false, err: 'not-found' })
      jest
        .spyOn(economyAdapter, 'getInvoicePdf')
        .mockResolvedValueOnce({ ok: true, data: mockPdf })
        .mockResolvedValueOnce({ ok: true, data: mockPdf })
      jest.spyOn(leasingAdapter, 'getLease').mockResolvedValue(mockLease as any)
      jest
        .spyOn(tenantAwareContactLookup, 'getByContactCode')
        .mockResolvedValue({ ok: true, data: mockContact() })
      jest
        .spyOn(communicationAdapter, 'sendInvoiceNotificationEmail')
        .mockResolvedValue({ ok: true, data: null })

      const res = await request(app.callback())
        .post('/invoices/notify-batch')
        .send({ ocrs: ['552606001476999', 'MISSING'] })

      expect(res.status).toBe(200)
      expect(res.body.content.sent).toEqual(['552606001476999'])
      expect(res.body.content.failed).toEqual([
        { ocr: 'MISSING', error: 'not-found' },
      ])
      expect(res.body.content.totalSent).toBe(1)
      expect(res.body.content.totalFailed).toBe(1)
    })
  })

  describe('POST /imd/process', () => {
    it('returns 200 with enriched data on success', async () => {
      const mockData = {
        totalRows: 3,
        numEnriched: 2,
        numUnprocessed: 1,
        enrichedCsv: 'header\nrow1',
        unprocessedCsv: 'header\nrow1',
      }

      jest.spyOn(economyAdapter, 'processIMD').mockResolvedValue({
        ok: true,
        data: mockData,
      })

      const csv =
        '306-008-01-0201;2026-01-01;2026-01-31;VV;129;136;7,58;621,68;;82;m3;;;1'

      const res = await request(app.callback())
        .post('/imd/process')
        .send({ csv })

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual(mockData)
      expect(() =>
        economy.ProcessIMDResponseSchema.parse(res.body.content)
      ).not.toThrow()
    })

    it('returns 400 when csv is missing', async () => {
      const res = await request(app.callback()).post('/imd/process').send({})

      expect(res.status).toBe(400)
    })

    it('returns 400 when csv is empty string', async () => {
      const res = await request(app.callback())
        .post('/imd/process')
        .send({ csv: '' })

      expect(res.status).toBe(400)
    })

    it('returns 400 when csv has too few columns', async () => {
      const res = await request(app.callback())
        .post('/imd/process')
        .send({ csv: 'only;three;columns' })

      expect(res.status).toBe(400)
    })

    it('returns 400 with reason when adapter returns invalid-csv', async () => {
      jest.spyOn(economyAdapter, 'processIMD').mockResolvedValue({
        ok: false,
        err: 'invalid-csv',
        statusCode: 400,
      })

      const csv =
        '306-008-01-0201;2026-01-01;2026-01-31;VV;129;136;7,58;621,68;;82;m3;;;1'

      const res = await request(app.callback())
        .post('/imd/process')
        .send({ csv })

      expect(res.status).toBe(400)
      expect(res.body.error).toBe('Invalid CSV format')
      expect(res.body.reason).toBe('invalid-csv')
    })

    it('returns 500 when adapter returns error', async () => {
      jest.spyOn(economyAdapter, 'processIMD').mockResolvedValue({
        ok: false,
        err: 'unknown',
        statusCode: 500,
      })

      const csv =
        '306-008-01-0201;2026-01-01;2026-01-31;VV;129;136;7,58;621,68;;82;m3;;;1'

      const res = await request(app.callback())
        .post('/imd/process')
        .send({ csv })

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('Processing failed')
    })
  })

  describe('POST /invoice-channels', () => {
    const recipients = [
      { recipientId: 'P000111', recipientType: 'individual' },
      { recipientId: 'P000222', recipientType: 'individual' },
    ]

    it('returns 200 with channel data on success', async () => {
      const mockData = [
        {
          referenceId: 'P000111',
          availableInChannels: ['Kivra'],
          notAvailableInChannels: ['eInvoiceB2C'],
        },
        {
          referenceId: 'P000222',
          availableInChannels: ['eInvoiceB2C'],
          notAvailableInChannels: ['Kivra'],
        },
      ]

      jest.spyOn(economyAdapter, 'getInvoiceChannels').mockResolvedValue({
        ok: true,
        data: mockData as any,
      })

      const res = await request(app.callback())
        .post('/invoice-channels')
        .send({ recipients })

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual(mockData)
      expect(economyAdapter.getInvoiceChannels).toHaveBeenCalledWith(recipients)
    })

    it('returns 400 when recipients is missing', async () => {
      const res = await request(app.callback())
        .post('/invoice-channels')
        .send({})

      expect(res.status).toBe(400)
    })

    it('returns 500 when adapter returns error', async () => {
      jest.spyOn(economyAdapter, 'getInvoiceChannels').mockResolvedValue({
        ok: false,
        err: 'unknown',
      })

      const res = await request(app.callback())
        .post('/invoice-channels')
        .send({ recipients })

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('unknown')
    })
  })

  describe('GET /autogiro-consent/:nationalRegistrationNumber', () => {
    const mockConsent: { payerSSN: string; status: 'ACTIVE' | 'MANUAL' } = {
      payerSSN: '191212121212',
      status: 'ACTIVE',
    }

    it('returns 200 with consent data on success', async () => {
      jest.spyOn(economyAdapter, 'getAutogiroConsent').mockResolvedValue({
        ok: true,
        data: mockConsent,
      })

      const res = await request(app.callback()).get(
        '/autogiro-consent/191212121212'
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual(mockConsent)
      expect(economyAdapter.getAutogiroConsent).toHaveBeenCalledWith(
        '191212121212'
      )
    })

    it('returns 404 when no consent found', async () => {
      jest.spyOn(economyAdapter, 'getAutogiroConsent').mockResolvedValue({
        ok: false,
        err: 'not-found',
      })

      const res = await request(app.callback()).get(
        '/autogiro-consent/191212121212'
      )

      expect(res.status).toBe(404)
    })

    it('returns 500 when adapter returns error', async () => {
      jest.spyOn(economyAdapter, 'getAutogiroConsent').mockResolvedValue({
        ok: false,
        err: 'unknown',
      })

      const res = await request(app.callback()).get(
        '/autogiro-consent/191212121212'
      )

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('Unknown error')
    })
  })
})
