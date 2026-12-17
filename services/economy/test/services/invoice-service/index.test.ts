import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'

import * as xledgerAdapter from '@src/services/common/adapters/xledger-adapter'
import * as tenfastAdapter from '@src/common/adapters/tenfast/tenfast-adapter'
import * as invoiceService from '@src/services/invoice-service/service'
import * as commonXpandAdapter from '@src/services/common/adapters/xpand-db-adapter'
import * as xpandAdapter from '@src/services/invoice-service/adapters/xpand-db-adapter'
import { routes } from '@src/services/invoice-service'

import * as factory from '@test/factories'
import {
  schemas,
  Invoice,
  SubmitMiscellaneousInvoiceErrorCodes,
} from '@onecore/types'
import { logger } from '@onecore/utilities'

const parsedXledger = (invoice: Invoice) => ({ invoice })
const parsedTenfast = (invoice: Invoice) => ({ invoice })

const app = new Koa()
const router = new KoaRouter()

app.use(bodyParser())
routes(router)
app.use(router.routes())

describe('Invoice Service', () => {
  describe('GET /invoices/bycontactcode/:contactCode', () => {
    beforeEach(() => {
      // No Xpand invoices or rows unless a test says otherwise. The merge
      // itself is covered in get-invoices-by-contact-code.test.ts.
      jest
        .spyOn(xpandAdapter, 'getInvoicesByContactCode')
        .mockResolvedValue(undefined)
      jest.spyOn(xpandAdapter, 'getInvoiceRows').mockResolvedValue([])
    })

    it('responds with 400 if invalid query params', async () => {
      const res = await request(app.callback()).get(
        `/invoices/bycontactcode/P123456?from=invalid`
      )

      expect(res.status).toBe(400)
    })

    it('responds with 503 and xledger-unavailable when Xledger is unavailable', async () => {
      jest
        .spyOn(xledgerAdapter, 'getInvoicesByContactCode')
        .mockRejectedValueOnce(new xledgerAdapter.XledgerUnavailableError(503))
      jest
        .spyOn(tenfastAdapter, 'getInvoicesByContactCode')
        .mockResolvedValueOnce([])

      const res = await request(app.callback()).get(
        `/invoices/bycontactcode/P123456`
      )

      expect(res.status).toBe(503)
      expect(res.body.error).toBe('xledger-unavailable')
    })

    it('responds with 503 and logs a warning when Xledger API credits are exhausted', async () => {
      // Arrange
      // logger is mocked for the whole run, so drop calls from earlier tests.
      const warnLog = jest.spyOn(logger, 'warn')
      const errorLog = jest.spyOn(logger, 'error')
      warnLog.mockClear()
      errorLog.mockClear()
      jest
        .spyOn(xledgerAdapter, 'getInvoicesByContactCode')
        .mockRejectedValueOnce(
          new xledgerAdapter.XledgerInsufficientCreditsError(
            new Date('2026-12-16T09:37:16Z')
          )
        )
      jest
        .spyOn(tenfastAdapter, 'getInvoicesByContactCode')
        .mockResolvedValueOnce([])

      // Act
      const res = await request(app.callback()).get(
        `/invoices/bycontactcode/P123456`
      )

      // Assert
      expect(res.status).toBe(503)
      expect(res.body.error).toBe('xledger-unavailable')
      expect(warnLog).toHaveBeenCalledWith(
        expect.not.objectContaining({ err: expect.anything() }),
        'Xledger unavailable when getting invoices for contact code'
      )
      expect(errorLog).not.toHaveBeenCalledWith(
        expect.anything(),
        'Error getting invoices for contact code'
      )
    })

    it('responds with 500 on other errors', async () => {
      jest
        .spyOn(xledgerAdapter, 'getInvoicesByContactCode')
        .mockRejectedValueOnce(new Error('Something broke'))
      jest
        .spyOn(tenfastAdapter, 'getInvoicesByContactCode')
        .mockResolvedValueOnce([])

      const res = await request(app.callback()).get(
        `/invoices/bycontactcode/P123456`
      )

      expect(res.status).toBe(500)
      expect(res.body.error).toBeUndefined()
    })

    it('responds with invoices', async () => {
      jest
        .spyOn(xledgerAdapter, 'getInvoicesByContactCode')
        .mockResolvedValueOnce([
          parsedXledger(factory.invoice.build({ invoiceId: '123' })),
          parsedXledger(factory.invoice.build({ invoiceId: '456' })),
          parsedXledger(factory.invoice.build({ invoiceId: '789' })),
        ])

      jest
        .spyOn(tenfastAdapter, 'getInvoicesByContactCode')
        .mockResolvedValueOnce([
          parsedTenfast(factory.invoice.build({ invoiceId: '123' })),
          parsedTenfast(factory.invoice.build({ invoiceId: '456' })),
          parsedTenfast(factory.invoice.build({ invoiceId: '789' })),
        ])

      const res = await request(app.callback()).get(
        `/invoices/bycontactcode/P123456`
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toHaveLength(3)
      expect(() =>
        schemas.v1.InvoiceSchema.array().parse(res.body.content)
      ).not.toThrow()
    })

    it('maps and includes invoices rows to corresponding invoices', async () => {
      const [invoice_1, invoice_2] = [
        factory.invoice.build({ invoiceId: 'foo' }),
        factory.invoice.build({ invoiceId: 'bar' }),
      ]

      jest
        .spyOn(xledgerAdapter, 'getInvoicesByContactCode')
        .mockResolvedValueOnce([parsedXledger(invoice_1)])

      jest
        .spyOn(tenfastAdapter, 'getInvoicesByContactCode')
        .mockResolvedValueOnce([parsedTenfast(invoice_2)])

      // Invoices not in Tenfast get their rows from Xpand.
      jest.spyOn(xpandAdapter, 'getInvoiceRows').mockResolvedValueOnce(
        factory.invoiceRow.buildList(1, {
          invoiceNumber: invoice_1.invoiceId,
        })
      )

      const res = await request(app.callback()).get(
        `/invoices/bycontactcode/P123456`
      )

      expect(res.status).toBe(200)

      const invoice_1_response = res.body.content.find(
        (invoice: any) => invoice.invoiceId === invoice_1.invoiceId
      )

      const invoice_2_response = res.body.content.find(
        (invoice: any) => invoice.invoiceId === invoice_2.invoiceId
      )

      expect(invoice_1_response.invoiceRows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ invoiceNumber: invoice_1.invoiceId }),
        ])
      )

      expect(invoice_2_response.invoiceRows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ invoiceNumber: invoice_2.invoiceId }),
        ])
      )

      expect(() =>
        schemas.v1.InvoiceSchema.array().parse(res.body.content)
      ).not.toThrow()
    })

    it('uses fromDate and toDate from Tenfast when the invoice is in Tenfast', async () => {
      const invoiceId = 'foo'
      const tenfastInvoice = factory.invoice.build({
        invoiceId,
        fromDate: new Date('2023-03-01T00:00:00.000Z'),
        toDate: new Date('2023-03-31T00:00:00.000Z'),
      })

      const xledgerInvoice = factory.invoice.build({
        invoiceId,
        fromDate: new Date('2025-02-01T00:00:00.000Z'),
        toDate: new Date('2025-02-28T00:00:00.000Z'),
      })

      jest
        .spyOn(xledgerAdapter, 'getInvoicesByContactCode')
        .mockResolvedValueOnce([parsedXledger(xledgerInvoice)])

      jest
        .spyOn(tenfastAdapter, 'getInvoicesByContactCode')
        .mockResolvedValueOnce([parsedTenfast(tenfastInvoice)])

      const res = await request(app.callback()).get(
        `/invoices/bycontactcode/P123456`
      )

      expect(res.body.content).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            fromDate: tenfastInvoice.fromDate.toISOString(),
            toDate: tenfastInvoice.toDate.toISOString(),
          }),
        ])
      )
    })

    it('uses fromDate and toDate from Xledger when the invoice is in neither Tenfast nor Xpand', async () => {
      const invoiceId = 'foo'
      const xledgerInvoice = factory.invoice.build({
        invoiceId,
        fromDate: new Date('2025-02-01T00:00:00.000Z'),
        toDate: new Date('2025-02-28T00:00:00.000Z'),
      })

      jest
        .spyOn(tenfastAdapter, 'getInvoicesByContactCode')
        .mockResolvedValueOnce([])

      jest
        .spyOn(xledgerAdapter, 'getInvoicesByContactCode')
        .mockResolvedValueOnce([parsedXledger(xledgerInvoice)])

      const res = await request(app.callback()).get(
        `/invoices/bycontactcode/P123456`
      )

      expect(res.body.content).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            fromDate: xledgerInvoice.fromDate.toISOString(),
            toDate: xledgerInvoice.toDate.toISOString(),
          }),
        ])
      )
    })
  })

  describe('GET /invoices/:invoiceNumber', () => {
    it('responds with 404 if invoice not found', async () => {
      jest
        .spyOn(xledgerAdapter, 'getInvoiceByInvoiceNumber')
        .mockResolvedValueOnce(null)

      const res = await request(app.callback()).get(`/invoices/12345`)

      expect(res.status).toBe(404)
    })

    it('responds with invoice', async () => {
      jest
        .spyOn(xledgerAdapter, 'getInvoiceByInvoiceNumber')
        .mockResolvedValueOnce(
          parsedXledger(factory.invoice.build({ invoiceId: 'test-invoice-id' }))
        )
      jest.spyOn(tenfastAdapter, 'getInvoiceByOcr').mockResolvedValueOnce({
        ok: true,
        data: parsedTenfast(
          factory.invoice.build({ invoiceId: 'test-invoice-id' })
        ),
      })
      jest.spyOn(tenfastAdapter, 'getInvoiceArticle').mockResolvedValueOnce({
        ok: true,
        data: factory.TenfastRentArticleFactory.build({ _id: '1234567890' }),
      })

      const res = await request(app.callback()).get(`/invoices/12345`)

      expect(res.status).toBe(200)
      expect(() =>
        schemas.v1.InvoiceSchema.parse(res.body.content)
      ).not.toThrow()
      expect(res.body.content.invoiceRows[0].invoiceRowText).toBe('Hyra bostad')
    })

    it('accepts invoice numbers with a K suffix', async () => {
      const getInvoiceSpy = jest
        .spyOn(xledgerAdapter, 'getInvoiceByInvoiceNumber')
        .mockResolvedValueOnce(parsedXledger(factory.invoice.build()))
      jest.spyOn(tenfastAdapter, 'getInvoiceByOcr').mockResolvedValueOnce({
        ok: true,
        data: parsedTenfast(factory.invoice.build()),
      })
      jest.spyOn(tenfastAdapter, 'getInvoiceArticle').mockResolvedValueOnce({
        ok: true,
        data: factory.TenfastRentArticleFactory.build({ _id: '1234567890' }),
      })

      const res = await request(app.callback()).get(`/invoices/12345K`)

      expect(res.status).toBe(200)
      expect(getInvoiceSpy).toHaveBeenCalledWith('12345K')
    })

    it.each(['abc', '1" ) { x }', '12345Kx', '123456789012345678901'])(
      'responds with 404 for invalid invoice number %p without calling xledger',
      async (invoiceNumber) => {
        const getInvoiceSpy = jest.spyOn(
          xledgerAdapter,
          'getInvoiceByInvoiceNumber'
        )
        getInvoiceSpy.mockClear()

        const res = await request(app.callback()).get(
          `/invoices/${encodeURIComponent(invoiceNumber)}`
        )

        expect(res.status).toBe(404)
        expect(getInvoiceSpy).not.toHaveBeenCalled()
      }
    )
  })

  describe('GET /invoices/:invoiceNumber/payment-events', () => {
    it('responds with 404 if matchId not found', async () => {
      jest
        .spyOn(xledgerAdapter, 'getInvoiceMatchId')
        .mockResolvedValueOnce(null)

      const res = await request(app.callback()).get(
        `/invoices/12345/payment-events`
      )

      expect(res.status).toBe(404)
    })

    it('responds with payment events', async () => {
      const invoicePaymentEvents = factory.invoicePaymentEvent.buildList(2)
      jest
        .spyOn(xledgerAdapter, 'getInvoiceMatchId')
        .mockResolvedValueOnce('match-123')
      jest
        .spyOn(xledgerAdapter, 'getInvoicePaymentEvents')
        .mockResolvedValueOnce(invoicePaymentEvents)

      const res = await request(app.callback()).get(
        `/invoices/12345/payment-events`
      )

      expect(res.status).toBe(200)
      expect(() =>
        schemas.v1.InvoicePaymentEventSchema.array().parse(res.body.content)
      ).not.toThrow()
    })

    it.each(['abc', '1" ) { x }'])(
      'responds with 404 for invalid invoice number %p without calling xledger',
      async (invoiceNumber) => {
        const getMatchIdSpy = jest.spyOn(xledgerAdapter, 'getInvoiceMatchId')
        getMatchIdSpy.mockClear()

        const res = await request(app.callback()).get(
          `/invoices/${encodeURIComponent(invoiceNumber)}/payment-events`
        )

        expect(res.status).toBe(404)
        expect(getMatchIdSpy).not.toHaveBeenCalled()
      }
    )
  })

  describe('GET /invoices/miscellaneous/:rentalId', () => {
    it('is not swallowed by the invoice number guard', async () => {
      jest
        .spyOn(commonXpandAdapter, 'getPropertyCodeAndCostCentreForLease')
        .mockResolvedValueOnce({ costCentre: '123', propertyCode: '456' })

      const res = await request(app.callback()).get(
        `/invoices/miscellaneous/705-022-04-0201`
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual({
        costCentre: '123',
        propertyCode: '456',
      })
    })
  })

  describe('PUT /invoices/:invoiceNumber/deferral', () => {
    const validBody = {
      endDate: '2026-06-30',
      madeByEmail: 'admin@mimer.nu',
      reason: 'Betalningsplan överenskommen.',
    }

    it('returns 400 when endDate is missing', async () => {
      const res = await request(app.callback())
        .put('/invoices/55123456/deferral')
        .send({ madeByEmail: 'admin@mimer.nu', reason: 'test' })

      expect(res.status).toBe(400)
    })

    it('returns 200 and calls deferInvoice with correct args', async () => {
      const spy = jest
        .spyOn(invoiceService, 'deferInvoice')
        .mockResolvedValueOnce({ ok: true })

      const res = await request(app.callback())
        .put('/invoices/55123456/deferral')
        .send(validBody)

      expect(res.status).toBe(200)
      expect(spy).toHaveBeenCalledWith({
        invoiceOcr: '55123456',
        endDate: validBody.endDate,
        madeByEmail: validBody.madeByEmail,
        reason: validBody.reason,
      })
    })

    it('returns 422 with invoice-not-eligible when deferral is rejected', async () => {
      jest
        .spyOn(invoiceService, 'deferInvoice')
        .mockResolvedValueOnce({ ok: false, err: 'invoice-not-eligible' })

      const res = await request(app.callback())
        .put('/invoices/55123456/deferral')
        .send(validBody)

      expect(res.status).toBe(422)
      expect(res.body.code).toBe('invoice-not-eligible')
    })

    it('returns 404 with invoice-not-found when invoice is missing', async () => {
      jest
        .spyOn(invoiceService, 'deferInvoice')
        .mockResolvedValueOnce({ ok: false, err: 'invoice-not-found' })

      const res = await request(app.callback())
        .put('/invoices/55123456/deferral')
        .send(validBody)

      expect(res.status).toBe(404)
      expect(res.body.code).toBe('invoice-not-found')
    })

    it('returns 500 with tenfast-failed when Tenfast update fails', async () => {
      jest
        .spyOn(invoiceService, 'deferInvoice')
        .mockResolvedValueOnce({ ok: false, err: 'tenfast-failed' })

      const res = await request(app.callback())
        .put('/invoices/55123456/deferral')
        .send(validBody)

      expect(res.status).toBe(500)
      expect(res.body.code).toBe('tenfast-failed')
    })

    it('returns 500 with xledger-failed when Xledger update fails', async () => {
      jest
        .spyOn(invoiceService, 'deferInvoice')
        .mockResolvedValueOnce({ ok: false, err: 'xledger-failed' })

      const res = await request(app.callback())
        .put('/invoices/55123456/deferral')
        .send(validBody)

      expect(res.status).toBe(500)
      expect(res.body.code).toBe('xledger-failed')
    })
  })

  describe('GET /invoices/:invoiceNumber/file', () => {
    it('returns 200 with the pdf bytes', async () => {
      const pdfBuffer = Buffer.from('%PDF-1.4 mock')
      jest
        .spyOn(xledgerAdapter, 'getInvoiceFile')
        .mockResolvedValueOnce({ ok: true, data: pdfBuffer })

      const res = await request(app.callback()).get('/invoices/1234567/file')

      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toMatch('application/pdf')
      expect(Buffer.from(res.body).equals(pdfBuffer)).toBe(true)
    })

    it.each(['invoice-not-found', 'file-not-found'] as const)(
      'returns 404 with reason %s',
      async (reason) => {
        jest
          .spyOn(xledgerAdapter, 'getInvoiceFile')
          .mockResolvedValueOnce({ ok: false, err: reason })

        const res = await request(app.callback()).get('/invoices/1234567/file')

        expect(res.status).toBe(404)
        expect(res.body.reason).toBe(reason)
      }
    )

    it('returns 500 when the download fails', async () => {
      jest
        .spyOn(xledgerAdapter, 'getInvoiceFile')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get('/invoices/1234567/file')

      expect(res.status).toBe(500)
    })
  })

  describe('GET /invoices/:invoiceId/pdf', () => {
    const pdfBuffer = Buffer.from('%PDF-1.4 mock')
    const contentDisposition = 'attachment; filename=Hyresavi.pdf'

    it('returns 200 with pdf bytes and headers on success', async () => {
      jest.spyOn(tenfastAdapter, 'getInvoicePdf').mockResolvedValueOnce({
        ok: true,
        data: { data: pdfBuffer, contentDisposition },
      })

      const res = await request(app.callback()).get('/invoices/55123456/pdf')

      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toMatch('application/pdf')
      expect(res.headers['content-disposition']).toBe(contentDisposition)
      expect(Buffer.from(res.body)).toEqual(pdfBuffer)
    })

    it('returns 404 when invoice is not found', async () => {
      jest.spyOn(tenfastAdapter, 'getInvoicePdf').mockResolvedValueOnce({
        ok: false,
        err: 'not-found',
      })

      const res = await request(app.callback()).get('/invoices/NONEXISTENT/pdf')

      expect(res.status).toBe(404)
    })

    it('returns 500 on unknown error', async () => {
      jest.spyOn(tenfastAdapter, 'getInvoicePdf').mockResolvedValueOnce({
        ok: false,
        err: 'unknown',
      })

      const res = await request(app.callback()).get('/invoices/55123456/pdf')

      expect(res.status).toBe(500)
    })
  })

  describe('GET /autogiro-consent/:nationalRegistrationNumber', () => {
    const mockConsent = factory.TenfastAutogiroConsentFactory.build()

    it('responds with consent when found', async () => {
      jest
        .spyOn(tenfastAdapter, 'getAutogiroConsentByNationalRegistrationNumber')
        .mockResolvedValueOnce({ ok: true, data: mockConsent })

      const res = await request(app.callback()).get(
        `/autogiro-consent/198001011234`
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toMatchObject({ _id: mockConsent._id })
    })

    it('responds with 404 when no consent found', async () => {
      jest
        .spyOn(tenfastAdapter, 'getAutogiroConsentByNationalRegistrationNumber')
        .mockResolvedValueOnce({ ok: true, data: null })

      const res = await request(app.callback()).get(
        `/autogiro-consent/198001011234`
      )

      expect(res.status).toBe(404)
      expect(res.body).toMatchObject({ message: 'No autogiro consent found' })
    })

    it('responds with 500 when tenfast returns error', async () => {
      jest
        .spyOn(tenfastAdapter, 'getAutogiroConsentByNationalRegistrationNumber')
        .mockResolvedValueOnce({ ok: false, err: 'API error' })

      const res = await request(app.callback()).get(
        `/autogiro-consent/198001011234`
      )

      expect(res.status).toBe(500)
    })
  })

  describe('POST /miscellaneous-invoices', () => {
    const invoiceBody = { invoice: JSON.stringify({ contactCode: 'P123456' }) }

    it('responds with 200 and the created items on success', async () => {
      jest
        .spyOn(xledgerAdapter, 'submitMiscellaneousInvoice')
        .mockResolvedValueOnce({ ok: true, data: [{ node: { dbId: 1 } }] })

      const res = await request(app.callback())
        .post('/miscellaneous-invoices')
        .send(invoiceBody)

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([{ node: { dbId: 1 } }])
    })

    it('responds with 404 and error type when the customer is missing in Xledger', async () => {
      jest
        .spyOn(xledgerAdapter, 'submitMiscellaneousInvoice')
        .mockResolvedValueOnce({
          ok: false,
          err: SubmitMiscellaneousInvoiceErrorCodes.XledgerCustomerNotFound,
        })

      const res = await request(app.callback())
        .post('/miscellaneous-invoices')
        .send(invoiceBody)

      expect(res.status).toBe(404)
      expect(res.body.type).toBe('xledger-customer-not-found')
    })

    it('responds with 500 on unknown errors', async () => {
      jest
        .spyOn(xledgerAdapter, 'submitMiscellaneousInvoice')
        .mockResolvedValueOnce({
          ok: false,
          err: SubmitMiscellaneousInvoiceErrorCodes.Unknown,
        })

      const res = await request(app.callback())
        .post('/miscellaneous-invoices')
        .send(invoiceBody)

      expect(res.status).toBe(500)
      expect(res.body.type).toBe('unknown')
    })
  })

  describe('GET /miscellaneous-invoices', () => {
    it('responds with 400 if invalid query params', async () => {
      const res = await request(app.callback()).get(
        `/miscellaneous-invoices?pageSize=notanumber`
      )

      expect(res.status).toBe(400)
    })

    it('responds with invoices and pageInfo', async () => {
      const invoices = factory.miscellaneousInvoice.buildList(2)

      jest
        .spyOn(xledgerAdapter, 'getMiscellaneousInvoices')
        .mockResolvedValueOnce({
          ok: true,
          data: { content: invoices, pageInfo: { hasNextPage: false } },
        })

      const res = await request(app.callback()).get(`/miscellaneous-invoices`)

      expect(res.status).toBe(200)
      expect(res.body.content.content).toHaveLength(2)
      expect(res.body.content.pageInfo).toEqual({ hasNextPage: false })
      expect(() =>
        schemas.v1.MiscellaneousInvoiceSchema.array().parse(
          res.body.content.content
        )
      ).not.toThrow()
    })

    it('responds with 500 on unknown errors', async () => {
      jest
        .spyOn(xledgerAdapter, 'getMiscellaneousInvoices')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(`/miscellaneous-invoices`)

      expect(res.status).toBe(500)
      expect(res.body.message).toBe('unknown')
    })
  })
})
