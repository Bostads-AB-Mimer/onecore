import { logger } from '@onecore/utilities'
import {
  Applicant,
  ApplicantStatus,
  ListingStatus,
  GetListingsWithApplicantsFilterParams,
  OfferStatus,
  leasing,
} from '@onecore/types'
import { RequestError } from 'tedious'
import { Knex } from 'knex'
import { match } from 'ts-pattern'

import { ListingWithoutRentalObject } from '../../../common/types'
import { db } from './db'
import { AdapterResult, DbApplicant, DbListing } from './types'

function transformFromDbListing(row: DbListing): ListingWithoutRentalObject {
  return {
    id: row.Id,
    rentalObjectCode: row.RentalObjectCode,
    publishedFrom: row.PublishedFrom ?? undefined,
    publishedTo: row.PublishedTo ?? undefined,
    status: row.Status,
    applicants: undefined,
    rentalRule: row.RentalRule,
    listingCategory: row.ListingCategory,
    reviewedAt: row.ReviewedAt ?? null,
    reviewedBy: row.ReviewedBy ?? null,
    tentativeAvailableFrom: row.TentativeAvailableFrom ?? null,
  }
}

function transformDbApplicant(row: DbApplicant): Applicant {
  return {
    id: row.Id,
    name: row.Name,
    nationalRegistrationNumber: row.NationalRegistrationNumber,
    contactCode: row.ContactCode,
    applicationDate: row.ApplicationDate,
    applicationType: row.ApplicationType,
    status: row.Status,
    listingId: row.ListingId,
  }
}

// Select fragments shared by the listing read queries. Both expect the
// listing table to be aliased as `l`.
//
// Applicants are serialized to a JSON string by SQL Server (FOR JSON PATH)
// and parsed in transformDbListingWithApplicants.
const APPLICANTS_JSON_SELECT = `
  (
    SELECT a.*
    FROM applicant a
    WHERE a.ListingId = l.Id
    FOR JSON PATH
  ) as applicants
`

// listing_text_content has a unique index on RentalObjectCode, so this
// EXISTS is an index seek. CAST to bit so tedious returns a boolean.
const HAS_LISTING_TEXT_CONTENT_SELECT = `
  CAST(CASE WHEN EXISTS (
    SELECT 1
    FROM listing_text_content ltc
    WHERE ltc.RentalObjectCode = l.RentalObjectCode
  ) THEN 1 ELSE 0 END AS bit) as HasListingTextContent
`

type DbListingWithApplicants = DbListing & {
  applicants: string | null
  HasListingTextContent: boolean
}

function transformDbListingWithApplicants(
  row: DbListingWithApplicants
): ListingWithoutRentalObject {
  const applicants: Array<DbApplicant> = row.applicants
    ? JSON.parse(row.applicants)
    : []

  return {
    ...transformFromDbListing(row),
    applicants: applicants.map(transformDbApplicant).map((applicant) => ({
      ...applicant,
      // Dates inside the FOR JSON PATH payload arrive as strings
      applicationDate: new Date(applicant.applicationDate),
    })),
    hasListingTextContent: row.HasListingTextContent,
  }
}

const createListing = async (
  listingData: Omit<ListingWithoutRentalObject, 'id'>,
  dbConnection = db
): Promise<
  AdapterResult<
    ListingWithoutRentalObject,
    'conflict-active-listing' | 'unknown'
  >
> => {
  try {
    const insertedRow = await dbConnection<DbListing>('Listing')
      .insert({
        RentalObjectCode: listingData.rentalObjectCode,
        PublishedFrom: listingData.publishedFrom ?? null,
        PublishedTo: listingData.publishedTo ?? null,
        Status: listingData.status,
        RentalRule: listingData.rentalRule,
        ListingCategory: listingData.listingCategory,
        ReviewedAt: listingData.reviewedAt ?? null,
        ReviewedBy: listingData.reviewedBy ?? null,
        TentativeAvailableFrom: listingData.tentativeAvailableFrom ?? null,
      })
      .returning('*')

    return { ok: true, data: transformFromDbListing(insertedRow[0]) }
  } catch (err) {
    if (err instanceof RequestError) {
      if (err.message.includes('unique_rental_object_code_status')) {
        logger.info(
          {
            RentalObjectCode: listingData.rentalObjectCode,
            Status: listingData.status,
          },
          'listingAdapter.createListing - can not insert duplicate active listing'
        )
        return { ok: false, err: 'conflict-active-listing' }
      }

      logger.error(
        {
          RentalObjectCode: listingData.rentalObjectCode,
          err,
        },
        'listingAdapter.createListing'
      )
    }

    return { ok: false, err: 'unknown' }
  }
}

const createMultipleListings = async (
  listingsData: Array<Omit<ListingWithoutRentalObject, 'id'>>,
  dbConnection = db
): Promise<
  AdapterResult<
    Array<ListingWithoutRentalObject>,
    'partial-failure' | 'unknown'
  >
> => {
  if (listingsData.length === 0) {
    return { ok: true, data: [] }
  }

  try {
    const insertData = listingsData.map((listingData) => ({
      RentalObjectCode: listingData.rentalObjectCode,
      PublishedFrom: listingData.publishedFrom ?? null,
      PublishedTo: listingData.publishedTo ?? null,
      Status: listingData.status,
      RentalRule: listingData.rentalRule,
      ListingCategory: listingData.listingCategory,
      ReviewedAt: listingData.reviewedAt ?? null,
      ReviewedBy: listingData.reviewedBy ?? null,
      TentativeAvailableFrom: listingData.tentativeAvailableFrom ?? null,
    }))

    const insertedRows = await dbConnection<DbListing>('Listing')
      .insert(insertData)
      .returning('*')

    const createdListings = insertedRows.map(transformFromDbListing)

    logger.info(
      { count: createdListings.length },
      'listingAdapter.createMultipleListings - successfully created listings'
    )

    return { ok: true, data: createdListings }
  } catch (err) {
    if (err instanceof RequestError) {
      if (err.message.includes('unique_rental_object_code_status')) {
        logger.info(
          { count: listingsData.length },
          'listingAdapter.createMultipleListings - conflict with unique constraint, falling back to individual creation'
        )

        // Fallback to individual creation to handle conflicts gracefully
        const results = await Promise.allSettled(
          listingsData.map((listingData) =>
            createListing(listingData, dbConnection)
          )
        )

        const successfulListings: ListingWithoutRentalObject[] = []
        let hasFailures = false

        results.forEach((result, index) => {
          if (result.status === 'fulfilled' && result.value.ok) {
            successfulListings.push(result.value.data)
          } else {
            hasFailures = true
            const rentalObjectCode =
              listingsData[index]?.rentalObjectCode || 'unknown'
            logger.info(
              { RentalObjectCode: rentalObjectCode },
              'listingAdapter.createMultipleListings - failed to create individual listing'
            )
          }
        })

        if (successfulListings.length === 0) {
          return { ok: false, err: 'unknown' }
        }

        return hasFailures
          ? { ok: false, err: 'partial-failure' }
          : { ok: true, data: successfulListings }
      }

      logger.error(
        { count: listingsData.length, err },
        'listingAdapter.createMultipleListings'
      )
    }

    return { ok: false, err: 'unknown' }
  }
}

/**
 * Checks if an active listing already exists based on unique criteria.
 *
 * @param {string} rentalObjectCode - The rental object code of the active listing (originally from xpand)
 * @returns {Promise<ListingWithoutRentalObject>} - Promise that resolves to the existing listing if it exists.
 */
const getActiveListingByRentalObjectCode = async (
  rentalObjectCode: string,
  dbConnection = db
): Promise<ListingWithoutRentalObject | undefined> => {
  const listing = await dbConnection<DbListing>('Listing')
    .where({
      RentalObjectCode: rentalObjectCode,
      Status: ListingStatus.Active,
    })
    .first()

  if (listing == undefined) {
    return undefined
  }
  return transformFromDbListing(listing)
}

const getListingById = async (
  listingId: number,
  dbConnection = db
): Promise<ListingWithoutRentalObject | undefined> => {
  logger.info({ listingId }, `Getting listing ${listingId} from leasing DB`)
  const result = await dbConnection
    .from('listing AS l')
    .select<DbListingWithApplicants>(
      'l.*',
      db.raw(APPLICANTS_JSON_SELECT),
      db.raw(HAS_LISTING_TEXT_CONTENT_SELECT)
    )
    .where('l.Id', listingId)
    .first()

  if (!result) {
    logger.info(
      { listingId },
      'Getting listing from leasing DB complete - listing not found'
    )
    return undefined
  }

  logger.info({ listingId }, 'Getting listing from leasing DB complete')

  return transformDbListingWithApplicants(result)
}

/**
 * Gets an applicant by id
 *
 * @param {number} applicantId - The ID of the applicant.
 * @returns {Promise<Applicant | undefined>} - Returns the applicant.
 */
const getApplicantById = async (
  applicantId: number,
  dbConnection = db
): Promise<Applicant | undefined> => {
  logger.info({ applicantId }, 'Getting applicant from leasing DB')
  const applicant = await dbConnection<DbApplicant>('Applicant')
    .where({
      Id: applicantId,
    })
    .first()

  if (applicant == undefined) {
    logger.info(
      { applicantId },
      'Getting applicant from leasing DB complete - applicant not found'
    )
    return undefined
  }

  logger.info({ applicantId }, 'Getting applicant from leasing DB complete')

  return transformDbApplicant(applicant)
}

const createApplication = async (
  applicationData: Omit<Applicant, 'id'>,
  dbConnection = db
) => {
  logger.info(
    { contactCode: applicationData.contactCode },
    'Creating application in listing DB'
  )

  const insertedRow = await dbConnection('applicant')
    .insert({
      // TODO UTH-386: stop copying Name/NationalRegistrationNumber from Xpand;
      // resolve them at read time from ContactCode instead.
      Name: applicationData.name,
      NationalRegistrationNumber: applicationData.nationalRegistrationNumber,
      ContactCode: applicationData.contactCode,
      ApplicationDate: applicationData.applicationDate,
      ApplicationType: applicationData.applicationType,
      Status: applicationData.status,
      ListingId: applicationData.listingId,
    })
    .returning('*')

  logger.info(
    { contactCode: applicationData.contactCode },
    'Creating application in listing DB complete'
  )
  return transformDbApplicant(insertedRow[0])
}

const updateApplicantStatus = async (
  dbConnection: Knex,
  params: {
    applicantId: number
    status: ApplicantStatus
    applicationType?: string
  }
): Promise<AdapterResult<null, 'no-update' | 'unknown'>> => {
  try {
    const query = await dbConnection('applicant')
      .where('Id', params.applicantId)
      .update({
        Status: params.status,
        ApplicationType: dbConnection.raw('COALESCE(?, "ApplicationType")', [
          params.applicationType ?? null,
        ]),
      })
    if (!query) {
      return { ok: false, err: 'no-update' }
    }

    return { ok: true, data: null }
  } catch (_error) {
    return { ok: false, err: 'unknown' }
  }
}

type GetListingsParams = {
  listingCategory?: 'PARKING_SPACE' | 'APARTMENT' | 'STORAGE'
  published?: boolean
  rentalRule?: 'SCORED' | 'NON_SCORED'
  rentalObjectCode?: string
}

const getListings = async (
  params: GetListingsParams = {},
  dbConnection = db
): Promise<AdapterResult<Array<ListingWithoutRentalObject>, 'unknown'>> => {
  try {
    const now = new Date()

    const listings = await dbConnection('listing').where((builder) => {
      if (params.published) {
        builder
          .where('Status', '=', ListingStatus.Active)
          .andWhere('PublishedFrom', '<=', now)
          .andWhere(function () {
            this.whereNull('PublishedTo').orWhere('PublishedTo', '>=', now)
          })
      }
      if (params.rentalRule) {
        builder.andWhere('RentalRule', '=', params.rentalRule)
      }
      if (params.listingCategory) {
        builder.andWhere('ListingCategory', '=', params.listingCategory)
      }
      if (params.rentalObjectCode) {
        builder.andWhere('RentalObjectCode', '=', params.rentalObjectCode)
      }
    })

    return { ok: true, data: listings.map(transformFromDbListing) }
  } catch (err) {
    logger.error(err, 'listingAdapter.getListings')
    return { ok: false, err: 'unknown' }
  }
}

const getListingsWithApplicants = async (
  db: Knex,
  opts?: GetListingsWithApplicantsFilterParams
): Promise<AdapterResult<Array<ListingWithoutRentalObject>, 'unknown'>> => {
  try {
    const whereClause = match(opts?.by)
      .with({ type: 'published' }, () =>
        db.raw('WHERE l.Status = ?', [ListingStatus.Active])
      )
      .with({ type: 'historical' }, () =>
        db.raw(`WHERE l.Status = ? OR l.Status = ?`, [
          ListingStatus.Assigned,
          ListingStatus.Closed,
        ])
      )
      .with({ type: 'ready-for-offer' }, () =>
        db.raw(
          `WHERE l.Status = ?
          AND EXISTS (
            SELECT 1
            FROM applicant a
            WHERE a.ListingId = l.Id
          )
          AND NOT EXISTS (
            SELECT 1
            FROM offer o
            WHERE o.ListingId = l.Id
          )
          `,
          [ListingStatus.Expired]
        )
      )
      .with({ type: 'offered' }, () =>
        db.raw(
          `WHERE l.Status = ?
          AND EXISTS (
            SELECT 1
            FROM offer o
            WHERE o.ListingId = l.Id
            AND o.Status = ?
          )`,
          [ListingStatus.Expired, OfferStatus.Active]
        )
      )
      .with({ type: 'closed' }, () =>
        db.raw(`WHERE l.Status = ?`, [ListingStatus.Closed])
      )
      .otherwise(() => db.raw('WHERE 1=1'))

    const rows = await db.raw<Array<DbListingWithApplicants>>(
      `
        SELECT l.*,
        ${APPLICANTS_JSON_SELECT},
        ${HAS_LISTING_TEXT_CONTENT_SELECT}
        FROM listing l
        ${whereClause}
      `
    )

    return { ok: true, data: rows.map(transformDbListingWithApplicants) }
  } catch (err) {
    logger.error(err, 'listingAdapter.getListingsWithApplicants')
    return { ok: false, err: 'unknown' }
  }
}

/**
 * Gets all applicants by contact code
 *
 * @param {string} contactCode - The applicants contact code
 * @returns {Promise<Applicant | undefined>} - Returns the applicants.
 */

const getApplicantsByContactCode = async (
  contactCode: string,
  dbConnection = db
) => {
  const result = await dbConnection('Applicant')
    .where({ ContactCode: contactCode })
    .select<Array<DbApplicant>>('*')

  return result.map(transformDbApplicant)
}

/**
 * Gets an applicant by contact code and rental object code
 *
 * @param {string} contactCode - The applicants contact code.
 * @param {string} listingId - The id of the listing that the applicant belongs to.
 * @returns {Promise<Applicant | undefined>} - Returns the applicant.
 */
const getApplicantByContactCodeAndListingId = async (
  contactCode: string,
  listingId: number,
  dbConnection = db
) => {
  const result = await dbConnection<DbApplicant>('Applicant')
    .where({
      ContactCode: contactCode,
      ListingId: listingId,
    })
    .first()

  if (result == undefined) return undefined

  return transformDbApplicant(result)
}

/**
 * Checks if an applicant has a applied for a listing
 *
 * @param {string} contactCode - The applicants contact code.
 * @param {number} listingId - The ID of the listing the applicant belongs to.
 * @returns {Promise<boolean>} - Returns true if applicant belongs to listing, false if not.
 */
const applicationExists = async (
  contactCode: string,
  listingId: number,
  dbConnection = db
) => {
  const result = await dbConnection<DbApplicant>('applicant')
    .where({
      ContactCode: contactCode,
      ListingId: listingId,
    })
    .first()

  if (!result) {
    return false
  }

  return true
}

const OPEN_LISTING_STATUSES = [
  ListingStatus.Draft,
  ListingStatus.Active,
  ListingStatus.Expired,
]

/** Open listing plus closed rounds since the caller's cut-off, per code; a null
 * cut-off counts every closed round. One query, grouped here; every code answered. */
// Rental rule is deliberately ignored: a closed poängfritt round is a failed attempt too.
const getListingSummariesByRentalObjectCodes = async (
  params: leasing.GetListingSummariesRequest,
  dbConnection = db
): Promise<
  AdapterResult<Array<leasing.RentalObjectListingSummary>, 'unknown'>
> => {
  const sinceByCode = new Map(
    params.rentalObjects.map((o) => [o.rentalObjectCode, o.listingHistorySince])
  )
  const codes = [...sinceByCode.keys()]
  if (codes.length === 0) return { ok: true, data: [] }

  try {
    const rows = await dbConnection<DbListing>('listing')
      .whereRaw('RentalObjectCode IN (SELECT value FROM OPENJSON(?))', [
        JSON.stringify(codes),
      ])
      .andWhere('ListingCategory', params.listingCategory)
      .select('*')

    const byCode = new Map<string, DbListing[]>(codes.map((c) => [c, []]))
    for (const row of rows) byCode.get(row.RentalObjectCode)?.push(row)

    const data = codes.map((rentalObjectCode) => {
      const history = byCode.get(rentalObjectCode) ?? []
      const since = sinceByCode.get(rentalObjectCode) ?? null
      const current = history.find((l) =>
        OPEN_LISTING_STATUSES.includes(l.Status)
      )
      const closedListingsSinceLastLease = history.filter(
        (l) =>
          l.Status === ListingStatus.Closed &&
          (since === null ||
            (l.PublishedFrom != null && l.PublishedFrom > since))
      ).length

      return {
        rentalObjectCode,
        currentListing: current ? transformFromDbListing(current) : null,
        closedListingsSinceLastLease,
      }
    })

    return { ok: true, data }
  } catch (err) {
    logger.error(err, 'listingAdapter.getListingSummariesByRentalObjectCodes')
    return { ok: false, err: 'unknown' }
  }
}

const getExpiredListings = async (dbConnection = db) => {
  const currentDate = new Date()
  const listings = await dbConnection('listing')
    .where('PublishedTo', '<', currentDate)
    .andWhere('Status', '=', ListingStatus.Active)
  return listings
}

const getExpiredListingsWithNoOffers = async (): Promise<
  AdapterResult<Array<ListingWithoutRentalObject>, 'unknown'>
> => {
  const dbListings = await db('listing')
    .leftJoin('offer', 'offer.ListingId', 'listing.Id')
    .whereNull('offer.ListingId')
    .where('listing.Status', '=', ListingStatus.Expired)

  const listings = dbListings.map((dbListing) => {
    const listing = transformFromDbListing(dbListing)
    // Manual transformations because colliding column names due to left join
    listing.id = dbListing.Id[0]
    listing.status = dbListing.Status[0]

    return listing
  })

  return { ok: true, data: listings }
}

const updateListingStatuses = async (
  listingIds: number[],
  status: ListingStatus,
  dbConnection: Knex = db
): Promise<AdapterResult<null, 'no-update' | 'unknown'>> => {
  try {
    const query = await dbConnection('listing')
      .whereIn('Id', listingIds)
      .update({ Status: status })

    if (!query) {
      return { ok: false, err: 'no-update' }
    }
    return { ok: true, data: null }
  } catch (err) {
    logger.error(err, 'listingAdapter.updateListingStatuses')
    return { ok: false, err: 'unknown' }
  }
}

// Compared by day, not exact instant — a stored date and an incoming one
// can both mean "this calendar day" but differ in time-of-day/timezone.
const toDayString = (date: Date | null | undefined): string | null =>
  date ? date.toISOString().slice(0, 10) : null

const updateListing = async (
  listingId: number,
  data: leasing.UpdateListing,
  dbConnection: Knex = db
): Promise<
  AdapterResult<
    ListingWithoutRentalObject,
    | 'not-found'
    | 'no-fields'
    | 'invalid-publication-period'
    | 'listing-not-scheduled'
    | 'published-from-required'
    | 'invalid-status-transition'
    | 'unknown'
  >
> => {
  try {
    const existing = await dbConnection<DbListing>('Listing')
      .where('Id', listingId)
      .first()

    if (!existing) {
      return { ok: false, err: 'not-found' }
    }

    // Activating is only safe from Draft (publishing) or Active itself
    // (editing an already-scheduled listing, see UTH-402's Schemalagda tab) —
    // anything else would reopen a Closed/Assigned/Expired listing, bringing
    // its old applicants and offers back with it. The UI never asks for this
    // (Redigera annons only opens for drafts), but the backend must refuse
    // it regardless of caller. Enforced below as part of the UPDATE's WHERE
    // clause, not as a check here, since checking existing.Status now and
    // writing later would leave a window for another request (an offer
    // acceptance, the expire-listings cron) to change the status in between.
    const activating = 'status' in data && data.status === ListingStatus.Active

    // Check the period the listing would end up with, so sending only one
    // of the dates is compared against the stored other one. Only when a
    // date is actually part of the request, so an unrelated update isn't
    // blocked by an older row that already had an inconsistent period.
    if ('publishedFrom' in data || 'publishedTo' in data) {
      const publishedFrom = toDayString(
        'publishedFrom' in data ? data.publishedFrom : existing.PublishedFrom
      )
      const publishedTo = toDayString(
        'publishedTo' in data ? data.publishedTo : existing.PublishedTo
      )
      if (publishedFrom && publishedTo && publishedTo < publishedFrom) {
        return { ok: false, err: 'invalid-publication-period' }
      }
    }

    // A published (Active) listing always has a publishedFrom — without one
    // it would be neither live nor scheduled. Only checked when the request
    // touches status or publishedFrom, like the period check above.
    if (
      data.status !== ListingStatus.Draft &&
      ('status' in data || 'publishedFrom' in data)
    ) {
      const status = data.status ?? existing.Status
      const publishedFrom =
        'publishedFrom' in data ? data.publishedFrom : existing.PublishedFrom
      if (status === ListingStatus.Active && !publishedFrom) {
        return { ok: false, err: 'published-from-required' }
      }
    }

    const updateFields: Partial<DbListing> = {}
    if ('publishedFrom' in data)
      updateFields.PublishedFrom = data.publishedFrom ?? null
    if ('publishedTo' in data)
      updateFields.PublishedTo = data.publishedTo ?? null
    if ('reviewedAt' in data) updateFields.ReviewedAt = data.reviewedAt ?? null
    if ('reviewedBy' in data) updateFields.ReviewedBy = data.reviewedBy ?? null
    if ('tentativeAvailableFrom' in data)
      updateFields.TentativeAvailableFrom = data.tentativeAvailableFrom ?? null
    if ('rentalRule' in data && data.rentalRule)
      updateFields.RentalRule = data.rentalRule
    if ('status' in data && data.status) updateFields.Status = data.status

    // A review only vouches for the date it was given alongside. If this
    // request changes publishedTo and doesn't also re-confirm the review
    // itself, the old review no longer applies.
    const datesChanged =
      'publishedTo' in data &&
      toDayString(data.publishedTo) !== toDayString(existing.PublishedTo)

    if (datesChanged && !('reviewedAt' in data) && existing.ReviewedAt) {
      updateFields.ReviewedAt = null
      updateFields.ReviewedBy = null
    }

    // knex throws on an empty .update({}) — a request with no recognized
    // fields is a client error, not a server error.
    if (Object.keys(updateFields).length === 0) {
      return { ok: false, err: 'no-fields' }
    }

    // Draft is only for cancelling a scheduled publication (UTH-402), which
    // also clears publishedFrom. Decided in the UPDATE itself, so a listing
    // that went live (or was cancelled) since the read above isn't touched.
    if (data.status === ListingStatus.Draft) {
      updateFields.PublishedFrom = null
      const cancelledRows = await dbConnection<DbListing>('Listing')
        .where('Id', listingId)
        .andWhere('Status', ListingStatus.Active)
        .andWhere('PublishedFrom', '>', new Date())
        .update(updateFields)
        .returning('*')

      if (cancelledRows.length === 0) {
        return { ok: false, err: 'listing-not-scheduled' }
      }

      return { ok: true, data: transformFromDbListing(cancelledRows[0]) }
    }

    // The publishedFrom rule above was checked against the row as read; the
    // row may have changed since (e.g. a colleague published it). Repeat the
    // rule in the UPDATE itself so no write can leave an Active listing
    // without a publishedFrom.
    const clearsPublishedFrom =
      'publishedFrom' in data && !data.publishedFrom && !('status' in data)
    const publishesWithStoredDate =
      data.status === ListingStatus.Active && !('publishedFrom' in data)

    const updatedRows = await dbConnection<DbListing>('Listing')
      .where('Id', listingId)
      .modify((query) => {
        if (clearsPublishedFrom) query.whereNot('Status', ListingStatus.Active)
        if (publishesWithStoredDate) query.whereNotNull('PublishedFrom')
        // Activating is only allowed from Draft or Active (see above).
        if (activating)
          query.whereIn('Status', [ListingStatus.Draft, ListingStatus.Active])
      })
      .update(updateFields)
      .returning('*')

    if (updatedRows.length === 0) {
      // The listing existed at the read above, so with a guard in place an
      // empty result means a guard refused the write. Only the error is
      // decided by this re-read, never the write, so it opens no race.
      const current = await dbConnection<DbListing>('Listing')
        .where('Id', listingId)
        .first()

      if (!current) return { ok: false, err: 'not-found' }

      return {
        ok: false,
        err:
          activating &&
          current.Status !== ListingStatus.Draft &&
          current.Status !== ListingStatus.Active
            ? 'invalid-status-transition'
            : 'published-from-required',
      }
    }

    return { ok: true, data: transformFromDbListing(updatedRows[0]) }
  } catch (err) {
    if (
      err instanceof RequestError &&
      err.message.includes('unique_rental_object_code_status')
    ) {
      logger.info(
        { listingId },
        'listingAdapter.updateListing - can not activate, conflicting active listing'
      )
      return { ok: false, err: 'invalid-status-transition' }
    }

    logger.error({ err }, 'listingAdapter.updateListing')
    return { ok: false, err: 'unknown' }
  }
}

const deleteListing = async (
  listingId: number,
  dbConnection = db
): Promise<AdapterResult<null, 'unknown' | 'conflict'>> => {
  try {
    await dbConnection('listing').delete().where('Id', listingId)
    return { ok: true, data: null }
  } catch (err) {
    logger.error(err, 'listingAdapter.deleteListing')
    if (err instanceof RequestError) {
      if (err.message.includes('constraint')) {
        return { ok: false, err: 'conflict' }
      }
    }

    return { ok: false, err: 'unknown' }
  }
}

export {
  createListing,
  createMultipleListings,
  createApplication,
  getListingById,
  getActiveListingByRentalObjectCode,
  getExpiredListingsWithNoOffers,
  getListings,
  getListingsWithApplicants,
  getListingSummariesByRentalObjectCodes,
  getApplicantById,
  getApplicantsByContactCode,
  getApplicantByContactCodeAndListingId,
  applicationExists,
  updateApplicantStatus,
  getExpiredListings,
  updateListingStatuses,
  updateListing,
  deleteListing,
}
