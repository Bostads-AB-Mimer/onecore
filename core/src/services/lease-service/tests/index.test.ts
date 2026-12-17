import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'
import {
  ConsumerReport,
  ReplyToOfferErrorCodes,
  GetActiveOfferByListingIdErrorCodes,
  LeaseStatus,
} from '@onecore/types'

import { routes } from '../index'
import * as tenantLeaseAdapter from '../../../adapters/leasing-adapter'
import * as leasesAdapter from '../../../adapters/leasing-adapter/leases'
import * as propertyManagementAdapter from '../../../adapters/property-management-adapter'
import { contactsAdapter } from '../../../adapters/contacts-adapter'
import * as replyToOffer from '../../../processes/parkingspaces/internal/reply-to-offer'
import * as externalParkingSpaceProcess from '../../../processes/parkingspaces/external'

import * as factory from '../../../../test/factories'
import { ProcessStatus } from '../../../common/types'
import { schemas } from '../schemas'

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(bodyParser())
app.use(router.routes())

beforeEach(jest.resetAllMocks)
describe('lease-service', () => {
  const consumerReportMock: ConsumerReport = {
    pnr: '4512121122',
    template: 'TEST_TEMPLATE',
    status: '2',
    status_text: 'Ej Godkänd',
    errorList: [
      {
        Cause_of_Reject: 'P24',
        Reject_comment: '',
        Reject_text: 'Scoring',
      },
    ],
    name: 'Erik Lundberg',
    address: 'Gatvägen 56',
    zip: '72266',
    city: 'Västerås',
  }

  describe('GET /contacts/by-pnr/:pnr', () => {
    it('responds with a contact', async () => {
      const contact = factory.contact.build()
      const getContactSpy = jest
        .spyOn(tenantLeaseAdapter, 'getContactForPnr')
        .mockResolvedValue(contact)

      const res = await request(app.callback()).get(
        '/contacts/by-pnr/194512121122'
      )

      expect(res.status).toBe(200)
      expect(getContactSpy).toHaveBeenCalled()
      expect(JSON.stringify(res.body.content)).toEqual(JSON.stringify(contact))
    })
  })

  describe('GET /contacts/from-lease-search', () => {
    it('resolves a personnummer in q to a contact code before calling leasing', async () => {
      jest.spyOn(contactsAdapter, 'getByNationalId').mockResolvedValue({
        ok: true,
        data: factory.contactsServiceContact.build({ contactCode: 'P158770' }),
      })
      const filtersSpy = jest
        .spyOn(tenantLeaseAdapter, 'getContactsByFilters')
        .mockResolvedValue({ ok: true, data: [] })

      const res = await request(app.callback()).get(
        '/contacts/from-lease-search?q=198001011234'
      )

      expect(res.status).toBe(200)
      expect(filtersSpy).toHaveBeenCalledWith(
        expect.objectContaining({ q: 'P158770' })
      )
    })

    const leaseContact = (
      contactCode: string,
      overrides: { email?: string | null; phone?: string | null } = {}
    ) => ({
      name: `Tenant ${contactCode}`,
      contactCode,
      email: null,
      phone: null,
      contactType: 'tenant' as const,
      ...overrides,
    })

    it('fills in phone and e-mail from the contacts service', async () => {
      jest.spyOn(tenantLeaseAdapter, 'getContactsByFilters').mockResolvedValue({
        ok: true,
        data: [leaseContact('P000001')],
      })
      const batchSpy = jest
        .spyOn(contactsAdapter, 'getByContactCodeBatch')
        .mockResolvedValue({
          ok: true,
          data: [
            factory.contactsServiceContact.build({
              contactCode: 'P000001',
              communication: {
                phoneNumbers: [
                  {
                    phoneNumber: '0701234567',
                    type: 'mobile',
                    isPrimary: true,
                  },
                ],
                emailAddresses: [
                  {
                    emailAddress: 'anna@example.com',
                    type: 'private',
                    isPrimary: true,
                  },
                ],
              },
            }),
          ],
        })

      const res = await request(app.callback()).get(
        '/contacts/from-lease-search?status=current'
      )

      expect(res.status).toBe(200)
      expect(batchSpy).toHaveBeenCalledWith(['P000001'], {
        includePhone: true,
        includeEmail: true,
      })
      expect(res.body.content).toEqual([
        leaseContact('P000001', {
          email: 'anna@example.com',
          phone: '0701234567',
        }),
      ])
    })

    it('returns phone and e-mail of a protected contact who is a tenant', async () => {
      // Arrange
      jest.spyOn(tenantLeaseAdapter, 'getContactsByFilters').mockResolvedValue({
        ok: true,
        data: [leaseContact('P000003')],
      })
      const batchSpy = jest
        .spyOn(contactsAdapter, 'getByContactCodeBatch')
        .mockResolvedValueOnce({
          ok: true,
          data: [factory.contactsServiceRedactedContact('P000003')],
        })
        .mockResolvedValueOnce({
          ok: true,
          data: [
            factory.contactsServiceContact.build({
              contactCode: 'P000003',
              protectedIdentity: true,
            }),
          ],
        })
      jest
        .spyOn(leasesAdapter, 'getLeasesByContactCode')
        .mockResolvedValue([
          factory.lease.build({ status: LeaseStatus.Current }),
        ])

      // Act
      const res = await request(app.callback()).get(
        '/contacts/from-lease-search'
      )

      // Assert
      expect(res.status).toBe(200)
      expect(batchSpy).toHaveBeenLastCalledWith(
        ['P000003'],
        expect.objectContaining({ verifiedTenants: true })
      )
      expect(res.body.content).toEqual([
        leaseContact('P000003', {
          email: 'test@example.com',
          phone: '0701234567',
        }),
      ])
    })

    // The second response is unredacted, so a reveal that ran when it
    // should not would show up as phone and e-mail in the response.
    it.each([
      ['is not a tenant', () => Promise.resolve([])],
      [
        'cannot be checked against Tenfast',
        () => Promise.reject(new Error('connect ECONNREFUSED')),
      ],
    ])(
      'returns no phone or e-mail for a protected contact who %s',
      async (_, leasesForContact) => {
        // Arrange
        jest
          .spyOn(tenantLeaseAdapter, 'getContactsByFilters')
          .mockResolvedValue({
            ok: true,
            data: [
              leaseContact('P000002', {
                email: 'from-leasing@example.com',
                phone: '0700000000',
              }),
            ],
          })
        const batchSpy = jest
          .spyOn(contactsAdapter, 'getByContactCodeBatch')
          .mockResolvedValueOnce({
            ok: true,
            data: [factory.contactsServiceRedactedContact('P000002')],
          })
          .mockResolvedValueOnce({
            ok: true,
            data: [
              factory.contactsServiceContact.build({
                contactCode: 'P000002',
                protectedIdentity: true,
              }),
            ],
          })
        jest
          .spyOn(leasesAdapter, 'getLeasesByContactCode')
          .mockImplementation(leasesForContact)

        // Act
        const res = await request(app.callback()).get(
          '/contacts/from-lease-search'
        )

        // Assert
        expect(res.status).toBe(200)
        expect(batchSpy).toHaveBeenCalledTimes(1)
        expect(res.body.content).toEqual([leaseContact('P000002')])
      }
    )

    it('drops phone and e-mail from leasing for a contact the contacts service has no record of', async () => {
      jest.spyOn(tenantLeaseAdapter, 'getContactsByFilters').mockResolvedValue({
        ok: true,
        data: [
          leaseContact('P000004', {
            email: 'from-tenfast@example.com',
            phone: '0700000000',
          }),
        ],
      })
      jest
        .spyOn(contactsAdapter, 'getByContactCodeBatch')
        .mockResolvedValue({ ok: true, data: [] })

      const res = await request(app.callback()).get(
        '/contacts/from-lease-search'
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([leaseContact('P000004')])
    })

    it.each([
      ['answers with an error', { ok: false, err: 'unknown' } as const],
      ['throws', new Error('connect ECONNREFUSED')],
    ])(
      'responds with 502 and no contacts when the contacts service %s',
      async (_case, outcome) => {
        jest
          .spyOn(tenantLeaseAdapter, 'getContactsByFilters')
          .mockResolvedValue({
            ok: true,
            data: [
              leaseContact('P000003', {
                email: 'from-leasing@example.com',
                phone: '0700000000',
              }),
            ],
          })
        const batchSpy = jest.spyOn(contactsAdapter, 'getByContactCodeBatch')
        if (outcome instanceof Error) batchSpy.mockRejectedValue(outcome)
        else batchSpy.mockResolvedValue(outcome)

        const res = await request(app.callback()).get(
          '/contacts/from-lease-search'
        )

        expect(res.status).toBe(502)
        expect(res.body.error).toBe('contacts-lookup-failed')
        expect(res.body.content).toBeUndefined()
      }
    )

    it('responds with 503 when the lease service is warming up', async () => {
      jest.spyOn(tenantLeaseAdapter, 'getContactsByFilters').mockResolvedValue({
        ok: false,
        err: 'service-unavailable',
        statusCode: 503,
      })

      const res = await request(app.callback()).get(
        '/contacts/from-lease-search'
      )

      expect(res.status).toBe(503)
      expect(res.body.content).toBeUndefined()
    })

    it('responds with 400 when the lease service rejects the query', async () => {
      jest.spyOn(tenantLeaseAdapter, 'getContactsByFilters').mockResolvedValue({
        ok: false,
        err: 'invalid-request',
        statusCode: 400,
      })

      const res = await request(app.callback()).get(
        '/contacts/from-lease-search?page=abc'
      )

      expect(res.status).toBe(400)
    })

    it('responds with 500 when the lease service fails', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getContactsByFilters')
        .mockResolvedValue({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        '/contacts/from-lease-search'
      )

      expect(res.status).toBe(500)
      expect(res.body.content).toBeUndefined()
    })
  })

  describe('GET /contacts/:contactCode/offers', () => {
    it('responds with offers', async () => {
      const detailedApplicant1 = factory.detailedApplicant.build({
        contactCode: 'P174965',
      })
      const offer1 = factory.offerWithRentalObjectCode.build({
        offeredApplicant: detailedApplicant1,
      })

      const offer2 = factory.offerWithRentalObjectCode.build({
        offeredApplicant: detailedApplicant1,
      })

      const offers = [offer1, offer2]

      const getOffersForContactSpy = jest
        .spyOn(tenantLeaseAdapter, 'getOffersForContact')
        .mockResolvedValueOnce({ ok: true, data: offers })

      const res = await request(app.callback()).get('/contacts/P174965/offers')

      expect(res.status).toBe(200)
      expect(getOffersForContactSpy).toHaveBeenCalled()
      expect(JSON.stringify(res.body.content)).toEqual(JSON.stringify(offers))
    })
  })

  describe('GET /offers/:offerId/applicants/:contactCode', () => {
    it('responds with an offer', async () => {
      const detailedApplicant = factory.detailedApplicant.build({
        contactCode: 'P174965',
      })

      const offer = factory.detailedOffer.build({
        offeredApplicant: detailedApplicant,
      })

      const getOffersForContactSpy = jest
        .spyOn(tenantLeaseAdapter, 'getOfferByContactCodeAndOfferId')
        .mockResolvedValueOnce({ ok: true, data: offer })

      const res = await request(app.callback()).get(
        `/offers/${offer.id}/applicants/${detailedApplicant.contactCode}`
      )

      expect(res.status).toBe(200)
      expect(getOffersForContactSpy).toHaveBeenCalled()
      expect(JSON.stringify(res.body.content)).toEqual(JSON.stringify(offer))
    })
    it('returns 404 if no offer', async () => {
      const getContactByContactCodeSpy = jest
        .spyOn(tenantLeaseAdapter, 'getOfferByContactCodeAndOfferId')
        .mockResolvedValueOnce({ ok: false, err: 'not-found' })

      const res = await request(app.callback()).get(
        `/offers/NON_EXISTING_OFFER/applicants/NON_EXISTING_APPLICANT`
      )

      expect(res.status).toBe(404)
      expect(getContactByContactCodeSpy).toHaveBeenCalled()
    })
  })

  describe('POST /offers/:offerId/accept', () => {
    it('responds with successful processStatus', async () => {
      jest.spyOn(replyToOffer, 'acceptOffer').mockResolvedValue({
        processStatus: ProcessStatus.successful,
        httpStatus: 200,
        data: null,
      })

      const result = await request(app.callback()).post('/offers/123/accept')

      expect(result.status).toBe(202)
      expect(result.body.message).toBe('Offer accepted successfully')
    })
    it('accept offer returns 500 on error', async () => {
      jest.spyOn(replyToOffer, 'acceptOffer').mockResolvedValue({
        processStatus: ProcessStatus.failed,
        httpStatus: 404,
        error: ReplyToOfferErrorCodes.NoOffer,
      })

      const result = await request(app.callback()).post('/offers/123/accept')

      expect(result.status).toBe(404)
      expect(result.body.error).toBe('no-offer')
    })
  })

  describe('POST /offers/:offerId/deny', () => {
    it('responds with successful processStatus', async () => {
      jest.spyOn(replyToOffer, 'denyOffer').mockResolvedValueOnce({
        processStatus: ProcessStatus.successful,
        httpStatus: 202,
        data: { listingId: 123 },
      })

      const result = await request(app.callback()).post('/offers/123/deny')

      expect(result.status).toBe(202)
      expect(result.body.message).toBe('Offer denied successfully')
    })

    it('deny offer returns 500 on error', async () => {
      jest.spyOn(replyToOffer, 'denyOffer').mockResolvedValue({
        processStatus: ProcessStatus.failed,
        httpStatus: 404,
        error: ReplyToOfferErrorCodes.NoOffer,
      })

      const result = await request(app.callback()).post('/offers/123/deny')

      expect(result.status).toBe(404)
      expect(result.body.error).toBe('no-offer')
    })
  })

  describe('GET /consumer-reports/by-pnr/:pnr', () => {
    it('responds with a credit information', async () => {
      const getCreditInformationSpy = jest
        .spyOn(tenantLeaseAdapter, 'getCreditInformation')
        .mockResolvedValue(consumerReportMock)

      const res = await request(app.callback()).get(
        '/consumer-reports/by-pnr/194512121122'
      )

      expect(res.status).toBe(200)
      expect(getCreditInformationSpy).toHaveBeenCalled()
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(consumerReportMock)
      )
    })
  })

  describe('GET /listings/:listingId/applicants/details', () => {
    it('responds with a listing with detailed applicant data', async () => {
      const detailedApplicants = [
        factory.detailedApplicant.build(),
        factory.detailedApplicant.build(),
      ]
      const getListingByIdWithDetailedApplicantsSpy = jest
        .spyOn(tenantLeaseAdapter, 'getDetailedApplicantsByListingId')
        .mockResolvedValue({ ok: true, data: detailedApplicants })

      const res = await request(app.callback()).get(
        '/listings/1337/applicants/details'
      )

      expect(res.status).toBe(200)
      expect(getListingByIdWithDetailedApplicantsSpy).toHaveBeenCalled()
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(detailedApplicants)
      )
    })
  })

  describe('GET /contacts/:contactCode', () => {
    it('returns 200 and a contact', async () => {
      const contact = factory.contact.build()
      const getContactByContactCodeSpy = jest
        .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
        .mockResolvedValueOnce({ ok: true, data: contact })

      const res = await request(app.callback()).get(
        `/contacts/${contact.contactCode}`
      )

      expect(res.status).toBe(200)
      expect(getContactByContactCodeSpy).toHaveBeenCalled()
      expect(JSON.stringify(res.body.content)).toEqual(JSON.stringify(contact))
    })

    it('returns 404 if no contact', async () => {
      const contact = factory.contact.build()
      const getContactByContactCodeSpy = jest
        .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
        .mockResolvedValueOnce({ ok: false, err: 'not-found' })

      const res = await request(app.callback()).get(
        `/contacts/${contact.contactCode}`
      )

      expect(res.status).toBe(404)
      expect(getContactByContactCodeSpy).toHaveBeenCalled()
    })
  })

  describe('GET /contacts/search', () => {
    it('returns 400 if missing query param', async () => {
      const res = await request(app.callback()).get(`/contacts/search`)

      expect(res.status).toBe(400)
    })

    const hit = {
      contactCode: 'P1',
      fullName: 'Test Testsson',
      protectedIdentity: false,
      isTenant: true,
      isParkingSpaceApplicant: false,
    }

    it('returns 200 and the hits with roles and address', async () => {
      const getContactsDataBySearchQuery = jest
        .spyOn(tenantLeaseAdapter, 'getContactsDataBySearchQuery')
        .mockResolvedValueOnce({ ok: true, data: [hit] })
      jest
        .spyOn(contactsAdapter, 'getByContactCodeBatch')
        .mockResolvedValueOnce({
          ok: true,
          data: [factory.contactsServiceContact.build({ contactCode: 'P1' })],
        })

      const res = await request(app.callback()).get(`/contacts/search?q=foo`)

      expect(res.status).toBe(200)
      expect(getContactsDataBySearchQuery).toHaveBeenCalledWith(
        'foo',
        undefined
      )
      expect(res.body.content).toEqual([
        {
          ...hit,
          address: {
            street: 'Testgatan 1',
            postalCode: '72345',
            city: 'Västerås',
          },
        },
      ])
    })

    it('returns 200 and the hits without address when the contacts service fails', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getContactsDataBySearchQuery')
        .mockResolvedValueOnce({ ok: true, data: [hit] })
      jest
        .spyOn(contactsAdapter, 'getByContactCodeBatch')
        .mockResolvedValueOnce({ ok: false, err: 'unknown', statusCode: 503 })

      const res = await request(app.callback()).get(`/contacts/search?q=foo`)

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([{ ...hit, address: null }])
    })

    it('returns 400 with the reason when leasing rejects the query', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getContactsDataBySearchQuery')
        .mockResolvedValueOnce({
          ok: false,
          err: 'invalid-request',
          statusCode: 400,
          detail: 'Invalid contactType parameter',
        })

      const res = await request(app.callback()).get(`/contacts/search?q=foo`)

      expect(res.status).toBe(400)
      expect(res.body).toMatchObject({
        error: 'invalid-request',
        reason: 'Invalid contactType parameter',
      })
    })

    it('returns 500 when the leasing search fails', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getContactsDataBySearchQuery')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(`/contacts/search?q=foo`)

      expect(res.status).toBe(500)
    })
  })

  describe('GET /offers/by-listing-id/:listingId', () => {
    it('responds with 500 if adapter fails', async () => {
      const getOffersByListingIdSpy = jest
        .spyOn(tenantLeaseAdapter, 'getOffersByListingId')
        .mockResolvedValueOnce({
          ok: false,
          err: 'unknown',
        })

      const res = await request(app.callback()).get(`/offers/by-listing-id/1`)

      expect(res.status).toBe(500)
      expect(getOffersByListingIdSpy).toHaveBeenCalled()
      expect(res.body).toMatchObject({ error: expect.any(String) })
    })

    it('returns a list of offers', async () => {
      const getOffersByListingIdSpy = jest
        .spyOn(tenantLeaseAdapter, 'getOffersByListingId')
        .mockResolvedValueOnce({
          ok: true,
          data: [],
        })

      const res = await request(app.callback()).get(`/offers/by-listing-id/1`)

      expect(res.status).toBe(200)
      expect(getOffersByListingIdSpy).toHaveBeenCalled()
      expect(res.body).toMatchObject({ content: expect.any(Array) })
    })
  })

  describe('GET /listings-with-applicants', () => {
    const getListingsWithApplicantsSpy = jest.spyOn(
      tenantLeaseAdapter,
      'getListingsWithApplicants'
    )

    const getParkingSpacesSpy = jest.spyOn(
      tenantLeaseAdapter,
      'getParkingSpaces'
    )

    beforeEach(jest.resetAllMocks)
    it('responds with 500 if adapter fails', async () => {
      getListingsWithApplicantsSpy.mockResolvedValueOnce({
        ok: false,
        err: 'unknown',
      })

      const res = await request(app.callback()).get(`/listings-with-applicants`)

      expect(res.status).toBe(500)
      expect(getListingsWithApplicantsSpy).toHaveBeenCalled()
      expect(res.body).toMatchObject({ error: expect.any(String) })
    })

    it('responds with 200 and listings', async () => {
      getListingsWithApplicantsSpy.mockResolvedValueOnce({
        ok: true,
        data: [],
      })
      getParkingSpacesSpy.mockResolvedValueOnce({ ok: true, data: [] })

      const res = await request(app.callback()).get(`/listings-with-applicants`)

      expect(res.status).toBe(200)
      expect(getListingsWithApplicantsSpy).toHaveBeenCalled()
      expect(res.body).toMatchObject({ content: expect.any(Array) })
    })

    it('passes along query params', async () => {
      getListingsWithApplicantsSpy.mockResolvedValueOnce({
        ok: true,
        data: [],
      })
      getParkingSpacesSpy.mockResolvedValueOnce({ ok: true, data: [] })

      const res = await request(app.callback()).get(
        `/listings-with-applicants?type=published`
      )

      expect(res.status).toBe(200)
      expect(getListingsWithApplicantsSpy).toHaveBeenCalledWith(
        'type=published'
      )
      expect(res.body).toMatchObject({ content: expect.any(Array) })
    })
  })

  describe('GET /offers/by-listing-id/:listingId/active', () => {
    const getActiveOfferByListingIdSpy = jest.spyOn(
      tenantLeaseAdapter,
      'getActiveOfferByListingId'
    )

    beforeEach(jest.resetAllMocks)
    it('responds with 500 if adapter fails', async () => {
      getActiveOfferByListingIdSpy.mockResolvedValueOnce({
        ok: false,
        err: GetActiveOfferByListingIdErrorCodes.Unknown,
      })

      const res = await request(app.callback()).get(
        `/offers/by-listing-id/${1}/active`
      )

      expect(res.status).toBe(500)
      expect(getActiveOfferByListingIdSpy).toHaveBeenCalled()
      expect(res.body).toMatchObject({ error: expect.any(String) })
    })

    it('responds with 404 if not found', async () => {
      getActiveOfferByListingIdSpy.mockResolvedValueOnce({
        ok: false,
        err: GetActiveOfferByListingIdErrorCodes.NotFound,
      })

      const res = await request(app.callback()).get(
        `/offers/by-listing-id/${1}/active`
      )

      expect(res.status).toBe(404)
      expect(getActiveOfferByListingIdSpy).toHaveBeenCalled()
    })

    it('responds with 200 and listings', async () => {
      getActiveOfferByListingIdSpy.mockResolvedValueOnce({
        ok: true,
        data: factory.offer.build(),
      })

      const res = await request(app.callback()).get(
        `/offers/by-listing-id/${1}/active`
      )

      expect(res.status).toBe(200)
      expect(getActiveOfferByListingIdSpy).toHaveBeenCalled()
      expect(res.body).toMatchObject({
        content: expect.objectContaining({ id: expect.any(Number) }),
      })
    })
  })

  describe('GET /contacts/:contactCode/application-profile', () => {
    it('responds with 404 if not found', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getApplicationProfileByContactCode')
        .mockResolvedValueOnce({ ok: false, err: 'not-found' })

      const res = await request(app.callback()).get(
        '/contacts/1234/application-profile'
      )

      expect(res.status).toBe(404)
      expect(res.body).toEqual({
        error: 'not-found',
      })
    })

    it('responds with 200 and application profile', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getApplicationProfileByContactCode')
        .mockResolvedValueOnce({
          ok: true,
          data: factory.applicationProfile.build(),
        })

      const res = await request(app.callback()).get(
        '/contacts/1234/application-profile'
      )

      expect(res.status).toBe(200)
      expect(() =>
        schemas.client.applicationProfile.GetApplicationProfileResponseData.parse(
          res.body.content
        )
      ).not.toThrow()
    })
  })

  describe('POST /contacts/:contactCode/application-profile/admin', () => {
    beforeEach(jest.resetAllMocks)
    it('responds with 400 if bad params', async () => {
      const res = await request(app.callback()).post(
        '/contacts/1234/application-profile/admin'
      )

      expect(res.status).toBe(400)
    })

    it('responds with 200 and application profile', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getApplicationProfileByContactCode')
        .mockResolvedValueOnce({
          ok: true,
          data: factory.applicationProfile.build(),
        })

      jest
        .spyOn(
          tenantLeaseAdapter,
          'createOrUpdateApplicationProfileByContactCode'
        )
        .mockResolvedValueOnce({
          ok: true,
          data: factory.applicationProfile.build(),
        })

      const res = await request(app.callback())
        .post('/contacts/1234/application-profile/admin')
        .send(factory.applicationProfile.build())

      expect(res.status).toBe(200)
      expect(() =>
        schemas.admin.applicationProfile.UpdateApplicationProfileResponseData.parse(
          res.body.content
        )
      ).not.toThrow()
    })

    it('when profile information is updated, application profile lastUpdatedAt and expiresAt are updated', async () => {
      const existingProfile = factory.applicationProfile.build({
        numAdults: 2,
        lastUpdatedAt: new Date('2021-01-01'),
        expiresAt: new Date('2021-01-01'),
      })

      const updatedProfile = factory.applicationProfile.build({
        ...existingProfile,
        numAdults: 3,
      })

      jest
        .spyOn(tenantLeaseAdapter, 'getApplicationProfileByContactCode')
        .mockResolvedValueOnce({
          ok: true,
          data: factory.applicationProfile.build(),
        })

      const adapterSpy = jest
        .spyOn(
          tenantLeaseAdapter,
          'createOrUpdateApplicationProfileByContactCode'
        )
        .mockResolvedValueOnce({
          ok: true,
          data: existingProfile,
        })

      const res = await request(app.callback())
        .post(
          `/contacts/${existingProfile.contactCode}/application-profile/admin`
        )
        .send(updatedProfile)

      expect(res.status).toBe(200)
      expect(() =>
        schemas.admin.applicationProfile.UpdateApplicationProfileResponseData.parse(
          res.body.content
        )
      ).not.toThrow()

      const [[, updateParams]] = adapterSpy.mock.calls
      expect(updateParams.lastUpdatedAt?.getTime()).toBeGreaterThan(
        existingProfile.lastUpdatedAt?.getTime() as number
      )

      expect(updateParams.expiresAt?.getTime()).toBeGreaterThan(
        existingProfile.expiresAt?.getTime() as number
      )
    })

    it('when reviewed, application profile housing reference reviewedAt and expiresAt are updated', async () => {
      const existingProfile = factory.applicationProfile.build({
        numAdults: 2,
        lastUpdatedAt: new Date('2021-01-01'),
        expiresAt: new Date('2021-01-01'),
        housingReference: {
          reviewedAt: new Date('2021-01-01'),
          expiresAt: new Date('2021-01-01'),
          reviewStatus: 'PENDING',
        },
      })

      const updatedProfile = factory.applicationProfile.build({
        ...existingProfile,
        housingReference: {
          ...existingProfile.housingReference,
          reviewStatus: 'REJECTED',
          expiresAt: new Date('2022-01-01'),
        },
      })

      jest
        .spyOn(tenantLeaseAdapter, 'getApplicationProfileByContactCode')
        .mockResolvedValueOnce({
          ok: true,
          data: existingProfile,
        })

      const adapterSpy = jest
        .spyOn(
          tenantLeaseAdapter,
          'createOrUpdateApplicationProfileByContactCode'
        )
        .mockResolvedValueOnce({
          ok: true,
          data: factory.applicationProfile.build(),
        })

      const res = await request(app.callback())
        .post(
          `/contacts/${existingProfile.contactCode}/application-profile/admin`
        )
        .send(updatedProfile)

      expect(res.status).toBe(200)
      expect(() =>
        schemas.admin.applicationProfile.UpdateApplicationProfileResponseData.parse(
          res.body.content
        )
      ).not.toThrow()

      const [[, updateParams]] = adapterSpy.mock.calls
      expect(
        updateParams.housingReference.reviewedAt?.getTime()
      ).toBeGreaterThan(
        existingProfile.housingReference.reviewedAt?.getTime() as number
      )

      expect(
        updateParams.housingReference.expiresAt?.getTime()
      ).toBeGreaterThan(
        existingProfile.housingReference.expiresAt?.getTime() as number
      )
    })

    it('allows update with null housingType on existing profile', async () => {
      const existingProfile = factory.applicationProfile.build({
        housingType: null,
        numAdults: 2,
        lastUpdatedAt: new Date('2021-01-01'),
        expiresAt: new Date('2021-01-01'),
        housingReference: {
          reviewedAt: new Date('2021-01-01'),
          expiresAt: new Date('2021-01-01'),
          reviewStatus: 'PENDING',
        },
      })

      const updatedProfile = factory.applicationProfile.build({
        ...existingProfile,
        housingType: 'RENTAL',
        housingReference: {
          ...existingProfile.housingReference,
          reviewStatus: 'REJECTED',
          expiresAt: new Date('2022-01-01'),
        },
      })

      jest
        .spyOn(tenantLeaseAdapter, 'getApplicationProfileByContactCode')
        .mockResolvedValueOnce({
          ok: true,
          data: existingProfile,
        })

      const adapterSpy = jest
        .spyOn(
          tenantLeaseAdapter,
          'createOrUpdateApplicationProfileByContactCode'
        )
        .mockResolvedValueOnce({
          ok: true,
          data: factory.applicationProfile.build(),
        })

      const res = await request(app.callback())
        .post(
          `/contacts/${existingProfile.contactCode}/application-profile/admin`
        )
        .send(updatedProfile)

      expect(res.status).toBe(200)
      expect(() =>
        schemas.admin.applicationProfile.UpdateApplicationProfileResponseData.parse(
          res.body.content
        )
      ).not.toThrow()

      expect(adapterSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ housingType: updatedProfile.housingType })
      )
    })
  })

  describe('POST /contacts/:contactCode/application-profile/client', () => {
    beforeEach(jest.resetAllMocks)
    it('responds with 400 if bad params', async () => {
      const res = await request(app.callback()).post(
        '/contacts/1234/application-profile/client'
      )

      expect(res.status).toBe(400)
    })

    it('responds with 200 and application profile', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getApplicationProfileByContactCode')
        .mockResolvedValueOnce({
          ok: true,
          data: factory.applicationProfile.build(),
        })

      jest
        .spyOn(
          tenantLeaseAdapter,
          'createOrUpdateApplicationProfileByContactCode'
        )
        .mockResolvedValueOnce({
          ok: true,
          data: factory.applicationProfile.build(),
        })

      const res = await request(app.callback())
        .post('/contacts/1234/application-profile/client')
        .send({
          numAdults: 0,
          numChildren: 0,
          housingType: 'RENTAL',
          housingTypeDescription: 'bar',
          landlord: null,
          housingReference: {
            email: null,
            phone: null,
            comment: null,
          },
        })

      expect(res.status).toBe(200)
      expect(() =>
        schemas.client.applicationProfile.UpdateApplicationProfileResponseData.parse(
          res.body.content
        )
      ).not.toThrow()
    })

    it('when profile updates, updates lastUpdatedAt and expiresAt', async () => {
      const existingProfile = factory.applicationProfile.build({
        numAdults: 2,
        lastUpdatedAt: new Date('2021-01-01'),
        expiresAt: new Date('2021-01-01'),
      })

      jest
        .spyOn(tenantLeaseAdapter, 'getApplicationProfileByContactCode')
        .mockResolvedValueOnce({
          ok: true,
          data: existingProfile,
        })

      const adapterSpy = jest
        .spyOn(
          tenantLeaseAdapter,
          'createOrUpdateApplicationProfileByContactCode'
        )
        .mockResolvedValueOnce({
          ok: true,
          data: factory.applicationProfile.build(),
        })

      const res = await request(app.callback())
        .post('/contacts/1234/application-profile/client')
        .send({
          numAdults: 0,
          numChildren: 0,
          housingType: 'RENTAL',
          housingTypeDescription: 'bar',
          landlord: null,
          housingReference: {
            email: null,
            phone: null,
            comment: null,
          },
        })

      expect(res.status).toBe(200)
      expect(() =>
        schemas.client.applicationProfile.UpdateApplicationProfileResponseData.parse(
          res.body.content
        )
      ).not.toThrow()

      const [[, updateParams]] = adapterSpy.mock.calls
      expect(updateParams.lastUpdatedAt?.getTime()).toBeGreaterThan(
        existingProfile.lastUpdatedAt?.getTime() as number
      )

      expect(updateParams.expiresAt?.getTime()).toBeGreaterThan(
        existingProfile.expiresAt?.getTime() as number
      )
    })
  })
})

describe('GET /contacts/:contactCode/:rentalObjectCode/verify-application', () => {
  it('responds with 404 if application profile was not found', async () => {
    jest
      .spyOn(tenantLeaseAdapter, 'getApplicationProfileByContactCode')
      .mockResolvedValueOnce({ ok: false, err: 'not-found' })

    const res = await request(app.callback()).get(
      '/contacts/contact-code/rental-object-code/verify-application'
    )

    expect(res.status).toBe(404)
    expect(res.body).toEqual({
      reason: 'Application profile not found',
    })
  })

  it('responds with 404 if apartment rental property info was not found', async () => {
    jest
      .spyOn(tenantLeaseAdapter, 'getApplicationProfileByContactCode')
      .mockResolvedValueOnce({
        ok: true,
        data: factory.applicationProfile.build(),
      })

    jest
      .spyOn(propertyManagementAdapter, 'getApartmentRentalPropertyInfo')
      .mockResolvedValueOnce({ ok: false, err: 'not-found' })

    const res = await request(app.callback()).get(
      '/contacts/contact-code/rental-object-code/verify-application'
    )

    expect(res.status).toBe(404)
    expect(res.body).toEqual({
      reason: 'Rental property info not found',
    })
  })

  it('responds with 403 if application not allowed', async () => {
    jest
      .spyOn(tenantLeaseAdapter, 'getApplicationProfileByContactCode')
      .mockResolvedValueOnce({
        ok: true,
        data: factory.applicationProfile.build({
          numAdults: 3,
          numChildren: 3,
        }),
      })

    jest
      .spyOn(propertyManagementAdapter, 'getApartmentRentalPropertyInfo')
      .mockResolvedValueOnce({
        ok: true,
        data: factory.apartmentInfo.build({ roomTypeCode: '1RK' }),
      })

    const res = await request(app.callback()).get(
      '/contacts/contact-code/rental-object-code/verify-application'
    )

    expect(res.status).toBe(403)
    expect(res.body).toEqual({
      reason: 'Too many residents for this rental property',
    })
  })

  it('responds with 200 if application allowed', async () => {
    jest
      .spyOn(tenantLeaseAdapter, 'getApplicationProfileByContactCode')
      .mockResolvedValueOnce({
        ok: true,
        data: factory.applicationProfile.build(),
      })

    jest
      .spyOn(propertyManagementAdapter, 'getApartmentRentalPropertyInfo')
      .mockResolvedValueOnce({
        ok: true,
        data: factory.apartmentInfo.build({ roomTypeCode: '2RK' }),
      })

    const res = await request(app.callback()).get(
      '/contacts/contact-code/rental-object-code/verify-application'
    )

    expect(res.status).toBe(200)
  })
})

describe('POST /parking-spaces/:parkingSpaceId/leases', () => {
  it('responds with 200 and the content on success', async () => {
    jest
      .spyOn(externalParkingSpaceProcess, 'createLeaseForExternalParkingSpace')
      .mockResolvedValueOnce({
        processStatus: ProcessStatus.successful,
        httpStatus: 200,
        data: { LeaseId: '123-456-789/01' },
        response: { leaseId: '123-456-789/01', message: 'Lease created.' },
      })

    const res = await request(app.callback())
      .post('/parking-spaces/123-456-789/leases')
      .send({ contactCode: 'P12345', startDate: '2026-09-01' })

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual({
      leaseId: '123-456-789/01',
      message: 'Lease created.',
    })
    expect(res.body.error).toBeUndefined()
  })

  it('surfaces the specific error code on failure, not just the generic response body', async () => {
    jest
      .spyOn(externalParkingSpaceProcess, 'createLeaseForExternalParkingSpace')
      .mockResolvedValueOnce({
        processStatus: ProcessStatus.failed,
        httpStatus: 500,
        error: 'fetch-invoices-failed',
        response: { message: 'Could not fetch invoices for applicant.' },
      })

    const res = await request(app.callback())
      .post('/parking-spaces/123-456-789/leases')
      .send({ contactCode: 'P12345', startDate: '2026-09-01' })

    expect(res.status).toBe(500)
    expect(res.body.error).toBe('fetch-invoices-failed')
    expect(res.body.content).toEqual({
      message: 'Could not fetch invoices for applicant.',
    })
  })
})
