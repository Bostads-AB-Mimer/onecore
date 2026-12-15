import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'
import { ListingStatus, leasing, property } from '@onecore/types'

import { routes } from '../vacant-apartments'
import { toVacantApartment } from '../services/get-vacant-apartments'
import * as leasingAdapter from '../../../adapters/leasing-adapter'
import * as propertyBaseAdapter from '../../../adapters/property-base-adapter'
import * as factory from '../../../../test/factories'

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(bodyParser())
app.use(router.routes())

const TODAY = new Date('2026-10-09T00:00:00.000Z')
const day = (offset: number) =>
  new Date(TODAY.getTime() + offset * 24 * 60 * 60 * 1000)

const residence = (
  overrides: Partial<property.ResidenceBatchItem> = {}
): property.ResidenceBatchItem => ({
  rentalId: 'apt-1',
  code: '1203',
  name: 'Lägenhet 1203',
  apartmentNumber: '1203',
  address: {
    street: 'Trädgårdsgatan 19',
    street2: null,
    postalCode: '722 12',
    city: 'Västerås',
  },
  property: { code: '123-456', name: 'LINDAREN 2' },
  building: { code: '123-456-01', name: null, constructionYear: null },
  marketArea: { code: 'VAS', name: 'Vasastan' },
  residenceType: { code: '4RK', name: '4 rum och kök', roomCount: 4 },
  floor: '4',
  elevator: true,
  area: 102,
  ...overrides,
})

const block = (
  overrides: Partial<property.RentalBlock> = {}
): property.RentalBlock => ({
  id: 'block-1',
  rentalId: 'apt-1',
  blockReasonId: 'reason-1',
  blockReason: 'Reparation',
  fromDate: day(-2),
  toDate: day(20),
  amount: null,
  ...overrides,
})

const summary = (
  overrides: Partial<leasing.RentalObjectListingSummary> = {}
): leasing.RentalObjectListingSummary => ({
  rentalObjectCode: 'apt-1',
  currentListing: null,
  closedListingsSinceLastLease: 0,
  ...overrides,
})

const listing = (
  status: ListingStatus
): leasing.RentalObjectListingSummary['currentListing'] => ({
  id: 7,
  rentalObjectCode: 'apt-1',
  status,
  rentalRule: 'SCORED',
  listingCategory: 'APARTMENT',
  publishedFrom: status === ListingStatus.Draft ? null : day(-3),
  publishedTo: null,
  reviewedAt: null,
  reviewedBy: null,
})

const availability = (vacantFrom: Date | undefined = day(10)) =>
  factory.rentalObjectAvailabilityInfo.build({
    rentalObjectCode: 'apt-1',
    vacantFrom,
    rent: factory.rentalObjectRent.build({ amount: 14200 }),
    rentalTenureType: { id: 'STD', name: 'Standard' },
    rentalTags: [{ id: 'kompisbo', name: 'Kompisbo' }],
  })

beforeEach(() => {
  jest.resetAllMocks()
  jest.useFakeTimers({ now: TODAY })
})
afterEach(() => jest.useRealTimers())

describe(toVacantApartment, () => {
  it('keeps an apartment without a listing and copies the sources', () => {
    const row = toVacantApartment({
      inVacantList: true,
      availability: availability(),
      residence: residence(),
      blocks: [],
      summary: summary({ closedListingsSinceLastLease: 2 }),
    })

    expect(row).toMatchObject({
      rentalObjectCode: 'apt-1',
      address: { street: 'Trädgårdsgatan 19', city: 'Västerås' },
      marketAreaName: 'Vasastan',
      roomCount: 4,
      area: 102,
      rent: 14200,
      rentalTenureType: { id: 'STD', name: 'Standard' },
      rentalTags: [{ id: 'kompisbo', name: 'Kompisbo' }],
      vacantFrom: day(10),
      block: null,
      listing: null,
      closedListingsSinceLastLease: 2,
      vacant: true,
    })
  })

  it('keeps an apartment with a draft listing and exposes it', () => {
    const draft = listing(ListingStatus.Draft)
    const row = toVacantApartment({
      inVacantList: true,
      availability: availability(),
      residence: residence(),
      blocks: [],
      summary: summary({ currentListing: draft }),
    })

    expect(row?.listing).toEqual(draft)
    expect(row?.vacant).toBe(true)
  })

  it.each([ListingStatus.Active, ListingStatus.Expired])(
    'drops an apartment whose listing has status %s',
    (status) => {
      const row = toVacantApartment({
        inVacantList: true,
        availability: availability(),
        residence: residence(),
        blocks: [],
        summary: summary({ currentListing: listing(status) }),
      })

      expect(row).toBeNull()
    }
  )

  // UTH-402: a scheduled listing (Active, publishedFrom after now) is not
  // published yet, so its apartment stays for the Schemalagda tab.
  const scheduled = (publishedFrom: Date) => ({
    ...listing(ListingStatus.Active)!,
    publishedFrom,
  })

  it('keeps an apartment whose listing is scheduled and passes the listing through', () => {
    const listingRow = scheduled(day(1))
    const row = toVacantApartment({
      inVacantList: true,
      availability: availability(),
      residence: residence(),
      blocks: [],
      summary: summary({ currentListing: listingRow }),
    })

    expect(row?.rentalObjectCode).toBe('apt-1')
    expect(row?.listing).toEqual(listingRow)
  })

  it('keeps a scheduled apartment even when a later open-ended block starts', () => {
    const listingRow = scheduled(day(1))
    const row = toVacantApartment({
      inVacantList: true,
      availability: availability(),
      residence: residence(),
      blocks: [block({ fromDate: day(30), toDate: null })],
      summary: summary({ currentListing: listingRow }),
    })

    expect(row?.rentalObjectCode).toBe('apt-1')
    expect(row?.listing).toEqual(listingRow)
    expect(row?.vacant).toBe(false)
  })

  // UTH-406: a scheduled listing stays on Schemalagda whatever the tenure or
  // rent, but is flagged as no longer vacant.
  it.each([
    ['tenure type STUD', { id: 'STUD', name: 'Student' }, 14200],
    ['no configured rent', { id: 'STD', name: 'Standard' }, 0],
  ])(
    'keeps a scheduled apartment with %s and marks it not vacant',
    (_label, rentalTenureType, amount) => {
      const listingRow = scheduled(day(1))
      const row = toVacantApartment({
        inVacantList: true,
        availability: factory.rentalObjectAvailabilityInfo.build({
          rentalObjectCode: 'apt-1',
          vacantFrom: day(10),
          rent: factory.rentalObjectRent.build({ amount }),
          rentalTenureType,
        }),
        residence: residence(),
        blocks: [],
        summary: summary({ currentListing: listingRow }),
      })

      expect(row?.rentalObjectCode).toBe('apt-1')
      expect(row?.listing).toEqual(listingRow)
      expect(row?.vacant).toBe(false)
    }
  )

  // guard: published today or earlier is live, and Expired is past publishing.
  it.each([
    ['Active, published from today', scheduled(day(0))],
    ['Active, published from yesterday', scheduled(day(-1))],
    [
      'Expired with a future publishedFrom',
      { ...scheduled(day(1)), status: ListingStatus.Expired },
    ],
  ])('still drops an apartment whose listing is %s', (_, currentListing) => {
    const row = toVacantApartment({
      inVacantList: true,
      availability: availability(),
      residence: residence(),
      blocks: [],
      summary: summary({ currentListing }),
    })

    expect(row).toBeNull()
  })

  it.each(['NATT', 'BLOCK', 'AVS', 'STUD'])(
    'drops an apartment with tenure type %s',
    (id) => {
      const row = toVacantApartment({
        inVacantList: true,
        availability: factory.rentalObjectAvailabilityInfo.build({
          rentalObjectCode: 'apt-1',
          rentalTenureType: { id, name: id },
        }),
        residence: residence(),
        blocks: [],
        summary: summary(),
      })

      expect(row).toBeNull()
    }
  )

  it('drops an apartment without a configured rent', () => {
    const row = toVacantApartment({
      inVacantList: true,
      availability: factory.rentalObjectAvailabilityInfo.build({
        rentalObjectCode: 'apt-1',
        rent: factory.rentalObjectRent.build({ amount: 0 }),
      }),
      residence: residence(),
      blocks: [],
      summary: summary(),
    })

    expect(row).toBeNull()
  })

  it('drops an apartment that the leases hold until further notice', () => {
    const row = toVacantApartment({
      inVacantList: true,
      availability: factory.rentalObjectAvailabilityInfo.build({
        rentalObjectCode: 'apt-1',
        vacantFrom: undefined,
        rent: factory.rentalObjectRent.build({ amount: 14200 }),
      }),
      residence: residence(),
      blocks: [],
      summary: summary(),
    })

    expect(row).toBeNull()
  })

  it.each([
    ['started', day(-2)],
    ['future', day(5)],
  ])('drops an apartment under a %s open-ended block', (_label, fromDate) => {
    const row = toVacantApartment({
      inVacantList: true,
      availability: availability(),
      residence: residence(),
      blocks: [block({ fromDate, toDate: null, blockReason: 'Rivning' })],
      summary: summary(),
    })

    expect(row).toBeNull()
  })

  it.each([
    ['started', day(-2)],
    ['future', day(5)],
  ])('lets from the day after a %s dated block', (_label, fromDate) => {
    const row = toVacantApartment({
      inVacantList: true,
      availability: availability(day(2)),
      residence: residence(),
      blocks: [block({ fromDate, toDate: day(20), blockReason: 'Reparation' })],
      summary: summary(),
    })

    expect(row?.vacantFrom).toEqual(day(21))
    expect(row?.block).toMatchObject({ reason: 'Reparation' })
  })

  it('keeps the Tenfast date when it is later than the block end', () => {
    const row = toVacantApartment({
      inVacantList: true,
      availability: availability(day(30)),
      residence: residence(),
      blocks: [block({ fromDate: day(-2), toDate: day(20) })],
      summary: summary(),
    })

    expect(row?.vacantFrom).toEqual(day(30))
  })

  it('uses the block that ends last when there are several', () => {
    const row = toVacantApartment({
      inVacantList: true,
      availability: availability(day(2)),
      residence: residence(),
      blocks: [
        block({ fromDate: day(-2), toDate: day(10), blockReason: 'Kort' }),
        block({ fromDate: day(12), toDate: day(40), blockReason: 'Lång' }),
      ],
      summary: summary(),
    })

    expect(row?.vacantFrom).toEqual(day(41))
    expect(row?.block?.reason).toBe('Lång')
  })
})

describe('GET /vacant-apartments', () => {
  it('composes the three sources and skips codes property does not know', async () => {
    jest
      .spyOn(leasingAdapter, 'getListings')
      .mockResolvedValueOnce({ ok: true, data: [] })
    jest
      .spyOn(leasingAdapter, 'getVacantRentalObjectAvailabilities')
      .mockResolvedValueOnce({
        ok: true,
        data: [
          availability(),
          factory.rentalObjectAvailabilityInfo.build({
            rentalObjectCode: 'sold-1',
          }),
        ],
      })
    const residencesSpy = jest
      .spyOn(propertyBaseAdapter, 'getResidencesBatch')
      .mockResolvedValueOnce({ ok: true, data: [residence()] })
    const blocksSpy = jest
      .spyOn(propertyBaseAdapter, 'getRentalBlocksBatch')
      .mockResolvedValueOnce({ ok: true, data: [block()] })
    const summariesSpy = jest
      .spyOn(leasingAdapter, 'getListingSummariesByRentalObjectCodes')
      .mockResolvedValueOnce({
        ok: true,
        data: [summary(), summary({ rentalObjectCode: 'sold-1' })],
      })

    const res = await request(app.callback()).get('/vacant-apartments')

    expect(res.status).toBe(200)
    expect(residencesSpy).toHaveBeenCalledWith(['apt-1', 'sold-1'])
    expect(blocksSpy).toHaveBeenCalledWith(['apt-1', 'sold-1'])
    expect(summariesSpy).toHaveBeenCalledWith({
      rentalObjects: [
        { rentalObjectCode: 'apt-1', listingHistorySince: null },
        { rentalObjectCode: 'sold-1', listingHistorySince: null },
      ],
      listingCategory: 'APARTMENT',
    })
    expect(res.body.content).toHaveLength(1)
    expect(res.body.content[0]).toMatchObject({
      rentalObjectCode: 'apt-1',
      rent: 14200,
      vacantFrom: day(21).toISOString(),
      block: { reason: 'Reparation' },
      vacant: true,
    })
  })

  it('returns an empty list without calling the other services when nothing is vacant', async () => {
    jest
      .spyOn(leasingAdapter, 'getVacantRentalObjectAvailabilities')
      .mockResolvedValueOnce({ ok: true, data: [] })
    jest
      .spyOn(leasingAdapter, 'getListings')
      .mockResolvedValueOnce({ ok: true, data: [] })
    const residencesSpy = jest.spyOn(propertyBaseAdapter, 'getResidencesBatch')

    const res = await request(app.callback()).get('/vacant-apartments')

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([])
    expect(residencesSpy).not.toHaveBeenCalled()
  })

  it('responds with 500 when a source fails', async () => {
    jest
      .spyOn(leasingAdapter, 'getVacantRentalObjectAvailabilities')
      .mockResolvedValueOnce({ ok: true, data: [availability()] })
    jest
      .spyOn(leasingAdapter, 'getListings')
      .mockResolvedValueOnce({ ok: true, data: [] })
    jest
      .spyOn(propertyBaseAdapter, 'getResidencesBatch')
      .mockResolvedValueOnce({ ok: false, err: 'unknown' })
    jest
      .spyOn(propertyBaseAdapter, 'getRentalBlocksBatch')
      .mockResolvedValueOnce({ ok: true, data: [] })
    jest
      .spyOn(leasingAdapter, 'getListingSummariesByRentalObjectCodes')
      .mockResolvedValueOnce({ ok: true, data: [summary()] })

    const res = await request(app.callback()).get('/vacant-apartments')

    expect(res.status).toBe(500)
    expect(res.body.error).toBe('get-residences-failed')
  })

  // UTH-406: a scheduled listing whose apartment dropped off the vacant list
  // still comes back, flagged as no longer vacant.
  describe('scheduled listings outside the vacant list', () => {
    const scheduledListing = (
      rentalObjectCode: string,
      publishedFrom = day(1)
    ) =>
      factory.listing.build({
        id: 99,
        rentalObjectCode,
        status: ListingStatus.Active,
        publishedFrom,
        publishedTo: undefined,
        listingCategory: 'APARTMENT',
      })

    const scheduledSummary = (rentalObjectCode: string) =>
      summary({
        rentalObjectCode,
        currentListing: {
          ...listing(ListingStatus.Active)!, // Active always builds a listing
          id: 99,
          rentalObjectCode,
          publishedFrom: day(1),
        },
      })

    const availabilityFor = (rentalObjectCode: string) =>
      factory.rentalObjectAvailabilityInfo.build({
        rentalObjectCode,
        vacantFrom: day(10),
        rent: factory.rentalObjectRent.build({ amount: 14200 }),
        rentalTenureType: { id: 'STD', name: 'Standard' },
      })

    const mockSources = (codes: string[]) => {
      jest.spyOn(propertyBaseAdapter, 'getResidencesBatch').mockResolvedValue({
        ok: true,
        data: codes.map((code) => residence({ rentalId: code })),
      })
      jest
        .spyOn(propertyBaseAdapter, 'getRentalBlocksBatch')
        .mockResolvedValue({ ok: true, data: [] })
      jest
        .spyOn(leasingAdapter, 'getListingSummariesByRentalObjectCodes')
        .mockResolvedValue({
          ok: true,
          data: codes.map((code) =>
            code === 'apt-9'
              ? scheduledSummary(code)
              : summary({ rentalObjectCode: code })
          ),
        })
    }

    it('returns a scheduled apartment that is no longer vacant, flagged not vacant', async () => {
      jest
        .spyOn(leasingAdapter, 'getVacantRentalObjectAvailabilities')
        .mockResolvedValueOnce({ ok: true, data: [] })
      const listingsSpy = jest
        .spyOn(leasingAdapter, 'getListings')
        .mockResolvedValueOnce({ ok: true, data: [scheduledListing('apt-9')] })
      const extraSpy = jest
        .spyOn(leasingAdapter, 'getRentalObjectAvailabilities')
        .mockResolvedValueOnce({ ok: true, data: [availabilityFor('apt-9')] })
      mockSources(['apt-9'])

      const res = await request(app.callback()).get('/vacant-apartments')

      expect(res.status).toBe(200)
      expect(listingsSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          listingCategory: 'APARTMENT',
          scheduled: true,
        })
      )
      expect(extraSpy).toHaveBeenCalledTimes(1)
      expect(extraSpy.mock.calls[0][0]).toEqual(['apt-9'])
      expect(res.body.content).toHaveLength(1)
      expect(res.body.content[0]).toMatchObject({
        rentalObjectCode: 'apt-9',
        vacant: false,
        listing: { id: 99, status: ListingStatus.Active },
      })
    })

    it('ignores a listing that is already live and makes no extra availability call', async () => {
      jest
        .spyOn(leasingAdapter, 'getVacantRentalObjectAvailabilities')
        .mockResolvedValueOnce({ ok: true, data: [availability()] })
      jest.spyOn(leasingAdapter, 'getListings').mockResolvedValueOnce({
        ok: true,
        data: [scheduledListing('apt-5', day(-1))],
      })
      const extraSpy = jest.spyOn(
        leasingAdapter,
        'getRentalObjectAvailabilities'
      )
      mockSources(['apt-1'])

      const res = await request(app.callback()).get('/vacant-apartments')

      expect(res.status).toBe(200)
      expect(extraSpy).not.toHaveBeenCalled()
      expect(
        res.body.content.map(
          (row: { rentalObjectCode: string }) => row.rentalObjectCode
        )
      ).toEqual(['apt-1'])
      expect(res.body.content[0].vacant).toBe(true)
    })

    it('matches a space-padded scheduled code to the vacant row', async () => {
      jest
        .spyOn(leasingAdapter, 'getVacantRentalObjectAvailabilities')
        .mockResolvedValueOnce({ ok: true, data: [availability()] })
      jest.spyOn(leasingAdapter, 'getListings').mockResolvedValueOnce({
        ok: true,
        data: [scheduledListing(' apt-1  ')],
      })
      const extraSpy = jest.spyOn(
        leasingAdapter,
        'getRentalObjectAvailabilities'
      )
      mockSources(['apt-1'])

      const res = await request(app.callback()).get('/vacant-apartments')

      expect(res.status).toBe(200)
      expect(extraSpy).not.toHaveBeenCalled()
      expect(res.body.content).toHaveLength(1)
      expect(res.body.content[0]).toMatchObject({
        rentalObjectCode: 'apt-1',
        vacant: true,
      })
    })

    it('responds with 500 get-scheduled-listings-failed when the listings fail', async () => {
      jest
        .spyOn(leasingAdapter, 'getVacantRentalObjectAvailabilities')
        .mockResolvedValueOnce({ ok: true, data: [availability()] })
      jest
        .spyOn(leasingAdapter, 'getListings')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })
      mockSources(['apt-1'])

      const res = await request(app.callback()).get('/vacant-apartments')

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('get-scheduled-listings-failed')
    })

    it('responds with 500 get-scheduled-availabilities-failed when the extra availability call fails', async () => {
      jest
        .spyOn(leasingAdapter, 'getVacantRentalObjectAvailabilities')
        .mockResolvedValueOnce({ ok: true, data: [availability()] })
      jest
        .spyOn(leasingAdapter, 'getListings')
        .mockResolvedValueOnce({ ok: true, data: [scheduledListing('apt-9')] })
      jest
        .spyOn(leasingAdapter, 'getRentalObjectAvailabilities')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })
      mockSources(['apt-1', 'apt-9'])

      const res = await request(app.callback()).get('/vacant-apartments')

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('get-scheduled-availabilities-failed')
    })

    it('still lists the vacant rows when the extra availabilities are not found', async () => {
      jest
        .spyOn(leasingAdapter, 'getVacantRentalObjectAvailabilities')
        .mockResolvedValueOnce({ ok: true, data: [availability()] })
      jest
        .spyOn(leasingAdapter, 'getListings')
        .mockResolvedValueOnce({ ok: true, data: [scheduledListing('apt-9')] })
      const extraSpy = jest
        .spyOn(leasingAdapter, 'getRentalObjectAvailabilities')
        .mockResolvedValueOnce({ ok: false, err: 'availabilities-not-found' })
      mockSources(['apt-1'])

      const res = await request(app.callback()).get('/vacant-apartments')

      expect(res.status).toBe(200)
      expect(extraSpy).toHaveBeenCalledTimes(1)
      expect(
        res.body.content.map(
          (row: { rentalObjectCode: string }) => row.rentalObjectCode
        )
      ).toEqual(['apt-1'])
    })
  })
})
