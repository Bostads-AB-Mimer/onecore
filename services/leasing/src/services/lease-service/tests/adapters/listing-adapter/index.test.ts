import { ApplicantStatus, ListingStatus, leasing } from '@onecore/types'
import assert from 'node:assert'

import * as listingAdapter from '../../../adapters/listing-adapter'
import listingTextContentAdapter from '../../../adapters/listing-text-content-adapter'
import * as factory from './../../factories'
import { withContext } from '../../testUtils'

describe('listing-adapter', () => {
  describe(listingAdapter.createListing, () => {
    it('inserts a new listing in the database', () =>
      withContext(async (ctx) => {
        const insertedListing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({ rentalObjectCode: '1' }),
          ctx.db
        )
        assert(insertedListing.ok)
        const listingFromDatabase = await ctx.db('listing').first()
        expect(listingFromDatabase).toBeDefined()
        expect(listingFromDatabase.Id).toEqual(insertedListing.data.id)
      }))

    it('fails on duplicate combination of ListingStatus.Active and RentalObjectCode', () =>
      withContext(async (ctx) => {
        await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            rentalObjectCode: '1',
            status: ListingStatus.Active,
          }),
          ctx.db
        )

        const insertionResult = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            rentalObjectCode: '1',
            status: ListingStatus.Active,
          }),
          ctx.db
        )

        expect(insertionResult).toEqual({
          ok: false,
          err: 'conflict-active-listing',
        })
      }))

    it('allows duplicate combination of Listing status Assigned and RentalObjectCode', () =>
      withContext(async (ctx) => {
        await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            rentalObjectCode: '1',
            status: ListingStatus.Assigned,
          }),
          ctx.db
        )

        const insertionResult = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            rentalObjectCode: '1',
            status: ListingStatus.Active,
          }),
          ctx.db
        )

        expect(insertionResult).toMatchObject({
          ok: true,
        })
      }))

    it('allows duplicate combination of Listing status Closed and RentalObjectCode', () =>
      withContext(async (ctx) => {
        await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            rentalObjectCode: '1',
            status: ListingStatus.Closed,
          }),
          ctx.db
        )

        const insertionResult = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            rentalObjectCode: '1',
            status: ListingStatus.Active,
          }),
          ctx.db
        )

        expect(insertionResult).toMatchObject({
          ok: true,
        })
      }))
  })

  describe(listingAdapter.getActiveListingByRentalObjectCode, () => {
    it('returns an active listing by rental object code', () =>
      withContext(async (ctx) => {
        const insertedListing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            rentalObjectCode: '1',
            status: ListingStatus.Active,
          }),
          ctx.db
        )
        assert(insertedListing.ok)
        const insertedListing2 = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            rentalObjectCode: '1',
            status: ListingStatus.Closed,
          }),
          ctx.db
        )
        assert(insertedListing2.ok)

        const listingFromDatabase =
          await listingAdapter.getActiveListingByRentalObjectCode(
            insertedListing.data.rentalObjectCode,
            ctx.db
          )
        expect(listingFromDatabase?.rentalObjectCode).toBeDefined()
        expect(listingFromDatabase?.rentalObjectCode).toEqual(
          insertedListing.data.rentalObjectCode
        )
        expect(listingFromDatabase?.status).toEqual(ListingStatus.Active)
      }))
  })

  describe(listingAdapter.getListingById, () => {
    it('returns a listing by id', () =>
      withContext(async (ctx) => {
        const insertedListing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({ rentalObjectCode: '1' }),
          ctx.db
        )
        expect(insertedListing).toBeDefined()
        assert(insertedListing.ok)
        const listingFromDatabase = await listingAdapter.getListingById(
          insertedListing.data.id,
          ctx.db
        )
        expect(listingFromDatabase?.id).toBeDefined()
        expect(listingFromDatabase?.id).toEqual(insertedListing.data.id)
        expect(listingFromDatabase?.hasListingTextContent).toBe(false)
      }))

    it('flags the listing when listing text content exists', () =>
      withContext(async (ctx) => {
        const insertedListing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({ rentalObjectCode: '1' }),
          ctx.db
        )
        assert(insertedListing.ok)

        const textContent = await listingTextContentAdapter.create(
          factory.listingTextContent.build({ rentalObjectCode: '1' }),
          ctx.db
        )
        assert(textContent.ok)

        const listingFromDatabase = await listingAdapter.getListingById(
          insertedListing.data.id,
          ctx.db
        )
        expect(listingFromDatabase?.hasListingTextContent).toBe(true)
      }))
  })

  describe(listingAdapter.getApplicantById, () => {
    it('returns an applicant by id', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({ rentalObjectCode: '1' }),
          ctx.db
        )

        assert(listing.ok)
        const insertedApplicant = await listingAdapter.createApplication(
          factory.applicant.build({ listingId: listing.data.id }),
          ctx.db
        )
        const applicantFromDatabase = await listingAdapter.getApplicantById(
          insertedApplicant.id,
          ctx.db
        )
        expect(applicantFromDatabase).toBeDefined()
        expect(applicantFromDatabase?.id).toEqual(insertedApplicant.id)
      }))
  })

  describe(listingAdapter.createApplication, () => {
    it('inserts a new application in the database', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({ rentalObjectCode: '1' }),
          ctx.db
        )
        assert(listing.ok)
        const insertedApplicant = await listingAdapter.createApplication(
          factory.applicant.build({ listingId: listing.data.id }),
          ctx.db
        )
        expect(insertedApplicant).toBeDefined()
        const applicantFromDatabase = await ctx.db('applicant').first()
        expect(applicantFromDatabase).toBeDefined()
        expect(applicantFromDatabase.Id).toEqual(insertedApplicant.id)
      }))
  })

  describe(listingAdapter.updateApplicantStatus, () => {
    it('updates an applicants status', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({ rentalObjectCode: '1' }),
          ctx.db
        )
        assert(listing.ok)
        const insertedApplicant = await listingAdapter.createApplication(
          factory.applicant.build({
            listingId: listing.data.id,
            status: ApplicantStatus.Active,
          }),
          ctx.db
        )

        const result = await listingAdapter.updateApplicantStatus(ctx.db, {
          applicantId: insertedApplicant.id,
          status: ApplicantStatus.OfferAccepted,
        })
        expect(result.ok).toBe(true)
        const updatedApplicant = await listingAdapter.getApplicantById(
          insertedApplicant.id,
          ctx.db
        )
        expect(updatedApplicant?.status).toEqual(ApplicantStatus.OfferAccepted)
      }))
  })

  describe(listingAdapter.getApplicantsByContactCode, () => {
    it('returns an applicant by contact code', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({ rentalObjectCode: '1' }),
          ctx.db
        )

        assert(listing.ok)
        const insertedApplicant = await listingAdapter.createApplication(
          factory.applicant.build({ listingId: listing.data.id }),
          ctx.db
        )
        const applicantFromDatabase =
          await listingAdapter.getApplicantsByContactCode(
            insertedApplicant.contactCode,
            ctx.db
          )

        expect(applicantFromDatabase).toBeDefined()
        expect(applicantFromDatabase).toHaveLength(1)
        if (applicantFromDatabase != undefined) {
          expect(applicantFromDatabase[0]).toBeDefined()
          expect(applicantFromDatabase[0].id).toEqual(insertedApplicant.id)
        }
      }))

    it('returns empty list for non existing applicant', () =>
      withContext(async (ctx) => {
        const applicantFromDatabase =
          await listingAdapter.getApplicantsByContactCode(
            'NON_EXISTING_CONTACT_CODE',
            ctx.db
          )

        expect(applicantFromDatabase).toEqual([])
      }))
  })

  describe(listingAdapter.getApplicantByContactCodeAndListingId, () => {
    it('returns an applicant by contact code and listing id', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({ rentalObjectCode: '1' }),
          ctx.db
        )

        assert(listing.ok)
        const insertedApplicant = await listingAdapter.createApplication(
          factory.applicant.build({ listingId: listing.data.id }),
          ctx.db
        )

        const applicantFromDatabase =
          await listingAdapter.getApplicantByContactCodeAndListingId(
            insertedApplicant.contactCode,
            listing.data.id,
            ctx.db
          )
        expect(applicantFromDatabase).toBeDefined()
        expect(applicantFromDatabase?.id).toEqual(insertedApplicant.id)
        expect(applicantFromDatabase?.listingId).toEqual(
          insertedApplicant.listingId
        )
      }))

    it('returns undefined for non existing applicant', () =>
      withContext(async (ctx) => {
        const applicantFromDatabase =
          await listingAdapter.getApplicantByContactCodeAndListingId(
            'NON_EXISTING_CONTACT_CODE',
            -1,
            ctx.db
          )

        expect(applicantFromDatabase).toBeUndefined()
      }))
  })

  describe(listingAdapter.applicationExists, () => {
    it('returns true if application exists', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({ rentalObjectCode: '1' }),
          ctx.db
        )
        assert(listing.ok)
        const insertedApplicant = await listingAdapter.createApplication(
          factory.applicant.build({ listingId: listing.data.id }),
          ctx.db
        )

        const applicantExists = await listingAdapter.applicationExists(
          insertedApplicant.contactCode,
          listing.data.id,
          ctx.db
        )

        expect(applicantExists).toBe(true)
      }))

    it('returns false if application does not exist', () =>
      withContext(async (ctx) => {
        const applicantExists = await listingAdapter.applicationExists(
          'nonExistingContactCode',
          123456,
          ctx.db
        )

        expect(applicantExists).toBe(false)
      }))
  })

  describe(listingAdapter.getExpiredListings, () => {
    it('returns expired listings', () =>
      withContext(async (ctx) => {
        const today = new Date()
        const oneWeekInTheFuture = new Date(
          today.getTime() + 7 * 24 * 60 * 60 * 1000
        )
        //active listing
        await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            rentalObjectCode: '1',
            publishedTo: oneWeekInTheFuture,
          }),
          ctx.db
        )

        const oneWeekAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000)
        const expiredListing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            rentalObjectCode: '2',
            publishedTo: oneWeekAgo,
            status: ListingStatus.Active,
          }),
          ctx.db
        )

        assert(expiredListing.ok)
        const expiredListings = await listingAdapter.getExpiredListings(ctx.db)
        expect(expiredListings).toBeDefined()
        expect(expiredListings).toHaveLength(1)
        expect(expiredListings[0].Id).toEqual(expiredListing.data.id)
        expect(expiredListings[0].RentalObjectCode).toEqual(
          expiredListing.data.rentalObjectCode
        )
      }))
  })

  describe(listingAdapter.updateListingStatuses, () => {
    it('updates the status of listings from an array of listing ids', () =>
      withContext(async (ctx) => {
        const listing1 = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build(),
          ctx.db
        )

        const listing2 = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build(),
          ctx.db
        )

        assert(listing1.ok)
        assert(listing2.ok)
        await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build(),
          ctx.db
        )

        const result = await listingAdapter.updateListingStatuses(
          [listing1.data.id, listing2.data.id],
          ListingStatus.Expired,
          ctx.db
        )
        expect(result.ok).toEqual(true)
        const listing1FromDatabase = await listingAdapter.getListingById(
          listing1.data.id,
          ctx.db
        )
        const listing2FromDatabase = await listingAdapter.getListingById(
          listing2.data.id,
          ctx.db
        )
        expect(listing1FromDatabase?.status).toEqual(ListingStatus.Expired)
        expect(listing2FromDatabase?.status).toEqual(ListingStatus.Expired)
      }))
  })

  describe(listingAdapter.updateListing, () => {
    it('returns not-found for a listing that does not exist', () =>
      withContext(async (ctx) => {
        const result = await listingAdapter.updateListing(
          1337,
          { reviewedAt: new Date() },
          ctx.db
        )
        expect(result).toEqual({ ok: false, err: 'not-found' })
      }))

    it('returns no-fields when the update has no recognized fields', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build(),
          ctx.db
        )
        assert(listing.ok)

        const result = await listingAdapter.updateListing(
          listing.data.id,
          {},
          ctx.db
        )
        expect(result).toEqual({ ok: false, err: 'no-fields' })
      }))

    it('updates rentalRule', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({ rentalRule: 'SCORED' }),
          ctx.db
        )
        assert(listing.ok)

        const result = await listingAdapter.updateListing(
          listing.data.id,
          { rentalRule: 'NON_SCORED' },
          ctx.db
        )
        assert(result.ok)
        expect(result.data.rentalRule).toBe('NON_SCORED')
      }))

    it('publishes a listing by setting status to Active (UTH-356)', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            status: ListingStatus.Draft,
          }),
          ctx.db
        )
        assert(listing.ok)

        const result = await listingAdapter.updateListing(
          listing.data.id,
          { status: ListingStatus.Active, publishedFrom: new Date() },
          ctx.db
        )
        assert(result.ok)
        expect(result.data.status).toBe(ListingStatus.Active)
      }))

    it('allows re-saving an already Active listing (UTH-402 Schemalagda tab)', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            status: ListingStatus.Active,
          }),
          ctx.db
        )
        assert(listing.ok)

        const result = await listingAdapter.updateListing(
          listing.data.id,
          { status: ListingStatus.Active, publishedFrom: new Date() },
          ctx.db
        )
        assert(result.ok)
        expect(result.data.status).toBe(ListingStatus.Active)
      }))

    it.each([
      ListingStatus.Closed,
      ListingStatus.Assigned,
      ListingStatus.Expired,
    ])(
      'rejects activating a listing with status %i, to stop a closed/assigned/expired listing reopening with its old applicants',
      (status) =>
        withContext(async (ctx) => {
          const listing = await listingAdapter.createListing(
            factory.listingWithoutRentalObject.build({ status }),
            ctx.db
          )
          assert(listing.ok)

          const result = await listingAdapter.updateListing(
            listing.data.id,
            { status: ListingStatus.Active },
            ctx.db
          )
          expect(result).toEqual({
            ok: false,
            err: 'invalid-status-transition',
          })
        })
    )

    it('rejects a publishedTo that is before publishedFrom', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build(),
          ctx.db
        )
        assert(listing.ok)

        const result = await listingAdapter.updateListing(
          listing.data.id,
          {
            publishedFrom: new Date('2027-03-10'),
            publishedTo: new Date('2027-03-09'),
          },
          ctx.db
        )
        expect(result).toEqual({
          ok: false,
          err: 'invalid-publication-period',
        })
      }))

    it('compares a lone publishedTo against the stored publishedFrom', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            publishedFrom: new Date('2027-03-10'),
            publishedTo: new Date('2027-03-20'),
          }),
          ctx.db
        )
        assert(listing.ok)

        const result = await listingAdapter.updateListing(
          listing.data.id,
          { publishedTo: new Date('2027-03-01') },
          ctx.db
        )
        expect(result).toEqual({
          ok: false,
          err: 'invalid-publication-period',
        })
      }))

    // What Redigera annons sends on "Schemalägg" / "Publicera" (UTH-356): the
    // values must be stored as picked, read straight from the table rather than
    // from updateListing's own return value.
    it('stores a scheduled publication exactly as sent', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            status: ListingStatus.Draft,
            rentalRule: 'SCORED',
          }),
          ctx.db
        )
        assert(listing.ok)

        const result = await listingAdapter.updateListing(
          listing.data.id,
          {
            status: ListingStatus.Active,
            rentalRule: 'NON_SCORED',
            publishedFrom: new Date('2027-03-10'),
            publishedTo: new Date('2027-04-30'),
            tentativeAvailableFrom: new Date('2027-03-01'),
          },
          ctx.db
        )
        assert(result.ok)

        const row = await ctx
          .db('listing')
          .where({ Id: listing.data.id })
          .first()
        expect(row.Status).toBe(ListingStatus.Active)
        expect(row.RentalRule).toBe('NON_SCORED')
        expect(new Date(row.PublishedFrom).toISOString().slice(0, 10)).toBe(
          '2027-03-10'
        )
        expect(new Date(row.PublishedTo).toISOString().slice(0, 10)).toBe(
          '2027-04-30'
        )
        expect(
          new Date(row.TentativeAvailableFrom).toISOString().slice(0, 10)
        ).toBe('2027-03-01')
      }))

    it('stores publishedTo as null for "publish until further notice"', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            status: ListingStatus.Draft,
            publishedTo: new Date('2027-01-31'),
          }),
          ctx.db
        )
        assert(listing.ok)

        const result = await listingAdapter.updateListing(
          listing.data.id,
          {
            status: ListingStatus.Active,
            publishedFrom: new Date('2027-03-10'),
            publishedTo: null,
          },
          ctx.db
        )
        assert(result.ok)

        const row = await ctx
          .db('listing')
          .where({ Id: listing.data.id })
          .first()
        expect(row.Status).toBe(ListingStatus.Active)
        expect(row.PublishedTo).toBeNull()
      }))

    it('accepts publishedTo on the same day as publishedFrom', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build(),
          ctx.db
        )
        assert(listing.ok)

        const result = await listingAdapter.updateListing(
          listing.data.id,
          {
            publishedFrom: new Date('2027-03-10'),
            publishedTo: new Date('2027-03-10'),
          },
          ctx.db
        )
        expect(result.ok).toBe(true)
      }))

    it('does not check the period when the request sends no dates', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            publishedFrom: new Date('2027-03-10'),
            publishedTo: new Date('2027-03-01'),
          }),
          ctx.db
        )
        assert(listing.ok)

        const result = await listingAdapter.updateListing(
          listing.data.id,
          { rentalRule: 'NON_SCORED' },
          ctx.db
        )
        expect(result.ok).toBe(true)
      }))

    it('clears reviewedAt/reviewedBy when publishedTo changes without re-confirming the review', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            publishedTo: new Date('2027-01-31'),
          }),
          ctx.db
        )
        assert(listing.ok)

        const reviewed = await listingAdapter.updateListing(
          listing.data.id,
          {
            reviewedAt: new Date('2027-01-01'),
            reviewedBy: 'someone@mimer.se',
          },
          ctx.db
        )
        assert(reviewed.ok)
        expect(reviewed.data.reviewedAt).not.toBeNull()

        const result = await listingAdapter.updateListing(
          listing.data.id,
          { publishedTo: new Date('2027-02-28') },
          ctx.db
        )
        assert(result.ok)
        expect(result.data.reviewedAt).toBeNull()
        expect(result.data.reviewedBy).toBeNull()
      }))

    it('keeps reviewedAt/reviewedBy when publishedTo is sent but unchanged', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            publishedTo: new Date('2027-01-10'),
          }),
          ctx.db
        )
        assert(listing.ok)

        const reviewed = await listingAdapter.updateListing(
          listing.data.id,
          {
            reviewedAt: new Date('2027-01-01'),
            reviewedBy: 'someone@mimer.se',
          },
          ctx.db
        )
        assert(reviewed.ok)

        // Same calendar day, different time-of-day — should not count as a change.
        const result = await listingAdapter.updateListing(
          listing.data.id,
          { publishedTo: new Date('2027-01-10T08:00:00Z') },
          ctx.db
        )
        assert(result.ok)
        expect(result.data.reviewedAt).not.toBeNull()
        expect(result.data.reviewedBy).toEqual('someone@mimer.se')
      }))

    it('keeps the new reviewedAt/reviewedBy when the same request re-confirms the review alongside a date change', () =>
      withContext(async (ctx) => {
        const listing = await listingAdapter.createListing(
          factory.listingWithoutRentalObject.build({
            publishedTo: new Date('2027-01-10'),
          }),
          ctx.db
        )
        assert(listing.ok)

        const reviewed = await listingAdapter.updateListing(
          listing.data.id,
          {
            reviewedAt: new Date('2027-01-01'),
            reviewedBy: 'first@mimer.se',
          },
          ctx.db
        )
        assert(reviewed.ok)

        const result = await listingAdapter.updateListing(
          listing.data.id,
          {
            publishedTo: new Date('2027-03-01'),
            reviewedAt: new Date('2027-03-02'),
            reviewedBy: 'second@mimer.se',
          },
          ctx.db
        )
        assert(result.ok)
        expect(result.data.reviewedAt).toEqual(new Date('2027-03-02'))
        expect(result.data.reviewedBy).toEqual('second@mimer.se')
      }))

    // UTH-402: a scheduled listing is Active with publishedFrom in the future.
    // Avbryt schemaläggning sends status Draft, parsed the way the route does.
    describe('cancelling a scheduled publication (UTH-402)', () => {
      const DAY = 24 * 60 * 60 * 1000
      const daysFromNow = (days: number) => new Date(Date.now() + days * DAY)
      const cancel = () =>
        leasing.UpdateListingSchema.parse({ status: ListingStatus.Draft })

      it('sends a scheduled listing back to draft and clears publishedFrom', () =>
        withContext(async (ctx) => {
          const publishedTo = new Date('2099-06-30')
          const listing = await listingAdapter.createListing(
            factory.listingWithoutRentalObject.build({
              status: ListingStatus.Active,
              publishedFrom: daysFromNow(1),
              publishedTo,
            }),
            ctx.db
          )
          assert(listing.ok)

          const result = await listingAdapter.updateListing(
            listing.data.id,
            cancel(),
            ctx.db
          )
          assert(result.ok)
          expect(result.data.status).toBe(ListingStatus.Draft)

          const row = await ctx
            .db('listing')
            .where({ Id: listing.data.id })
            .first()
          expect(row.Status).toBe(ListingStatus.Draft)
          expect(row.PublishedFrom).toBeNull()
          expect(new Date(row.PublishedTo).toISOString().slice(0, 10)).toBe(
            '2099-06-30'
          )
        }))

      it('refuses to cancel a listing that is already live, leaving it as it was', () =>
        withContext(async (ctx) => {
          const publishedFrom = daysFromNow(-1)
          const listing = await listingAdapter.createListing(
            factory.listingWithoutRentalObject.build({
              status: ListingStatus.Active,
              publishedFrom,
              publishedTo: new Date('2099-06-30'),
            }),
            ctx.db
          )
          assert(listing.ok)

          const result = await listingAdapter.updateListing(
            listing.data.id,
            cancel(),
            ctx.db
          )
          expect(result).toEqual({ ok: false, err: 'listing-not-scheduled' })

          const row = await ctx
            .db('listing')
            .where({ Id: listing.data.id })
            .first()
          expect(row.Status).toBe(ListingStatus.Active)
          // datetime rounds milliseconds, so compare to the second.
          expect(Math.round(new Date(row.PublishedFrom).getTime() / 1000)).toBe(
            Math.round(publishedFrom.getTime() / 1000)
          )
        }))

      it('refuses to cancel a draft', () =>
        withContext(async (ctx) => {
          const listing = await listingAdapter.createListing(
            factory.listingWithoutRentalObject.build({
              status: ListingStatus.Draft,
              publishedFrom: undefined,
              publishedTo: undefined,
            }),
            ctx.db
          )
          assert(listing.ok)

          const result = await listingAdapter.updateListing(
            listing.data.id,
            cancel(),
            ctx.db
          )
          expect(result).toEqual({ ok: false, err: 'listing-not-scheduled' })
        }))

      it('cancels once: the second cancel finds nothing scheduled', () =>
        withContext(async (ctx) => {
          const listing = await listingAdapter.createListing(
            factory.listingWithoutRentalObject.build({
              status: ListingStatus.Active,
              publishedFrom: daysFromNow(1),
              publishedTo: new Date('2099-06-30'),
            }),
            ctx.db
          )
          assert(listing.ok)

          const first = await listingAdapter.updateListing(
            listing.data.id,
            cancel(),
            ctx.db
          )
          const second = await listingAdapter.updateListing(
            listing.data.id,
            cancel(),
            ctx.db
          )
          expect(first.ok).toBe(true)
          expect(second).toEqual({ ok: false, err: 'listing-not-scheduled' })
        }))

      it('refuses to clear publishedFrom on an Active listing', () =>
        withContext(async (ctx) => {
          const listing = await listingAdapter.createListing(
            factory.listingWithoutRentalObject.build({
              status: ListingStatus.Active,
              publishedFrom: daysFromNow(1),
              publishedTo: new Date('2099-06-30'),
            }),
            ctx.db
          )
          assert(listing.ok)

          const result = await listingAdapter.updateListing(
            listing.data.id,
            { publishedFrom: null },
            ctx.db
          )
          expect(result).toEqual({
            ok: false,
            err: 'published-from-required',
          })
        }))

      it('refuses to publish a draft without a publishedFrom', () =>
        withContext(async (ctx) => {
          const listing = await listingAdapter.createListing(
            factory.listingWithoutRentalObject.build({
              status: ListingStatus.Draft,
              publishedFrom: undefined,
              publishedTo: undefined,
            }),
            ctx.db
          )
          assert(listing.ok)

          const result = await listingAdapter.updateListing(
            listing.data.id,
            { status: ListingStatus.Active },
            ctx.db
          )
          expect(result).toEqual({
            ok: false,
            err: 'published-from-required',
          })
        }))

      // The rule is decided in the UPDATE, not only on the row as first read:
      // a draft published by someone else in between keeps its date.
      it('refuses to clear publishedFrom when the row was published since it was read', () =>
        withContext(async (ctx) => {
          // Arrange
          const listing = await listingAdapter.createListing(
            factory.listingWithoutRentalObject.build({
              status: ListingStatus.Draft,
              publishedFrom: daysFromNow(3),
              publishedTo: undefined,
            }),
            ctx.db
          )
          assert(listing.ok)
          // A connection whose first read returns the row as it was (Draft)
          // and publishes it before the adapter writes. updateListing only
          // calls the connection as a table function, so the cast is safe.
          let reads = 0
          const racingDb = ((table: string) => {
            const query = ctx.db(table)
            if (reads++ === 0) {
              const realFirst = query.first.bind(query)
              Object.assign(query, {
                first: async () => {
                  const row = await realFirst()
                  await ctx
                    .db('listing')
                    .where({ Id: listing.data.id })
                    .update({ Status: ListingStatus.Active })
                  return row
                },
              })
            }
            return query
          }) as unknown as typeof ctx.db

          // Act
          const result = await listingAdapter.updateListing(
            listing.data.id,
            { publishedFrom: null },
            racingDb
          )

          // Assert
          expect(result).toEqual({
            ok: false,
            err: 'published-from-required',
          })
          const row = await ctx
            .db('listing')
            .where({ Id: listing.data.id })
            .first()
          expect(row.PublishedFrom).not.toBeNull()
        }))

      // guard: a draft has no publication to protect.
      it('still lets a draft clear its publishedFrom', () =>
        withContext(async (ctx) => {
          const listing = await listingAdapter.createListing(
            factory.listingWithoutRentalObject.build({
              status: ListingStatus.Draft,
              publishedFrom: daysFromNow(3),
              publishedTo: undefined,
            }),
            ctx.db
          )
          assert(listing.ok)

          const result = await listingAdapter.updateListing(
            listing.data.id,
            { publishedFrom: null },
            ctx.db
          )
          assert(result.ok)

          const row = await ctx
            .db('listing')
            .where({ Id: listing.data.id })
            .first()
          expect(row.Status).toBe(ListingStatus.Draft)
          expect(row.PublishedFrom).toBeNull()
        }))

      // guard: "ändra datum" on a scheduled listing keeps working.
      it('moves a scheduled listing to another future date', () =>
        withContext(async (ctx) => {
          const listing = await listingAdapter.createListing(
            factory.listingWithoutRentalObject.build({
              status: ListingStatus.Active,
              publishedFrom: daysFromNow(1),
              publishedTo: new Date('2099-06-30'),
            }),
            ctx.db
          )
          assert(listing.ok)
          const dayAfterTomorrow = daysFromNow(2)

          const result = await listingAdapter.updateListing(
            listing.data.id,
            { status: ListingStatus.Active, publishedFrom: dayAfterTomorrow },
            ctx.db
          )
          assert(result.ok)

          const row = await ctx
            .db('listing')
            .where({ Id: listing.data.id })
            .first()
          expect(row.Status).toBe(ListingStatus.Active)
          expect(new Date(row.PublishedFrom).toISOString().slice(0, 10)).toBe(
            dayAfterTomorrow.toISOString().slice(0, 10)
          )
        }))
    })
  })
})
