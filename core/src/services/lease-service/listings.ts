/*
 * Self-contained service, ready to be extracted into a microservice if appropriate.
 *
 * All adapters such as database clients etc. should go into subfolders of the service,
 * not in a general top-level adapter folder to avoid service interdependencies (but of
 * course, there are always exceptions).
 */
import KoaRouter from '@koa/router'
import {
  generateRouteMetadata,
  logger,
  makeSuccessResponseBody,
} from '@onecore/utilities'
import {
  ApplicantStatus,
  CreateHousingNoteOfInterestErrorCodes,
  DetailedApplicant,
  GetActiveOfferByListingIdErrorCodes,
  Listing,
  ListingStatus,
  UpdateListingErrorCodes,
  leasing,
} from '@onecore/types'
import { z } from 'zod'

import * as leasingAdapter from '../../adapters/leasing-adapter'
import * as internalParkingSpaceProcesses from '../../processes/parkingspaces/internal'
import * as housingNoteOfInterest from '../../processes/housing/create-note-of-interest'
import { parseRequestBody } from '../../middlewares/parse-request-body'
import {
  getRentalObjectForListing,
  getRentalObjectsForListings,
  withRentalObjects,
} from './helpers/listing-rental-objects'
import { ProcessStatus } from '../../common/types'

export const routes = (router: KoaRouter) => {
  /**
   * @swagger
   * /listings:
   *   get:
   *     summary: Get listings
   *     tags:
   *       - Lease service
   *     description: Retrieves a list of listings.
   *     parameters:
   *       - in: query
   *         name: listingCategory
   *         required: false
   *         schema:
   *           type: string
   *         description: The listing category, either PARKING_SPACE, APARTMENT or STORAGE.
   *       - in: query
   *         name: published
   *         required: false
   *         schema:
   *           type: boolean
   *         description: true for published listings, false for unpublished listings.
   *       - in: query
   *         name: rentalRule
   *         required: false
   *         schema:
   *           type: string
   *         description: The rental rule for the listings, either SCORED or NON_SCORED.
   *       - in: query
   *         name: validToRentForContactCode
   *         required: false
   *         schema:
   *           type: string
   *         description: A contact code to filter out listings that are not valid to rent for the contact.
   *       - in: query
   *         name: rentalObjectCode
   *         required: false
   *         schema:
   *           type: string
   *         description: A Rental Object Code to filter the listings.
   *     responses:
   *       '200':
   *         description: Successful response with the requested list of listings.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *     security:
   *       - bearerAuth: []
   */
  router.get('/listings', async (ctx) => {
    try {
      const metadata = generateRouteMetadata(ctx)

      const querySchema = z.object({
        listingCategory: z
          .enum(['PARKING_SPACE', 'APARTMENT', 'STORAGE'])
          .optional(),
        published: z
          .enum(['true', 'false'])
          .optional()
          .transform((value) => (value ? value === 'true' : undefined)),
        rentalRule: z.enum(['SCORED', 'NON_SCORED']).optional(),
        validToRentForContactCode: z.string().optional(),
        rentalObjectCode: z.string().optional(),
      })
      const query = querySchema.safeParse(ctx.query)

      logger.debug({ query }, 'Parsed query parameters for GET /listings')

      const result = await leasingAdapter.getListings({
        listingCategory: query.data?.listingCategory,
        published: query.data?.published,
        rentalRule: query.data?.rentalRule,
        rentalObjectCode: query.data?.rentalObjectCode,
      })

      if (!result.ok) {
        ctx.status = 500
        ctx.body = { error: 'Error getting listings from leasing', ...metadata }
        return
      }

      const rentalObjectsResult = await getRentalObjectsForListings(result.data)
      if (!rentalObjectsResult.ok) {
        ctx.status = 500
        ctx.body = {
          error: 'Error getting rental objects for listings',
          ...metadata,
        }
        return
      }

      //TODO flytta til leasing när adaptern flyttats från property-mgmt
      const listingsWithRentalObjects: Listing[] = withRentalObjects(
        result.data,
        rentalObjectsResult.data
      )

      logger.info(
        {
          numberOfListings: listingsWithRentalObjects.length,
        },
        'Listings Retrieved from Leasing GET /listings'
      )

      if (!query.data?.validToRentForContactCode) {
        ctx.status = 200
        ctx.body = { content: listingsWithRentalObjects, ...metadata }
      } else {
        //filter listings on validToRentForContactCode
        const tenantResult = await leasingAdapter.getTenantByContactCode(
          query.data.validToRentForContactCode
        )

        const leaseAreaCodes = new Set<string>()
        // A tenant who has given notice on their only housing contract (no
        // upcoming one) may not rent a scored parking space, so they only see
        // NON_SCORED listings.
        if (tenantResult.ok) {
          if (!tenantResult.data.isAboutToLeave) {
            const current =
              tenantResult.data.currentHousingContract?.residentialArea?.code
            const upcoming =
              tenantResult.data.upcomingHousingContract?.residentialArea?.code
            if (current) leaseAreaCodes.add(current)
            if (upcoming) leaseAreaCodes.add(upcoming)
          }
        } else if (
          tenantResult.err !== 'contact-not-tenant' &&
          tenantResult.err !== 'no-valid-housing-contract'
        ) {
          // contact-not-found shouldn't happen for an authenticated contact, so
          // log it alongside any genuinely unexpected errors.
          logger.error(
            {
              err: tenantResult.err,
              contactCode: query.data.validToRentForContactCode,
            },
            'Unexpected error from getTenantByContactCode in /listings; falling back to NON_SCORED-only'
          )
        }
        // Any error path leaves leaseAreaCodes empty so the contact still sees
        // NON_SCORED listings. Expected soft-fail cases (contact-not-tenant /
        // no-valid-housing-contract — e.g. parking-only contacts) are silent;
        // unexpected errors are logged above.

        const listings = listingsWithRentalObjects.filter((listing) => {
          // The area rule below is for parking spaces only; apartments are unfiltered
          if (listing.listingCategory !== 'PARKING_SPACE') return true
          return (
            listing.rentalRule == 'NON_SCORED' || //all NON_SCORED will be included
            (listing.rentalRule == 'SCORED' &&
              listing.rentalObject.residentialAreaCode &&
              leaseAreaCodes.has(listing.rentalObject.residentialAreaCode)) // SCORED visible only if contact has a housing contract in that area
          )
        })

        logger.debug(
          {
            numberOfListings: listings.length,
            contactCode: query.data?.validToRentForContactCode,
          },
          'Listings filtered on contact GET /listings'
        )

        ctx.status = 200
        ctx.body = { content: listings, ...metadata }
      }
    } catch (error) {
      logger.error(error, 'Error fetching listings with rental objects')
      ctx.status = 500
    }
  })

  /**
   * @swagger
   * /listings:
   *   post:
   *     summary: Create a draft listing
   *     tags:
   *       - Lease service
   *     description: Creates a new Draft listing for an apartment rental object, ready to be edited and reviewed before publishing.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [rentalObjectCode, listingCategory]
   *             properties:
   *               rentalObjectCode:
   *                 type: string
   *               listingCategory:
   *                 type: string
   *                 enum: [APARTMENT]
   *     responses:
   *       '201':
   *         description: Listing created successfully.
   *       '409':
   *         description: An active listing already exists for this rental object.
   *       '500':
   *         description: Internal server error.
   *     security:
   *       - bearerAuth: []
   */
  router.post(
    '/listings',
    // Apartment-only: the hardcoded rentalRule below is a placeholder
    // pending real derivation logic for apartments (see comment on it).
    // Parking spaces and storage already get theirs from elsewhere (see
    // internal-portal's useRentalRules) and would silently get the wrong
    // value — SCORED — if this endpoint accepted them too.
    parseRequestBody(
      z.object({
        rentalObjectCode: z.string(),
        listingCategory: z.literal('APARTMENT'),
      })
    ),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const body = ctx.request.body as {
        rentalObjectCode: string
        listingCategory: 'APARTMENT'
      }

      const result = await leasingAdapter.createNewListing({
        rentalObjectCode: body.rentalObjectCode,
        listingCategory: body.listingCategory,
        status: ListingStatus.Draft,
        // No rentalRule derivation rule exists for apartments yet, so this
        // is a placeholder default pending that design.
        rentalRule: 'SCORED',
      })

      if (!result.ok) {
        if (result.err === 'conflict') {
          ctx.status = 409
          ctx.body = {
            error: 'Active listing already exists for this rental object',
            ...metadata,
          }
          return
        }

        ctx.status = 500
        ctx.body = { error: 'Failed to create listing', ...metadata }
        return
      }

      ctx.status = 201
      ctx.body = { content: result.data, ...metadata }
    }
  )

  /**
   * @swagger
   * /listings/{listingId}:
   *   delete:
   *     summary: Delete a Listing by ID
   *     description: Deletes a listing by it's ID.
   *     tags:
   *       - Lease service
   *     parameters:
   *       - in: path
   *         name: listingId
   *         required: true
   *         schema:
   *           type: number
   *         description: ID of the listing to delete.
   *     responses:
   *       '200':
   *         description: Successfully deleted listing.
   *       '409':
   *         description: Conflict.
   *       '500':
   *         description: Internal server error.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   description: The error message.
   */
  router.delete('/listings/:listingId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const result = await leasingAdapter.deleteListing(
      Number(ctx.params.listingId)
    )

    if (!result.ok) {
      if (result.err.tag === 'conflict') {
        ctx.status = 409
        ctx.body = { reason: result.err, ...metadata }
        return
      }

      ctx.status = 500
      ctx.body = { error: result.err, ...metadata }
      return
    }

    ctx.status = 200
    ctx.body = { ...metadata }
  })

  /**
   * @swagger
   * /listings/{listingId}/status:
   *   put:
   *     summary: Update a listings status by ID
   *     description: Updates a listing status by it's ID.
   *     tags:
   *       - Lease service
   *     parameters:
   *       - in: path
   *         name: listingId
   *         required: true
   *         schema:
   *           type: number
   *         description: ID of the listing to delete.
   *     requestBody:
   *       required: true
   *       content:
   *          application/json:
   *             schema:
   *               type: object
   *       properties:
   *         status:
   *           type: number
   *           description: The listing status.
   *     responses:
   *       '200':
   *         description: Successfully updated listing.
   *       '404':
   *         description: Listing not found.
   *       '500':
   *         description: Internal server error.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   description: The error message.
   */
  router.put('/listings/:listingId/status', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    //1. Close listing
    const result = await leasingAdapter.updateListingStatus(
      Number(ctx.params.listingId),
      ctx.request.body.status
    )

    if (!result.ok) {
      ctx.status = result.statusCode ?? 500
      ctx.body = { ...metadata, error: result.err }
      return
    }

    if (ctx.request.body.status == ListingStatus.Closed) {
      //2. Remove any active applications
      const applicantsResult =
        await leasingAdapter.getDetailedApplicantsByListingId(
          Number(ctx.params.listingId)
        )

      if (!applicantsResult.ok) {
        ctx.status = applicantsResult.statusCode ?? 500
        ctx.body = { ...metadata, error: 'Listing not found' }
        return
      }

      if (applicantsResult.data) {
        applicantsResult.data.forEach(
          async (detailedApplicant: DetailedApplicant) => {
            if (detailedApplicant.status === ApplicantStatus.Active) {
              const responseData =
                await leasingAdapter.withdrawApplicantByManager(
                  detailedApplicant.id.toString()
                )
              if (!responseData.ok) {
                logger.error(
                  {
                    applicantId: detailedApplicant.id,
                    listingId: ctx.params.listingId,
                  },
                  'Error withdrawing applicant when closing listing'
                )
              }
            }
          }
        )
      }

      //3. Deny any open offers for the listing
      const offerResult = await leasingAdapter.getActiveOfferByListingId(
        Number.parseInt(ctx.params.listingId)
      )

      if (!offerResult.ok) {
        if (offerResult.err !== GetActiveOfferByListingIdErrorCodes.NotFound) {
          logger.error(
            { listingId: ctx.params.listingId, error: offerResult.err },
            'Error getting active offer by listing id when closing listing'
          )
          ctx.status = offerResult.statusCode ?? 500
          ctx.body = { error: 'Error getting active offer', ...metadata }
          return
        } else {
          logger.debug(
            { listingId: ctx.params.listingId, error: offerResult.err },
            'Open offer not found when closing listing'
          )
        }
      }

      if (offerResult.ok) {
        const closeOfferResult = await leasingAdapter.closeOfferByDeny(
          offerResult.data.id
        )

        if (!closeOfferResult.ok) {
          logger.error(
            { listingId: ctx.params.listingId, offerId: offerResult.data.id },
            'Error denying offer when closing listing'
          )
          ctx.status = closeOfferResult.statusCode ?? 500
          ctx.body = { error: 'Error denying offer', ...metadata }
          return
        }
      }
    }

    ctx.status = 200
    ctx.body = { ...metadata }
  })

  /**
   * @swagger
   * /listings/{listingId}:
   *   patch:
   *     summary: Update listing publish/review fields
   *     tags:
   *       - Lease service
   *     description: Partially updates a listing's publishedFrom, publishedTo, reviewedAt, reviewedBy, tentativeAvailableFrom, rentalRule and status fields.
   *     parameters:
   *       - in: path
   *         name: listingId
   *         required: true
   *         schema:
   *           type: number
   *         description: ID of the listing to update.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               publishedFrom:
   *                 type: string
   *                 format: date-time
   *                 nullable: true
   *               publishedTo:
   *                 type: string
   *                 format: date-time
   *                 nullable: true
   *               reviewedAt:
   *                 type: string
   *                 format: date-time
   *                 nullable: true
   *               reviewedBy:
   *                 type: string
   *                 nullable: true
   *               tentativeAvailableFrom:
   *                 type: string
   *                 format: date-time
   *                 nullable: true
   *               rentalRule:
   *                 type: string
   *                 enum: [SCORED, NON_SCORED]
   *               status:
   *                 type: number
   *                 enum: [1, 5]
   *                 description: 1 (Active) publishes; whether it's already live or merely scheduled is read off publishedFrom, not stored separately, and an Active listing must have a publishedFrom. 5 (Draft) cancels a scheduled publication (Active with publishedFrom in the future) and clears publishedFrom.
   *     responses:
   *       '200':
   *         description: Successfully updated listing.
   *       '400':
   *         description: No recognized fields present in the request body (no-fields), publishedTo is before publishedFrom (invalid-publication-period), or the listing would be Active without a publishedFrom (published-from-required).
   *       '404':
   *         description: Listing not found (not-found).
   *       '409':
   *         description: Status 5 (Draft) was sent but the listing is not scheduled — already live, already a draft or otherwise not Active (listing-not-scheduled).
   *       '500':
   *         description: Internal server error.
   *     security:
   *       - bearerAuth: []
   */
  router.patch(
    '/listings/:listingId',
    parseRequestBody(leasing.UpdateListingSchema),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      // Plain-digits check first — Number() alone would also accept hex
      // (0x10) and exponential (1e2) notation as "integers".
      const listingId = /^\d+$/.test(ctx.params.listingId)
        ? Number(ctx.params.listingId)
        : NaN
      if (!Number.isInteger(listingId)) {
        ctx.status = 400
        ctx.body = {
          error: UpdateListingErrorCodes.InvalidListingId,
          ...metadata,
        }
        return
      }

      const body = ctx.request.body as z.infer<
        typeof leasing.UpdateListingSchema
      >

      // reviewedBy always comes from the authenticated caller, never the
      // client-supplied value — otherwise any caller could claim to be
      // anyone. Only set when the request actually touches reviewedAt or
      // reviewedBy, so an unrelated field update doesn't overwrite an
      // existing review. The two always travel together once either is
      // touched, so a reviewedBy-only request can't leave a stale reviewedAt
      // behind (or vice versa).
      const update =
        'reviewedAt' in body || 'reviewedBy' in body
          ? {
              ...body,
              reviewedAt: body.reviewedAt ?? null,
              reviewedBy: body.reviewedAt
                ? ctx.state.user?.name ||
                  ctx.state.user?.preferred_username ||
                  ctx.state.user?.email ||
                  null
                : null,
            }
          : body

      const result = await leasingAdapter.updateListing(listingId, update)

      if (!result.ok) {
        ctx.status = result.statusCode ?? 500
        ctx.body = { ...metadata, error: result.err }
        return
      }

      ctx.status = 200
      ctx.body = { content: result.data, ...metadata }
    }
  )

  /**
   * @swagger
   * /listings/{listingId}/offers:
   *   post:
   *     summary: Create an offer for a listing
   *     tags:
   *       - Lease service
   *     description: Creates an offer for the specified listing.
   *     parameters:
   *       - in: path
   *         name: listingId
   *         required: true
   *         schema:
   *           type: string
   *         description: The ID of the listing to create an offer for.
   *     responses:
   *       '201':
   *         description: Offer creation successful.
   *       '404':
   *         description: No eligible applicant found for the listing.
   *       '500':
   *         description: Internal server error. Failed to create the offer.
   *     security:
   *       - bearerAuth: []
   */
  router.post('/listings/:listingId/offers', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const result =
      await internalParkingSpaceProcesses.createOfferForInternalParkingSpace(
        Number.parseInt(ctx.params.listingId)
      )

    if (result.processStatus === ProcessStatus.successful) {
      logger.info(result)
      ctx.status = 201
      ctx.body = { message: 'Offer created successfully', ...metadata }
      return
    }

    ctx.status = result.httpStatus
    ctx.body = { error: result.error, ...metadata }

    // Step 6: Communicate error to dev team and customer service
  })

  /**
   * @swagger
   * /listings/{listingId}/applicants:
   *   post:
   *     summary: Add a customer as an applicant on a live apartment listing
   *     tags:
   *       - Lease service
   *     description: |
   *       Staff add a customer to a published apartment listing as an Active,
   *       Additional applicant (intresseanmälan). The customer must be in the
   *       housing queue and their household must fit the apartment's room type.
   *       A withdrawn application is reactivated. Errors carry a code in `error`.
   *     parameters:
   *       - in: path
   *         name: listingId
   *         required: true
   *         schema:
   *           type: integer
   *         description: The ID of the apartment listing.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - contactCode
   *             properties:
   *               contactCode:
   *                 type: string
   *                 description: Contact code of the customer to add.
   *     responses:
   *       '200':
   *         description: The customer's withdrawn application was reactivated.
   *       '201':
   *         description: The customer was added as an applicant.
   *       '400':
   *         description: The listing id is not a number or contactCode is missing, or the listing is not published right now (listing-not-published).
   *       '403':
   *         description: The customer may not apply — not in the housing queue (not-in-housing-queue), no application profile (application-profile-not-found), or too many residents for the room type (too-many-residents).
   *       '404':
   *         description: No apartment listing with that id (listing-not-found), or no customer with that contact code (applicant-not-found).
   *       '409':
   *         description: The customer has already applied for the listing (already-applied).
   *       '500':
   *         description: Internal server error (internal-error).
   *     security:
   *       - bearerAuth: []
   */
  router.post(
    '/listings/:listingId/applicants',
    parseRequestBody(z.object({ contactCode: z.string().trim().min(1) })),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      // Plain digits only — Number() alone would also accept hex and exponents.
      const listingId = /^\d+$/.test(ctx.params.listingId)
        ? Number(ctx.params.listingId)
        : NaN
      if (!Number.isInteger(listingId)) {
        ctx.status = 400
        ctx.body = { reason: 'listingId must be a number', ...metadata }
        return
      }

      try {
        const result =
          await housingNoteOfInterest.createNoteOfInterestForHousing(
            listingId,
            ctx.request.body.contactCode
          )

        ctx.status = result.httpStatus
        ctx.body =
          result.processStatus === ProcessStatus.successful
            ? makeSuccessResponseBody(result.response, metadata)
            : {
                error: result.error,
                reason: result.response?.message,
                ...metadata,
              }
      } catch (err: unknown) {
        logger.error({ err }, 'Error when adding applicant to listing')
        ctx.status = 500
        ctx.body = {
          error: CreateHousingNoteOfInterestErrorCodes.InternalError,
          ...metadata,
        }
      }
    }
  )

  /**
   * @swagger
   * /listings/{listingId}/applicants/details:
   *   get:
   *     summary: Get listing by ID with detailed applicants
   *     tags:
   *       - Lease service
   *     description: Retrieves a listing by ID along with detailed information about its applicants.
   *     parameters:
   *       - in: path
   *         name: listingId
   *         required: true
   *         schema:
   *           type: string
   *         description: The ID of the listing to fetch along with detailed applicant information.
   *     responses:
   *       '200':
   *         description: Successful retrieval of the listing with detailed applicant information.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *     security:
   *       - bearerAuth: []
   */
  router.get('/listings/:listingId/applicants/details', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const result = await leasingAdapter.getDetailedApplicantsByListingId(
      Number(ctx.params.listingId)
    )

    if (!result.ok) {
      if (result.err === 'not-found') {
        ctx.status = 404
        ctx.body = { reason: 'Listing not found', ...metadata }
        return
      } else {
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }
    }

    ctx.status = 200
    ctx.body = { content: result.data, ...metadata }
  })

  /**
   * @swagger
   * /listings/{id}:
   *   get:
   *     summary: Get listing by ID
   *     tags:
   *       - Lease service
   *     description: Retrieves details of a listing based on the provided ID.
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *         description: The ID of the listing to retrieve.
   *     responses:
   *       '200':
   *         description: Successful response with the requested listing details.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *       '404':
   *         description: Listing not found.
   *       '500':
   *         description: |
   *           The rental object could not be fetched. `error` is
   *           `rental-object-not-found` when the listing exists but its rental
   *           object doesn't.
   *     security:
   *       - bearerAuth: []
   */
  router.get('/listings/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const responseData = (await leasingAdapter.getListingByListingId(
      Number.parseInt(ctx.params.id)
    )) as Listing | undefined
    if (!responseData) {
      ctx.status = 404
      ctx.body = { error: 'Listing not found', ...metadata }
      return
    }

    const rentalObjectResult = await getRentalObjectForListing(responseData)

    if (!rentalObjectResult.ok) {
      // The listing exists, so a rental object that can't be found is a data
      // error, not a missing listing: answering 404 would tell the caller the
      // listing doesn't exist.
      if (rentalObjectResult.err === 'not-found') {
        logger.error(
          {
            listingId: responseData.id,
            rentalObjectCode: responseData.rentalObjectCode,
            listingCategory: responseData.listingCategory,
          },
          'Rental object for listing not found'
        )
        ctx.status = 500
        ctx.body = { error: 'rental-object-not-found', ...metadata }
        return
      }
      ctx.status = 500
      ctx.body = {
        error: 'Error getting rental object for listing',
        ...metadata,
      }
      return
    }

    const listingWithRentalObject = {
      ...responseData,
      rentalObject: rentalObjectResult.data,
    }

    ctx.body = { content: listingWithRentalObject, ...metadata }
  })

  /**
   * @swagger
   * /listings-with-applicants:
   *   get:
   *     summary: Get listings with applicants
   *     tags:
   *       - Lease service
   *     description: Retrieves a list of listings along with their associated applicants.
   *     parameters:
   *       - in: query
   *         name: type
   *         required: false
   *         schema:
   *           type: string
   *           enum: [published, ready-for-offer, offered, historical]
   *         description: Filters listings by one of the above types. Must be one of the specified values.
   *     responses:
   *       '200':
   *         description: Successful response with listings and their applicants.
   *         content:
   *           application/json:
   *             schema:
   *               type: array
   *               items:
   *                 type: object
   *       '500':
   *         description: Internal server error. Failed to retrieve listings with applicants.
   *     security:
   *       - bearerAuth: []
   */

  router.get('/listings-with-applicants', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const result = await leasingAdapter.getListingsWithApplicants(
      ctx.querystring
    )

    if (!result.ok) {
      ctx.status = 500
      ctx.body = { error: 'Unknown error', ...metadata }
      return
    }

    const rentalObjectsResult = await getRentalObjectsForListings(result.data)
    if (!rentalObjectsResult.ok) {
      ctx.status = 500
      ctx.body = {
        error: 'Error getting rental objects for listings',
        ...metadata,
      }
      return
    }

    const listingsWithRentalObjects: Listing[] = withRentalObjects(
      result.data,
      rentalObjectsResult.data
    )

    ctx.status = 200
    ctx.body = { content: listingsWithRentalObjects, ...metadata }
  })
  /**
   * @swagger
   * /listings/batch:
   *   post:
   *     summary: Create multiple listings
   *     tags:
   *       - Lease service
   *     description: Create multiple listings in a single request.
   *     requestBody:
   *       required: true
   *       content:
   *          application/json:
   *             schema:
   *               type: object
   *               required:
   *                 - listings
   *               properties:
   *                 listings:
   *                   type: array
   *                   items:
   *                     type: object
   *                     required:
   *                       - rentalObjectCode
   *                       - publishedFrom
   *                       - publishedTo
   *                       - status
   *                       - rentalRule
   *                       - listingCategory
   *                     properties:
   *                       rentalObjectCode:
   *                         type: string
   *                       publishedFrom:
   *                         type: string
   *                         format: date-time
   *                       publishedTo:
   *                         type: string
   *                         format: date-time
   *                       status:
   *                         type: string
   *                         enum: [ACTIVE, INACTIVE, CLOSED, ASSIGNED, EXPIRED, NO_APPLICANTS]
   *                       rentalRule:
   *                         type: string
   *                         enum: [SCORED, NON_SCORED]
   *                       listingCategory:
   *                         type: string
   *                         enum: [PARKING_SPACE, APARTMENT, STORAGE]
   *     responses:
   *       201:
   *         description: All listings created successfully.
   *         content:
   *          application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     type: object
   *       207:
   *         description: Partial success. Some listings created, some failed.
   *       400:
   *         description: Bad request. Invalid input data.
   *       500:
   *         description: Internal server error. Failed to create listings.
   *     security:
   *       - bearerAuth: []
   */
  router.post('(.*)/listings/batch', async (ctx) => {
    try {
      const metadata = generateRouteMetadata(ctx)

      const requestBodySchema = z.object({
        listings: z.array(
          z.object({
            rentalObjectCode: z.string(),
            publishedFrom: z.coerce.date(),
            publishedTo: z.coerce.date().optional(),
            status: z.nativeEnum(ListingStatus),
            rentalRule: z.enum(['SCORED', 'NON_SCORED']),
            listingCategory: z.enum(['PARKING_SPACE', 'APARTMENT', 'STORAGE']),
          })
        ),
      })

      const parseResult = requestBodySchema.safeParse(ctx.request.body)

      if (!parseResult.success) {
        ctx.status = 400
        ctx.body = {
          error: 'Invalid request body',
          details: parseResult.error.issues,
          ...metadata,
        }
        return
      }

      const { listings } = parseResult.data

      // Call the leasing service adapter to create multiple listings
      const result = await leasingAdapter.createMultipleListings(listings)

      if (!result.ok) {
        if (result.err === 'partial-failure') {
          ctx.status = 207
          ctx.body = {
            error: 'Some listings could not be created',
            message:
              'Partial success - some listings were created successfully while others failed',
            ...metadata,
          }
          return
        }

        ctx.status = 500
        ctx.body = {
          error: 'Failed to create listings',
          ...metadata,
        }
        return
      }

      // Try to get rental objects for the created listings
      try {
        const rentalObjectCodes = result.data.map(
          (listing) => listing.rentalObjectCode
        )
        const rentalObjectsResult = await getRentalObjectsForListings(
          result.data
        )

        if (rentalObjectsResult.ok) {
          // Add rental objects to listings; unlike the reads, keep listings without one
          const listingsWithRentalObjects = result.data.map((listing) => {
            const rentalObject = rentalObjectsResult.data.get(
              listing.rentalObjectCode
            )
            if (rentalObject) {
              return { ...listing, rentalObject }
            }
            return listing
          })

          ctx.status = 201
          ctx.body = {
            content: listingsWithRentalObjects,
            message: `Successfully created ${result.data.length} listings`,
            ...metadata,
          }
        } else {
          // Return listings without rental objects if we can't fetch them
          logger.warn(
            { rentalObjectCodes },
            'Could not fetch rental objects for created listings'
          )
          ctx.status = 201
          ctx.body = {
            content: result.data,
            message: `Successfully created ${result.data.length} listings`,
            ...metadata,
          }
        }
      } catch (rentalObjectError) {
        logger.error(
          rentalObjectError,
          'Error fetching rental objects for created listings'
        )
        // Return listings without rental objects if there's an error
        ctx.status = 201
        ctx.body = {
          content: result.data,
          message: `Successfully created ${result.data.length} listings`,
          ...metadata,
        }
      }
    } catch (error) {
      logger.error(error, 'Error in createMultipleListings endpoint')
      ctx.status = 500
      const metadata = generateRouteMetadata(ctx)
      ctx.body = { error: 'An unexpected error occurred', ...metadata }
    }
  })
}
