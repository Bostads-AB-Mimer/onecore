import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'

import * as listingAdapter from '../../adapters/listing-adapter'
import * as rentalObjectAdapter from '../../adapters/xpand/rental-object-adapter'
import * as tenantLeaseAdapter from '../../adapters/xpand/tenant-lease-adapter'
import * as factory from './../factories'
import * as getTenantService from '../../get-tenant'

import { routes } from '../../routes/listings'
import { ApplicantStatus, ListingStatus, WaitingListType } from '@onecore/types'

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(bodyParser())
app.use(router.routes())

beforeEach(jest.resetAllMocks)
describe('GET /listing/:listingId/applicants/details', () => {
  it('responds with 404 if no listing found', async () => {
    const getListingSpy = jest
      .spyOn(listingAdapter, 'getListingById')
      .mockResolvedValueOnce(undefined)

    const res = await request(app.callback()).get(
      '/listing/1337/applicants/details'
    )
    expect(getListingSpy).toHaveBeenCalled()
    expect(res.status).toBe(404)
  })

  it('responds with 200 on success', async () => {
    const listingId = 1337
    const applicant1 = factory.applicant.build({
      listingId: listingId,
      nationalRegistrationNumber: '194808075577',
    })

    const applicant2 = factory.applicant.build({
      listingId: listingId,
      nationalRegistrationNumber: '198001011234',
    })

    const rentalObject = factory.rentalObject
      .params({
        availabilityInfo: factory.rentalObjectAvailabilityInfo.build({
          vacantFrom: new Date(),
        }),
      })
      .build()

    const listing = factory.listing.build({
      id: listingId,
      publishedFrom: new Date(),
      publishedTo: new Date(),
      rentalObject: rentalObject,
      applicants: [applicant1, applicant2],
    })

    const getListingSpy = jest
      .spyOn(listingAdapter, 'getListingById')
      .mockResolvedValueOnce(listing)

    const getTenantSpy = jest
      .spyOn(getTenantService, 'getTenant')
      .mockResolvedValue({ ok: true, data: factory.tenant.build() })

    const getRentalObjectSpy = jest
      .spyOn(rentalObjectAdapter, 'getParkingSpace')
      .mockResolvedValue({
        ok: true,
        data: factory.rentalObject.build(),
      })

    const res = await request(app.callback()).get(
      '/listing/1337/applicants/details'
    )
    expect(getListingSpy).toHaveBeenCalled()
    expect(getTenantSpy).toHaveBeenCalled()
    expect(getRentalObjectSpy).toHaveBeenCalled()
    expect(res.status).toBe(200)
    expect(res.body).toBeDefined()
  })

  it('includes applicants that are no longer tenants, built from contact data', async () => {
    const listingId = 1337
    const tenantApplicant = factory.applicant.build({ listingId })
    const formerTenantApplicant = factory.applicant.build({
      listingId,
      contactCode: 'P126159',
      name: 'Gammalt Namn',
      nationalRegistrationNumber: '190001010000',
    })

    const listing = factory.listing.build({
      id: listingId,
      applicants: [tenantApplicant, formerTenantApplicant],
    })

    jest.spyOn(listingAdapter, 'getListingById').mockResolvedValueOnce(listing)

    jest
      .spyOn(getTenantService, 'getTenant')
      .mockResolvedValueOnce({ ok: true, data: factory.tenant.build() })
      .mockResolvedValueOnce({ ok: false, err: 'no-valid-housing-contract' })

    const getContactSpy = jest
      .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
      .mockResolvedValueOnce({
        ok: true,
        data: factory.contact.build({
          contactCode: 'P126159',
          fullName: 'Tolvansson, Tolvan',
          nationalRegistrationNumber: '191212121212',
          address: {
            street: 'Gatan 1',
            number: '',
            postalCode: '72211',
            city: 'Västerås',
          },
          parkingSpaceWaitingList: {
            queuePoints: 42,
            queueTime: new Date(),
            type: WaitingListType.ParkingSpace,
          },
        }),
      })

    jest.spyOn(rentalObjectAdapter, 'getParkingSpace').mockResolvedValue({
      ok: true,
      data: factory.rentalObject.build(),
    })

    const res = await request(app.callback()).get(
      `/listing/${listingId}/applicants/details`
    )

    expect(res.status).toBe(200)
    expect(getContactSpy).toHaveBeenCalledWith('P126159', false)
    expect(res.body.content).toHaveLength(2)

    const formerTenant = res.body.content.find(
      (a: { contactCode: string }) => a.contactCode === 'P126159'
    )
    expect(formerTenant).toMatchObject({
      name: 'Tolvansson, Tolvan',
      nationalRegistrationNumber: '191212121212',
      queuePoints: 42,
      address: expect.objectContaining({ street: 'Gatan 1' }),
      parkingSpaceContracts: [],
      priority: null,
    })
    expect(formerTenant.currentHousingContract).toBeUndefined()
    expect(formerTenant.upcomingHousingContract).toBeUndefined()
  })

  it('responds with 500 when getTenant fails for a reason other than not being a tenant', async () => {
    const listing = factory.listing.build({
      id: 1337,
      applicants: [factory.applicant.build({ listingId: 1337 })],
    })

    jest.spyOn(listingAdapter, 'getListingById').mockResolvedValueOnce(listing)
    jest
      .spyOn(getTenantService, 'getTenant')
      .mockResolvedValueOnce({ ok: false, err: 'get-contact' })
    const getContactSpy = jest
      .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
      .mockResolvedValue({ ok: true, data: factory.contact.build() })

    const res = await request(app.callback()).get(
      '/listing/1337/applicants/details'
    )

    expect(res.status).toBe(500)
    expect(getContactSpy).not.toHaveBeenCalled()
  })
})

describe('GET /listings', () => {
  it('responds with 200 and listings', async () => {
    jest.spyOn(listingAdapter, 'getListings').mockResolvedValueOnce({
      ok: true,
      data: factory.listing.buildList(3),
    })

    const res = await request(app.callback()).get('/listings')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      content: expect.arrayContaining([
        expect.objectContaining({ id: expect.any(Number) }),
      ]),
    })
  })

  it('responds with 200 and listings with filter for published', async () => {
    jest.spyOn(listingAdapter, 'getListings').mockResolvedValueOnce({
      ok: true,
      data: factory.listing.buildList(2),
    })

    const res = await request(app.callback()).get('/listings?published=true')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      content: expect.arrayContaining([
        expect.objectContaining({ id: expect.any(Number) }),
      ]),
    })
  })

  it('responds with 200 and listings with filter for rentalRule', async () => {
    jest.spyOn(listingAdapter, 'getListings').mockResolvedValueOnce({
      ok: true,
      data: factory.listing.buildList(1),
    })

    const res = await request(app.callback()).get('/listings?rentalRule=Scored')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      content: expect.arrayContaining([
        expect.objectContaining({ id: expect.any(Number) }),
      ]),
    })
  })

  it('responds with 200 and listings with filter for a published rentalObjectCode', async () => {
    const getListingsSpy = jest
      .spyOn(listingAdapter, 'getListings')
      .mockResolvedValueOnce({
        ok: true,
        data: factory.listing.buildList(1),
      })

    const res = await request(app.callback()).get(
      '/listings?rentalObjectCode=1&published=true'
    )

    expect(getListingsSpy).toHaveBeenCalledWith({
      rentalObjectCode: '1',
      published: true,
      rentalRule: undefined,
      listingCategory: undefined,
    })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      content: expect.arrayContaining([
        expect.objectContaining({ id: expect.any(Number) }),
      ]),
    })
  })

  it('responds with 500 on unknown error', async () => {
    jest.spyOn(listingAdapter, 'getListings').mockResolvedValueOnce({
      ok: false,
      err: 'unknown',
    })

    const res = await request(app.callback()).get('/listings')
    expect(res.status).toBe(500)
  })

  it('responds with 200 and empty array if no listings found', async () => {
    jest.spyOn(listingAdapter, 'getListings').mockResolvedValueOnce({
      ok: true,
      data: [],
    })

    const res = await request(app.callback()).get('/listings')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ content: [] })
  })

  it('responds with 200 and listings with filter for rentalRule and published', async () => {
    jest.spyOn(listingAdapter, 'getListings').mockResolvedValueOnce({
      ok: true,
      data: factory.listing.buildList(2),
    })

    const res = await request(app.callback()).get(
      '/listings?published=true&rentalRule=NonScored'
    )
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      content: expect.arrayContaining([
        expect.objectContaining({ id: expect.any(Number) }),
      ]),
    })
  })
})

describe('GET /listings-with-applicants', () => {
  const getListingsWithApplicantsSpy = jest.spyOn(
    listingAdapter,
    'getListingsWithApplicants'
  )

  it('responds with 200 and listings', async () => {
    getListingsWithApplicantsSpy.mockResolvedValueOnce({
      ok: true,
      data: factory.listing.buildList(1),
    })

    const res = await request(app.callback()).get('/listings-with-applicants')
    expect(getListingsWithApplicantsSpy).toHaveBeenCalled()
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      content: [expect.objectContaining({ id: expect.any(Number) })],
    })
  })

  it('gets applicants with filter if valid query param', async () => {
    getListingsWithApplicantsSpy.mockResolvedValueOnce({
      ok: true,
      data: factory.listing.buildList(1),
    })

    const res = await request(app.callback()).get(
      '/listings-with-applicants?type=published'
    )
    expect(getListingsWithApplicantsSpy).toHaveBeenCalledWith(
      expect.anything(),
      {
        by: { type: 'published' },
      }
    )
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      content: [expect.objectContaining({ id: expect.any(Number) })],
    })
  })

  it('gets applicants without filter if invalid query param', async () => {
    getListingsWithApplicantsSpy.mockResolvedValueOnce({
      ok: true,
      data: factory.listing.buildList(1),
    })

    const res = await request(app.callback()).get(
      '/listings-with-applicants?type=invalid-value'
    )

    expect(getListingsWithApplicantsSpy).toHaveBeenCalledWith(
      expect.anything(),
      undefined
    )
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      content: [expect.objectContaining({ id: expect.any(Number) })],
    })
  })
})

describe('POST /listings', () => {
  it('responds with 409 if active listing already exists', async () => {
    jest
      .spyOn(listingAdapter, 'createListing')
      .mockResolvedValueOnce({ ok: false, err: 'conflict-active-listing' })

    const res = await request(app.callback()).post('/listings')

    expect(res.status).toBe(409)
  })

  it('responds with 200 on success', async () => {
    jest
      .spyOn(listingAdapter, 'createListing')
      .mockResolvedValueOnce({ ok: true, data: factory.listing.build() })

    const res = await request(app.callback()).post('/listings')
    expect(res.status).toBe(201)
    expect(res.body).toEqual({
      content: expect.objectContaining({ id: expect.any(Number) }),
    })
  })
})

describe('PUT /listings/:listingId/status', () => {
  it('responds with 400 if invalid request params', async () => {
    const invalid_prop = await request(app.callback())
      .put('/listings/1/status')
      .send({ foo: 'bar' })

    expect(invalid_prop.status).toBe(400)

    const invalid_value = await request(app.callback())
      .put('/listings/1/status')
      .send({ status: -1 })

    expect(invalid_value.status).toBe(400)
  })

  it('responds with 404 if listing was not found', async () => {
    const updateListingStatuses = jest
      .spyOn(listingAdapter, 'updateListingStatuses')
      .mockResolvedValueOnce({ ok: false, err: 'no-update' })

    const res = await request(app.callback())
      .put('/listings/1/status')
      .send({ status: ListingStatus.Expired })

    expect(res.status).toBe(404)
    expect(updateListingStatuses).toHaveBeenCalledTimes(1)
  })

  it('responds with 200 on success', async () => {
    const updateListingStatuses = jest
      .spyOn(listingAdapter, 'updateListingStatuses')
      .mockResolvedValueOnce({ ok: true, data: null })

    const res = await request(app.callback())
      .put('/listings/1/status')
      .send({ status: ListingStatus.Expired })

    expect(res.status).toBe(200)
    expect(updateListingStatuses).toHaveBeenCalledTimes(1)
  })
})

describe('POST /listings/batch', () => {
  it('responds with 201 when creating multiple listings successfully', async () => {
    const mockListings = [
      factory.listingWithoutRentalObject.build({
        id: 1,
        rentalObjectCode: 'P001',
      }),
      factory.listingWithoutRentalObject.build({
        id: 2,
        rentalObjectCode: 'P002',
      }),
    ]

    const createMultipleListingsSpy = jest
      .spyOn(listingAdapter, 'createMultipleListings')
      .mockResolvedValueOnce({
        ok: true,
        data: mockListings,
      })

    const testData = {
      listings: [
        {
          rentalObjectCode: 'P001',
          publishedFrom: '2024-01-01T00:00:00Z',
          publishedTo: '2024-12-31T23:59:59Z',
          status: ListingStatus.Active,
          rentalRule: 'SCORED',
          listingCategory: 'PARKING_SPACE',
        },
        {
          rentalObjectCode: 'P002',
          publishedFrom: '2024-01-01T00:00:00Z',
          publishedTo: '2024-12-31T23:59:59Z',
          status: ListingStatus.Active,
          rentalRule: 'NON_SCORED',
          listingCategory: 'PARKING_SPACE',
        },
      ],
    }

    const res = await request(app.callback())
      .post('/listings/batch')
      .send(testData)

    expect(createMultipleListingsSpy).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          rentalObjectCode: 'P001',
          status: ListingStatus.Active,
          rentalRule: 'SCORED',
          listingCategory: 'PARKING_SPACE',
        }),
        expect.objectContaining({
          rentalObjectCode: 'P002',
          status: ListingStatus.Active,
          rentalRule: 'NON_SCORED',
          listingCategory: 'PARKING_SPACE',
        }),
      ])
    )

    expect(res.status).toBe(201)
    expect(res.body).toEqual({
      content: expect.arrayContaining([
        expect.objectContaining({
          id: expect.any(Number),
          rentalObjectCode: expect.any(String),
          publishedFrom: expect.any(String),
          publishedTo: expect.any(String),
          status: expect.any(Number),
          rentalRule: expect.any(String),
          listingCategory: expect.any(String),
          applicants: expect.any(Array),
        }),
      ]),
      message: 'Successfully created 2 listings',
    })
  })

  it('responds with 207 when partial failure occurs', async () => {
    const createMultipleListingsSpy = jest
      .spyOn(listingAdapter, 'createMultipleListings')
      .mockResolvedValueOnce({
        ok: false,
        err: 'partial-failure',
      })

    const testData = {
      listings: [
        {
          rentalObjectCode: 'P003',
          publishedFrom: '2024-01-01T00:00:00Z',
          publishedTo: '2024-12-31T23:59:59Z',
          status: ListingStatus.Active,
          rentalRule: 'SCORED',
          listingCategory: 'PARKING_SPACE',
        },
        {
          rentalObjectCode: 'P003', // Duplicate - should cause conflict
          publishedFrom: '2024-01-01T00:00:00Z',
          publishedTo: '2024-12-31T23:59:59Z',
          status: ListingStatus.Active,
          rentalRule: 'SCORED',
          listingCategory: 'PARKING_SPACE',
        },
      ],
    }

    const res = await request(app.callback())
      .post('/listings/batch')
      .send(testData)

    expect(createMultipleListingsSpy).toHaveBeenCalled()
    expect(res.status).toBe(207)
    expect(res.body).toEqual({
      error: 'Some listings could not be created',
      message:
        'Partial success - some listings were created successfully while others failed',
    })
  })

  it('responds with 400 when request body is invalid', async () => {
    const testData = {
      listings: [
        {
          rentalObjectCode: 'P004',
          // Missing required fields
        },
      ],
    }

    const res = await request(app.callback())
      .post('/listings/batch')
      .send(testData)

    expect(res.status).toBe(400)
    expect(res.body).toEqual({
      error: 'Invalid request body',
      details: expect.any(Array),
    })
  })

  it('responds with 201 when creating empty listings array', async () => {
    const createMultipleListingsSpy = jest
      .spyOn(listingAdapter, 'createMultipleListings')
      .mockResolvedValueOnce({
        ok: true,
        data: [],
      })

    const testData = {
      listings: [],
    }

    const res = await request(app.callback())
      .post('/listings/batch')
      .send(testData)

    expect(createMultipleListingsSpy).toHaveBeenCalledWith([])
    expect(res.status).toBe(201)
    expect(res.body).toEqual({
      content: [],
      message: 'Successfully created 0 listings',
    })
  })

  it('responds with 500 when adapter returns unknown error', async () => {
    const createMultipleListingsSpy = jest
      .spyOn(listingAdapter, 'createMultipleListings')
      .mockResolvedValueOnce({
        ok: false,
        err: 'unknown',
      })

    const testData = {
      listings: [
        {
          rentalObjectCode: 'P005',
          publishedFrom: '2024-01-01T00:00:00Z',
          publishedTo: '2024-12-31T23:59:59Z',
          status: ListingStatus.Active,
          rentalRule: 'SCORED',
          listingCategory: 'PARKING_SPACE',
        },
      ],
    }

    const res = await request(app.callback())
      .post('/listings/batch')
      .send(testData)

    expect(createMultipleListingsSpy).toHaveBeenCalled()
    expect(res.status).toBe(500)
    expect(res.body).toEqual({
      error: 'Failed to create listings',
    })
  })
})

describe('POST /listings/summaries', () => {
  it('rejects a body without codes', async () => {
    const spy = jest.spyOn(
      listingAdapter,
      'getListingSummariesByRentalObjectCodes'
    )

    const res = await request(app.callback())
      .post('/listings/summaries')
      .send({ rentalObjects: [], listingCategory: 'APARTMENT' })

    expect(res.status).toBe(400)
    expect(spy).not.toHaveBeenCalled()
  })

  it('returns the summaries from the adapter', async () => {
    const summary = {
      rentalObjectCode: 'apt-1',
      currentListing: null,
      closedListingsSinceLastLease: 2,
    }
    const spy = jest
      .spyOn(listingAdapter, 'getListingSummariesByRentalObjectCodes')
      .mockResolvedValueOnce({ ok: true, data: [summary] })

    const res = await request(app.callback())
      .post('/listings/summaries')
      .send({
        rentalObjects: [
          { rentalObjectCode: 'apt-1', listingHistorySince: null },
        ],
        listingCategory: 'APARTMENT',
      })

    expect(res.status).toBe(200)
    expect(spy).toHaveBeenCalledWith({
      rentalObjects: [{ rentalObjectCode: 'apt-1', listingHistorySince: null }],
      listingCategory: 'APARTMENT',
    })
    expect(res.body.content).toEqual([summary])
  })

  it('responds with 500 when the adapter fails', async () => {
    jest
      .spyOn(listingAdapter, 'getListingSummariesByRentalObjectCodes')
      .mockResolvedValueOnce({ ok: false, err: 'unknown' })

    const res = await request(app.callback())
      .post('/listings/summaries')
      .send({
        rentalObjects: [
          { rentalObjectCode: 'apt-1', listingHistorySince: null },
        ],
        listingCategory: 'APARTMENT',
      })

    expect(res.status).toBe(500)
  })
})

describe('PATCH /listings/:listingId', () => {
  it('responds with 400 for a non-numeric listingId', async () => {
    const spy = jest.spyOn(listingAdapter, 'updateListing')

    const res = await request(app.callback())
      .patch('/listings/not-a-number')
      .send({ reviewedAt: new Date().toISOString() })

    expect(res.status).toBe(400)
    expect(spy).not.toHaveBeenCalled()
  })

  it.each(['0x10', '1e2', '1.5'])(
    'responds with 400 for a non-decimal-looking listingId (%s)',
    async (listingId) => {
      const spy = jest.spyOn(listingAdapter, 'updateListing')

      const res = await request(app.callback())
        .patch(`/listings/${listingId}`)
        .send({ reviewedAt: new Date().toISOString() })

      expect(res.status).toBe(400)
      expect(spy).not.toHaveBeenCalled()
    }
  )

  it('responds with 200 on success', async () => {
    const listing = factory.listing.build({ id: 1337 })
    const spy = jest
      .spyOn(listingAdapter, 'updateListing')
      .mockResolvedValueOnce({ ok: true, data: listing })

    const res = await request(app.callback())
      .patch('/listings/1337')
      .send({ reviewedAt: new Date().toISOString() })

    expect(spy).toHaveBeenCalled()
    expect(res.status).toBe(200)
  })

  it('responds with 400 when the body has no recognized fields', async () => {
    const spy = jest
      .spyOn(listingAdapter, 'updateListing')
      .mockResolvedValueOnce({ ok: false, err: 'no-fields' })

    const res = await request(app.callback()).patch('/listings/1337').send({})

    expect(spy).toHaveBeenCalled()
    expect(res.status).toBe(400)
  })

  it('responds with 404 when the listing does not exist', async () => {
    jest
      .spyOn(listingAdapter, 'updateListing')
      .mockResolvedValueOnce({ ok: false, err: 'not-found' })

    const res = await request(app.callback())
      .patch('/listings/1337')
      .send({ reviewedAt: new Date().toISOString() })

    expect(res.status).toBe(404)
  })

  // UTH-402: Avbryt schemaläggning sends status Draft; the adapter decides
  // whether the listing is scheduled, and its errors keep their meaning.
  it('accepts status Draft and hands it to the adapter', async () => {
    const listing = factory.listing.build({
      id: 1337,
      status: ListingStatus.Draft,
    })
    const spy = jest
      .spyOn(listingAdapter, 'updateListing')
      .mockResolvedValueOnce({ ok: true, data: listing })

    const res = await request(app.callback())
      .patch('/listings/1337')
      .send({ status: ListingStatus.Draft })

    expect(res.status).toBe(200)
    expect(spy).toHaveBeenCalledWith(1337, { status: ListingStatus.Draft })
  })

  it.each([
    ['listing-not-scheduled', 409],
    ['published-from-required', 400],
  ] as const)(
    'responds to the adapter error %s with %i and the same code',
    async (err, status) => {
      jest
        .spyOn(listingAdapter, 'updateListing')
        .mockResolvedValueOnce({ ok: false, err })

      const res = await request(app.callback())
        .patch('/listings/1337')
        .send({ publishedFrom: null })

      expect(res.status).toBe(status)
      expect(res.body.error).toBe(err)
    }
  )

  // guard: Draft is the only status added; closing has its own endpoint.
  it('responds with 400 for any other status, without calling the adapter', async () => {
    const spy = jest.spyOn(listingAdapter, 'updateListing')

    const res = await request(app.callback())
      .patch('/listings/1337')
      .send({ status: ListingStatus.Closed })

    expect(res.status).toBe(400)
    expect(spy).not.toHaveBeenCalled()
  })

  it('responds with 409 when activating a listing that is not Draft or Active', async () => {
    jest
      .spyOn(listingAdapter, 'updateListing')
      .mockResolvedValueOnce({ ok: false, err: 'invalid-status-transition' })

    const res = await request(app.callback())
      .patch('/listings/1337')
      .send({ status: ListingStatus.Active })

    expect(res.status).toBe(409)
    expect(res.body.error).toBe('invalid-status-transition')
  })
})

describe('POST /listings/apply', () => {
  const applyBody = {
    contactCode: 'P123456',
    applicationDate: new Date('2026-12-01T00:00:00.000Z').toISOString(),
    applicationType: 'Additional',
    status: ApplicantStatus.Active,
    listingId: 1337,
  }

  it.each([
    ['unique index (2601)', { number: 2601 }],
    ['unique constraint (2627)', { number: 2627 }],
    ['wrapped by knex', { originalError: { number: 2627 } }],
  ])(
    'responds with 409 when the insert hits the unique applicant index: %s',
    async (_, dbError) => {
      jest.spyOn(listingAdapter, 'applicationExists').mockResolvedValue(false)
      jest
        .spyOn(listingAdapter, 'createApplication')
        .mockRejectedValueOnce(Object.assign(new Error('duplicate'), dbError))

      const res = await request(app.callback())
        .post('/listings/apply')
        .send(applyBody)

      expect(res.status).toBe(409)
      expect(res.body.reason).toBe(
        'Applicant has already applied for this listing.'
      )
    }
  )

  it('responds with 201 when the applicant is new', async () => {
    jest.spyOn(listingAdapter, 'applicationExists').mockResolvedValue(false)
    const createApplicationSpy = jest
      .spyOn(listingAdapter, 'createApplication')
      .mockResolvedValueOnce(factory.applicant.build({ listingId: 1337 }))

    const res = await request(app.callback())
      .post('/listings/apply')
      .send(applyBody)

    expect(res.status).toBe(201)
    expect(createApplicationSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        contactCode: 'P123456',
        listingId: 1337,
        applicationType: 'Additional',
        status: ApplicantStatus.Active,
      })
    )
  })

  it('responds with 500 when the insert fails for another reason', async () => {
    jest.spyOn(listingAdapter, 'applicationExists').mockResolvedValue(false)
    jest
      .spyOn(listingAdapter, 'createApplication')
      .mockRejectedValueOnce(
        Object.assign(new Error('Foreign key violation'), { number: 547 })
      )

    const res = await request(app.callback())
      .post('/listings/apply')
      .send(applyBody)

    expect(res.status).toBe(500)
  })
})
