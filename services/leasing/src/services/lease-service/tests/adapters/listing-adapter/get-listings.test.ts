import { ListingStatus } from '@onecore/types'

import * as listingAdapter from '../../../adapters/listing-adapter'
import * as factory from '../../factories'
import { withContext } from '../../testUtils'

describe(listingAdapter.getListings, () => {
  it('should filter on published', () =>
    withContext(async (ctx) => {
      const today = new Date()
      const oneDayAgo = new Date(today.getTime() - 24 * 60 * 60 * 1000)
      const threeDaysFromNow = new Date(
        today.getTime() + 3 * 24 * 60 * 60 * 1000
      )
      const fiveDaysFromNow = new Date(
        today.getTime() + 5 * 24 * 60 * 60 * 1000
      )

      // matching publish dates and status
      await listingAdapter.createListing(
        factory.listing.build({
          rentalObjectCode: '1',
          publishedFrom: oneDayAgo,
          publishedTo: threeDaysFromNow,
          status: ListingStatus.Active,
        }),
        ctx.db
      )

      //matching publish dates only
      await listingAdapter.createListing(
        factory.listing.build({
          rentalObjectCode: '2',
          publishedFrom: oneDayAgo,
          publishedTo: threeDaysFromNow,
          status: ListingStatus.Closed,
        }),
        ctx.db
      )

      //matching status only
      await listingAdapter.createListing(
        factory.listing.build({
          rentalObjectCode: '2',
          publishedFrom: threeDaysFromNow,
          publishedTo: fiveDaysFromNow,
          status: ListingStatus.Active,
        }),
        ctx.db
      )

      const result = await listingAdapter.getListings(
        { published: true },
        ctx.db
      )

      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.data).toHaveLength(1)
        expect(result.data[0].rentalObjectCode).toEqual('1')
      }
    }))

  it('should filter on scheduled', () =>
    withContext(async (ctx) => {
      const now = Date.now()
      const oneDayAgo = new Date(now - 24 * 60 * 60 * 1000)
      const tomorrow = new Date(now + 24 * 60 * 60 * 1000)
      const inTenDays = new Date(now + 10 * 24 * 60 * 60 * 1000)

      // Active and goes live tomorrow: scheduled
      await listingAdapter.createListing(
        factory.listing.build({
          rentalObjectCode: 'active-tomorrow',
          publishedFrom: tomorrow,
          publishedTo: inTenDays,
          status: ListingStatus.Active,
        }),
        ctx.db
      )

      // Active and already live: not scheduled
      await listingAdapter.createListing(
        factory.listing.build({
          rentalObjectCode: 'active-yesterday',
          publishedFrom: oneDayAgo,
          publishedTo: inTenDays,
          status: ListingStatus.Active,
        }),
        ctx.db
      )

      // Draft with a future date: not scheduled
      await listingAdapter.createListing(
        factory.listing.build({
          rentalObjectCode: 'draft-tomorrow',
          publishedFrom: tomorrow,
          publishedTo: inTenDays,
          status: ListingStatus.Draft,
        }),
        ctx.db
      )

      // Closed with a future date: not scheduled
      await listingAdapter.createListing(
        factory.listing.build({
          rentalObjectCode: 'closed-tomorrow',
          publishedFrom: tomorrow,
          publishedTo: inTenDays,
          status: ListingStatus.Closed,
        }),
        ctx.db
      )

      const result = await listingAdapter.getListings(
        { scheduled: true },
        ctx.db
      )

      expect(result.ok).toBe(true)
      if (result.ok) {
        const created = [
          'active-tomorrow',
          'active-yesterday',
          'draft-tomorrow',
          'closed-tomorrow',
        ]
        expect(
          result.data
            .map((l) => l.rentalObjectCode)
            .filter((code) => created.includes(code))
        ).toEqual(['active-tomorrow'])
      }
    }))

  it('should filter on rentalRule', () =>
    withContext(async (ctx) => {
      // Create listings
      await listingAdapter.createListing(
        factory.listing.build({
          rentalObjectCode: '1',
          rentalRule: 'SCORED',
          status: ListingStatus.Active,
        }),
        ctx.db
      )

      await listingAdapter.createListing(
        factory.listing.build({
          rentalObjectCode: '2',
          rentalRule: 'NON_SCORED',
          status: ListingStatus.Active,
        }),
        ctx.db
      )

      const result = await listingAdapter.getListings(
        { rentalRule: 'SCORED' },
        ctx.db
      )

      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.data).toHaveLength(1)
        expect(result.data[0].rentalObjectCode).toEqual('1')
      }
    }))

  it('should filter on rentalObjectCode', () =>
    withContext(async (ctx) => {
      // Create listings
      await listingAdapter.createListing(
        factory.listing.build({
          rentalObjectCode: '1',
          rentalRule: 'SCORED',
          status: ListingStatus.Active,
        }),
        ctx.db
      )

      await listingAdapter.createListing(
        factory.listing.build({
          rentalObjectCode: '2',
          rentalRule: 'NON_SCORED',
          status: ListingStatus.Active,
        }),
        ctx.db
      )

      const result = await listingAdapter.getListings(
        { rentalObjectCode: '1' },
        ctx.db
      )

      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.data).toHaveLength(1)
        expect(result.data[0].rentalObjectCode).toEqual('1')
      }
    }))
  it('should return a list of listings', () =>
    withContext(async (ctx) => {
      // Create listings
      await listingAdapter.createListing(
        factory.listing.build({
          rentalObjectCode: '1',
          status: ListingStatus.Active,
        }),
        ctx.db
      )

      await listingAdapter.createListing(
        factory.listing.build({
          rentalObjectCode: '2',
          status: ListingStatus.Closed,
        }),
        ctx.db
      )

      const result = await listingAdapter.getListings({}, ctx.db)

      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.data).toHaveLength(2)
        expect(result.data.map((listing) => listing.rentalObjectCode)).toEqual(
          expect.arrayContaining(['1', '2'])
        )
      }
    }))

  it('should filter on listingCategory', async () =>
    withContext(async (ctx) => {
      await listingAdapter.createListing(
        {
          rentalObjectCode: '1',
          status: ListingStatus.Active,
          rentalRule: 'SCORED',
          listingCategory: 'PARKING_SPACE',
          publishedFrom: new Date(),
          publishedTo: new Date(Date.now() + 1000000),
        },
        ctx.db
      )
      await listingAdapter.createListing(
        {
          rentalObjectCode: '2',
          status: ListingStatus.Active,
          rentalRule: 'SCORED',
          listingCategory: 'APARTMENT',
          publishedFrom: new Date(),
          publishedTo: new Date(Date.now() + 1000000),
        },
        ctx.db
      )

      const result = await listingAdapter.getListings(
        { listingCategory: 'PARKING_SPACE' },
        ctx.db
      )

      expect(result.ok).toBe(true)
      if (!result.ok) return
      expect(result.data).toHaveLength(1)
      expect(result.data[0].listingCategory).toBe('PARKING_SPACE')
    }))
})
