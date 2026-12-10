/*
 * Self-contained service, ready to be extracted into a microservice if appropriate.
 *
 * All adapters such as database clients etc. should go into subfolders of the service,
 * not in a general top-level adapter folder to avoid service interdependencies (but of
 * course, there are always exceptions).
 */
import KoaRouter from '@koa/router'
import {
  GetActiveOfferByListingIdErrorCodes,
  RouteErrorResponse,
  leasing,
  schemas as typesSchemas,
} from '@onecore/types'
import {
  logger,
  generateRouteMetadata,
  makeSuccessResponseBody,
} from '@onecore/utilities'
import { z } from 'zod'

import * as leasingAdapter from '../../adapters/leasing-adapter'
import * as propertyManagementAdapter from '../../adapters/property-management-adapter'
import { ProcessStatus } from '../../common/types'
import { parseRequestBody } from '../../middlewares/parse-request-body'
import * as internalParkingSpaceProcesses from '../../processes/parkingspaces/internal'
import { createLeaseForExternalParkingSpace } from '../../processes/parkingspaces/external'
import {
  makeAdminApplicationProfileRequestParams,
  makeClientApplicationProfileRequestParams,
} from './helpers/application-profile'
import { schemas } from './schemas'
import { isAllowedNumResidents } from './services/is-allowed-num-residents'

import { routes as applicationProfileRoutesOld } from './application-profile-old'
import { routes as listings } from './listings'
import { routes as commentsRoutes } from './comments'
import { routes as rentalObjectsRoutes } from './rental-objects'
import { routes as textContentRoutes } from './text-content'
import { routes as areaTextContentRoutes } from './area-text-content'
import { routes as leasesRoutes } from './leases'
import { routes as keysExportRoutes } from './keys-export'
import { routes as leaseExportsRoutes } from './lease-exports/routes'

import { registerSchema } from '../../utils/openapi'
import { Contact, Lease, RentalObjectRentInfo } from './schemas/lease'
import { ContactSearchResultSchema } from './schemas/contact-search'
import { addAddressesToSearchHits } from './helpers/contact-search'
import { resolveBuildingManagerToKvvAreaCodes } from '../../adapters/property-base-adapter/lease-query'
import {
  resolvePersonnummerInQuery,
  toMessageRecipients,
} from '../../adapters/contacts-adapter/lease-query'
import {
  tenantAwareContactLookup,
  withProtectedIdentityDetails,
} from '../../processes/contacts'

/**
 * @swagger
 * openapi: 3.0.0
 * tags:
 *   - name: Lease service
 *     description: Operations related to leases
 * components:
 *   securitySchemes:
 *     bearerAuth:
 *       type: http
 *       scheme: bearer
 *       bearerFormat: JWT
 * security:
 *   - bearerAuth: []
 */

export const routes = (router: KoaRouter) => {
  registerSchema('Lease', Lease)
  registerSchema('IdentityCheckContact', leasing.v1.IdentityCheckContactSchema)
  registerSchema('LeaseSearchResult', leasing.v1.LeaseSearchResultSchema)
  registerSchema('ContactInfo', leasing.v1.ContactInfoSchema)
  registerSchema('PaginationMeta', typesSchemas.PaginationMetaSchema)
  registerSchema('PaginationLinks', typesSchemas.PaginationLinksSchema)
  registerSchema('Contact', Contact)
  registerSchema('ContactSearchResult', ContactSearchResultSchema)
  registerSchema('RentalObjectRentInfo', RentalObjectRentInfo)

  // TODO: Remove this once all routes are migrated to the new application
  // profile (with housing references)
  applicationProfileRoutesOld(router)

  listings(router)
  commentsRoutes(router)
  rentalObjectsRoutes(router)
  textContentRoutes(router)
  areaTextContentRoutes(router)
  keysExportRoutes(router)
  leaseExportsRoutes(router)

  /**
   * @swagger
   * /leases/parking-space-types:
   *   get:
   *     summary: Get all parking space types
   *     tags:
   *       - Lease service
   *     description: Returns a list of all parking space types (P-platstyper).
   *     responses:
   *       '200':
   *         description: List of parking space types
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     type: object
   *                     properties:
   *                       code:
   *                         type: string
   *                       caption:
   *                         type: string
   *       '500':
   *         description: Internal server error
   */
  router.get('/leases/parking-space-types', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    try {
      const result = await leasingAdapter.getParkingSpaceTypes()
      ctx.status = 200
      ctx.body = { content: result, ...metadata }
    } catch (error: unknown) {
      logger.error({ error, metadata }, 'Error fetching parking space types')
      ctx.status = 500
      ctx.body = {
        error:
          error instanceof Error
            ? error.message
            : 'Unknown error occurred fetching parking space types',
        ...metadata,
      }
    }
  })

  // Must be registered before leasesRoutes: /leases/:id would otherwise
  // swallow /leases/parking-space-types.
  leasesRoutes(router)

  /**
   * @swagger
   * /contacts/from-lease-search:
   *   get:
   *     summary: Get contacts matching lease search filters
   *     tags:
   *       - Lease service
   *     description: Returns the contacts on every lease that /leases/search lists for the same filters, one per contact. Phone and e-mail come from the contacts service only. They are empty for a contact with protected identity and for a contact the contacts service has no record of.
   *     parameters:
   *       - in: query
   *         name: q
   *         schema:
   *           type: string
   *         description: Free-text search (contract ID, tenant name, PNR, contact code, address)
   *       - in: query
   *         name: name
   *         schema:
   *           type: string
   *         description: Search by tenant name
   *       - in: query
   *         name: address
   *         schema:
   *           type: string
   *         description: Search by rental object address
   *       - in: query
   *         name: objectType
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *         description: Object types (e.g., residence, parking)
   *       - in: query
   *         name: status
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *             enum: [current, active, upcoming, abouttoend, ended, pendingsignature, preliminaryterminated, notsent]
   *         description: Contract status filter
   *       - in: query
   *         name: leaseType
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *         description: Lease type filter
   *       - in: query
   *         name: parkingSpaceType
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *         description: Parking space type filter
   *       - in: query
   *         name: startDateFrom
   *         schema:
   *           type: string
   *           format: date
   *         description: Minimum start date (YYYY-MM-DD)
   *       - in: query
   *         name: startDateTo
   *         schema:
   *           type: string
   *           format: date
   *         description: Maximum start date (YYYY-MM-DD)
   *       - in: query
   *         name: endDateFrom
   *         schema:
   *           type: string
   *           format: date
   *         description: Minimum end date (YYYY-MM-DD)
   *       - in: query
   *         name: endDateTo
   *         schema:
   *           type: string
   *           format: date
   *         description: Maximum end date (YYYY-MM-DD)
   *       - in: query
   *         name: createdDateFrom
   *         schema:
   *           type: string
   *           format: date
   *         description: Minimum date the lease was created, by Swedish calendar day (YYYY-MM-DD)
   *       - in: query
   *         name: createdDateTo
   *         schema:
   *           type: string
   *           format: date
   *         description: Maximum date the lease was created, by Swedish calendar day (YYYY-MM-DD)
   *       - in: query
   *         name: property
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *         description: Property/estate names
   *       - in: query
   *         name: buildingCodes
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *         description: Building codes
   *       - in: query
   *         name: areaCodes
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *         description: Area codes (Område)
   *       - in: query
   *         name: districtNames
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *         description: District names
   *       - in: query
   *         name: buildingManager
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *         description: Keycloak user IDs of property managers (kvartersvärdar) — core resolves these to KVV-area codes before filtering
   *       - in: query
   *         name: sortBy
   *         schema:
   *           type: string
   *           enum: [leaseStartDate, lastDebitDate, leaseId, address, objectType, rentalObjectCode, tenantName]
   *         description: Sort field
   *       - in: query
   *         name: sortOrder
   *         schema:
   *           type: string
   *           enum: [asc, desc]
   *         description: Sort direction
   *     responses:
   *       '200':
   *         description: Successful response with contact information
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/ContactInfo'
   *       '400':
   *         description: Invalid query parameters
   *       '500':
   *         description: Internal server error
   *       '502':
   *         description: Phone and e-mail could not be read from the contacts service (error contacts-lookup-failed). No contacts are returned.
   *       '503':
   *         description: The lease service is still loading its leases. Retry shortly.
   *     security:
   *       - bearerAuth: []
   */
  router.get('/contacts/from-lease-search', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    const resolved = await resolveBuildingManagerToKvvAreaCodes(ctx.query)
    if (!resolved.ok) {
      ctx.status = 500
      ctx.body = { error: resolved.reason, ...metadata }
      return
    }
    if (resolved.emptyResult) {
      ctx.status = 200
      ctx.body = { content: [], ...metadata }
      return
    }

    const contactsQuery = await resolvePersonnummerInQuery(resolved.query)
    const result = await leasingAdapter.getContactsByFilters(contactsQuery)

    if (!result.ok) {
      if (result.err === 'invalid-request') {
        ctx.status = 400
        ctx.body = { error: 'Invalid query parameters', ...metadata }
        return
      }
      if (result.err === 'service-unavailable') {
        ctx.status = 503
        ctx.body = { error: 'Lease service is warming up', ...metadata }
        return
      }
      ctx.status = 500
      ctx.body = {
        error: 'Unknown error occurred fetching contacts',
        ...metadata,
      }
      return
    }

    const recipients = await toMessageRecipients(
      result.data,
      'contacts/from-lease-search'
    )
    if (!recipients.ok) {
      ctx.status = 502
      ctx.body = { error: recipients.err, ...metadata }
      return
    }

    ctx.status = 200
    ctx.body = makeSuccessResponseBody(recipients.data, metadata)
  })

  /**
   * @swagger
   * /leases/by-lease-id/{leaseId}/preliminary-termination:
   *   post:
   *     summary: Preliminary termination of a lease
   *     tags:
   *       - Lease service
   *     description: Initiates a preliminary termination for the specified lease.
   *     parameters:
   *       - in: path
   *         name: leaseId
   *         required: true
   *         schema:
   *           type: string
   *         description: The unique identifier of the lease to terminate.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - contactCode
   *               - lastDebitDate
   *               - desiredMoveDate
   *             properties:
   *               contactCode:
   *                 type: string
   *                 description: The contact code of the tenant
   *               lastDebitDate:
   *                 type: string
   *                 format: date-time
   *                 description: The last debit date for the lease
   *               desiredMoveDate:
   *                 type: string
   *                 format: date-time
   *                 description: The desired move-out date
   *               reason:
   *                 type: string
   *                 minLength: 1
   *                 maxLength: 60
   *                 default: Uppsägning av hyresgäst
   *                 description: The reason for the termination
   *     responses:
   *       '200':
   *         description: Preliminary termination initiated successfully
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *       '400':
   *         description: Invalid request body or tenant missing valid email address
   *       '404':
   *         description: Lease not found
   *       '500':
   *         description: Internal server error. Failed to terminate lease.
   *     security:
   *       - bearerAuth: []
   */

  router.post(
    '/leases/by-lease-id/:leaseId/preliminary-termination',
    parseRequestBody(leasing.v1.PreliminaryTerminateLeaseRequestSchema),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)

      const { contactCode, lastDebitDate, desiredMoveDate, reason } = ctx
        .request.body as leasingAdapter.PreliminaryTerminateLeaseRequestParams

      try {
        const result = await leasingAdapter.preliminaryTerminateLease(
          ctx.params.leaseId,
          {
            contactCode,
            lastDebitDate,
            desiredMoveDate,
            reason,
          }
        )

        if (!result.ok) {
          if (result.err === 'lease-not-found') {
            ctx.status = 404
            ctx.body = {
              message: 'Lease not found',
              ...metadata,
            }
            return
          }

          if (result.err === 'tenant-email-missing') {
            ctx.status = 400
            ctx.body = {
              error: result.err,
              message: 'Tenant missing valid email address',
              ...metadata,
            }
            return
          }

          if (result.err === 'termination-not-required') {
            ctx.status = 400
            ctx.body = {
              error: result.err,
              message:
                'Lease expires within notice period, no termination required',
              ...metadata,
            }
            return
          }

          ctx.status = 500
          ctx.body = {
            error: 'Failed to preliminary terminate lease',
            ...metadata,
          }
          return
        }

        ctx.status = 200
        ctx.body = {
          content: result.data,
          message: 'Preliminary termination request received',
          ...metadata,
        }
      } catch (error) {
        logger.error(
          { error, leaseId: ctx.params.leaseId },
          'Error in preliminary lease termination'
        )
        ctx.status = 500
        ctx.body = {
          error: 'Internal server error',
          ...metadata,
        }
      }
    }
  )

  /**
   * @swagger
   * /consumer-reports/by-pnr/{pnr}:
   *   get:
   *     summary: Get consumer report for a specific Personal Number (PNR)
   *     tags:
   *       - Lease service
   *     description: Retrieves credit information and consumer report for the specified Personal Number (PNR).
   *     parameters:
   *       - in: path
   *         name: pnr
   *         required: true
   *         schema:
   *           type: string
   *         description: Personal Number (PNR) of the individual to fetch credit information for.
   *     responses:
   *       '200':
   *         description: Successful response with credit information and consumer report
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *     security:
   *       - bearerAuth: []
   */
  router.get('/consumer-reports/by-pnr/:pnr', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const responseData = await leasingAdapter.getCreditInformation(
      ctx.params.pnr
    )

    ctx.body = {
      content: responseData,
      ...metadata,
    }
  })

  /**
   * @swagger
   * /contacts/by-pnr/{pnr}:
   *   get:
   *     summary: Get contact information for a specific Personal Number (PNR)
   *     tags:
   *       - Lease service
   *     description: Retrieves contact information associated with the specified Personal Number (PNR).
   *     parameters:
   *       - in: path
   *         name: pnr
   *         required: true
   *         schema:
   *           type: string
   *         description: Personal Number (PNR) of the individual to fetch contact information for.
   *     responses:
   *       '200':
   *         description: Successful response with contact information
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *     security:
   *       - bearerAuth: []
   */
  router.get('/contacts/by-pnr/:pnr', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const responseData = await leasingAdapter.getContactForPnr(ctx.params.pnr)

    ctx.body = {
      content: responseData,
      ...metadata,
    }
  })

  /**
   * @swagger
   * /contacts/{contactCode}/offers:
   *   get:
   *     summary: Get offers for a contact
   *     tags:
   *       - Lease service
   *     description: Retrieves all offers associated with a specific contact based on the provided contact code.
   *     parameters:
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The unique code identifying the contact.
   *     responses:
   *       '200':
   *         description: Successful response with a list of offers for the contact.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *       '404':
   *         description: The contact was not found.
   *       '500':
   *         description: Internal server error. Failed to retrieve offers.
   *     security:
   *       - bearerAuth: []
   */

  router.get('/contacts/:contactCode/offers', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const res = await leasingAdapter.getOffersForContact(ctx.params.contactCode)
    if (!res.ok) {
      if (res.err === 'not-found') {
        ctx.status = 404
        ctx.body = { reason: 'not-found', ...metadata }
        return
      } else {
        ctx.status = 500
        ctx.body = { error: res.err, ...metadata }
        return
      }
    }

    ctx.status = 200
    ctx.body = {
      content: res.data,
      ...metadata,
    }
  })

  /**
   * @swagger
   * /contacts/{contactCode}/comments:
   *   get:
   *     summary: Get comments for a contact
   *     tags:
   *       - Lease service
   *     description: Retrieves all comments/notes for a contact from Xpand
   *     parameters:
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The unique code identifying the contact.
   *         example: "P086890"
   *       - in: query
   *         name: commentType
   *         required: false
   *         schema:
   *           type: string
   *           enum: [Standard, Sökande]
   *         description: Filter by comment type. If omitted, returns all comment types.
   *     responses:
   *       '200':
   *         description: Successfully retrieved comments
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     type: object
   *                     properties:
   *                       contactKey:
   *                         type: string
   *                       contactCode:
   *                         type: string
   *                       commentKey:
   *                         type: string
   *                       id:
   *                         type: integer
   *                       commentType:
   *                         type: string
   *                         nullable: true
   *                       notes:
   *                         type: array
   *                         description: Array of individual notes parsed from comment text
   *                         items:
   *                           type: object
   *                           properties:
   *                             date:
   *                               type: string
   *                               format: date
   *                               nullable: true
   *                               description: Date in YYYY-MM-DD format
   *                             time:
   *                               type: string
   *                               nullable: true
   *                               description: Time in HH:MM format
   *                             author:
   *                               type: string
   *                               description: Author initials (6 letters) or "Notering utan signatur"
   *                             text:
   *                               type: string
   *                               description: Note content (plain text)
   *                       priority:
   *                         type: integer
   *                         nullable: true
   *                       kind:
   *                         type: integer
   *                         nullable: true
   *       '404':
   *         description: Contact not found
   *       '500':
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('/contacts/:contactCode/comments', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const commentType = ctx.query.commentType as string | undefined
    const result = await leasingAdapter.getContactCommentsByContactCode(
      ctx.params.contactCode,
      commentType
    )

    if (!result.ok) {
      if (result.err === 'contact-not-found') {
        ctx.status = 404
        ctx.body = {
          reason: 'contact-not-found',
          detail: `No contact found with code: ${ctx.params.contactCode}`,
          ...metadata,
        }
        return
      }

      ctx.status = 500
      ctx.body = { error: result.err, ...metadata }
      return
    }

    ctx.status = 200
    ctx.body = {
      content: result.data,
      ...metadata,
    }
  })

  /**
   * @swagger
   * /contacts/{contactCode}/comments:
   *   post:
   *     summary: Create or append to contact comment
   *     tags:
   *       - Lease service
   *     description: Creates a new comment if none exists for the contact, or appends to existing comment in Xpand
   *     parameters:
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The unique code identifying the contact
   *         example: "P086890"
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - content
   *               - author
   *             properties:
   *               content:
   *                 type: string
   *                 description: Plain text content of the note
   *                 minLength: 1
   *                 example: "Customer contacted regarding lease renewal"
   *               author:
   *                 type: string
   *                 description: Author name or code (1-50 characters)
   *                 minLength: 1
   *                 maxLength: 50
   *                 example: "DAVLIN"
   *               commentType:
   *                 type: string
   *                 enum: [Standard, Sökande]
   *                 default: Standard
   *                 description: Type of comment. Defaults to 'Standard' if not specified.
   *     responses:
   *       '200':
   *         description: Comment updated successfully (appended to existing comment)
   *       '201':
   *         description: Comment created successfully (new comment)
   *       '400':
   *         description: Invalid request body (validation failed)
   *       '404':
   *         description: Contact not found
   *       '500':
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.post('/contacts/:contactCode/comments', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const body = ctx.request.body as z.infer<
      typeof leasing.v1.CreateContactCommentRequestSchema
    >

    const result = await leasingAdapter.createContactComment(
      ctx.params.contactCode,
      body
    )

    if (!result.ok) {
      if (result.err === 'contact-not-found') {
        ctx.status = 404
        ctx.body = {
          error: 'contact-not-found',
          detail: `No contact found with code: ${ctx.params.contactCode}`,
          ...metadata,
        }
        return
      }

      ctx.status = 500
      ctx.body = { error: result.err, ...metadata }
      return
    }

    ctx.status = result.statusCode ?? 200
    ctx.body = {
      content: result.data,
      ...metadata,
    }
  })

  /**
   * @swagger
   * /offers/{offerId}/applicants/{contactCode}:
   *   get:
   *     summary: Get a specific offer for an applicant
   *     description: Retrieve details of a specific offer associated with an applicant using contact code and offer ID.
   *     tags:
   *       - Lease service
   *     parameters:
   *       - in: path
   *         name: offerId
   *         required: true
   *         schema:
   *           type: string
   *         description: The unique ID of the offer.
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The unique code identifying the applicant.
   *     responses:
   *       200:
   *         description: Details of the specified offer.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *       404:
   *         description: Offer not found for the specified contact code and offer ID.
   *       '500':
   *         description: Internal server error. Failed to retrieve the offer.
   *     security:
   *       - bearerAuth: []
   */

  router.get('/offers/:offerId/applicants/:contactCode', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const res = await leasingAdapter.getOfferByContactCodeAndOfferId(
      ctx.params.contactCode,
      ctx.params.offerId
    )
    if (!res.ok) {
      ctx.status = res.err === 'not-found' ? 404 : 500
      ctx.body = { error: res.err, ...metadata }
      return
    }

    ctx.status = 200
    ctx.body = {
      content: res.data,
      ...metadata,
    }
  })

  /**
   * @swagger
   * /offers/by-listing-id/{listingId}:
   *   get:
   *     summary: Get offers for a specific listing
   *     description: Get all offers for a listing.
   *     tags:
   *       - Lease service
   *     parameters:
   *       - in: path
   *         name: listingId
   *         required: true
   *         schema:
   *           type: integer
   *         description: The unique ID of the listing.
   *     responses:
   *       200:
   *         description: A list of offers.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *       500:
   *         description: Internal server error.
   */
  router.get('/offers/by-listing-id/:listingId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const result = await leasingAdapter.getOffersByListingId(
      Number.parseInt(ctx.params.listingId)
    )

    if (!result.ok) {
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
      return
    }

    ctx.status = 200
    ctx.body = { content: result.data, ...metadata }
  })

  /**
   * @swagger
   * /offers/by-listing-id/{listingId}/active:
   *   get:
   *     summary: Gets active offer for a specific listing
   *     description: Get an offer for a listing.
   *     tags:
   *       - Lease service
   *     parameters:
   *       - in: path
   *         name: listingId
   *         required: true
   *         schema:
   *           type: integer
   *         description: The unique ID of the listing.
   *     responses:
   *       200:
   *         description: The active offer.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *       500:
   *         description: Internal server error.
   */
  router.get('/offers/by-listing-id/:listingId/active', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const result = await leasingAdapter.getActiveOfferByListingId(
      Number.parseInt(ctx.params.listingId)
    )

    if (!result.ok) {
      if (result.err === GetActiveOfferByListingIdErrorCodes.NotFound) {
        ctx.status = result.statusCode ?? 404
        ctx.body = { error: result.err, ...metadata }
        return
      }

      ctx.status = result.statusCode ?? 500
      ctx.body = { error: result.err, ...metadata }
      return
    }

    ctx.status = result.statusCode ?? 200
    ctx.body = { content: result.data, ...metadata }
  })

  /**
   * @swagger
   * /contacts/search:
   *   get:
   *     summary: Search contacts by name, PNR, contact code, or email
   *     tags:
   *       - Lease service
   *     description: Search contacts by contact code, personal registration number, name, or email. Supports searching by full name or partial name (e.g., "john smith" or "smith"). Multiple search terms are matched with AND logic. Email search is triggered when query contains "@". Returns at most 10 hits, each with its roles and its current invoice address from the contacts service. The address is null for a protected identity, for a contact without an address, and when the contacts service cannot be reached.
   *     parameters:
   *       - in: query
   *         name: q
   *         required: true
   *         schema:
   *           type: string
   *         description: Search query - can be contact code, personal registration number, name, or email (if query contains "@").
   *     responses:
   *       '200':
   *         description: Successful response with search results
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/ContactSearchResult'
   *       '400':
   *         description: Bad request (error invalid-request). The query parameter 'q' must be a string and 'contactType' must be "company" or "person"; reason says which check failed.
   *       '500':
   *         description: Internal server error. Failed to retrieve contacts.
   *     security:
   *       - bearerAuth: []
   */
  router.get('/contacts/search', async (ctx) => {
    const metadata = generateRouteMetadata(ctx, ['q', 'contactType'])
    if (typeof ctx.query.q !== 'string') {
      ctx.status = 400
      ctx.body = { reason: 'Invalid query parameter', ...metadata }
      return
    }

    // Validate contactType parameter if provided
    const contactType = ctx.query.contactType as string | undefined
    if (contactType && contactType !== 'company' && contactType !== 'person') {
      ctx.status = 400
      ctx.body = {
        reason: 'Invalid contactType parameter. Must be "company" or "person"',
        ...metadata,
      }
      return
    }

    const res = await leasingAdapter.getContactsDataBySearchQuery(
      ctx.query.q,
      contactType as 'company' | 'person' | undefined
    )

    if (!res.ok) {
      if (res.err === 'invalid-request') {
        ctx.status = 400
        ctx.body = {
          error: res.err,
          reason: res.detail ?? 'Invalid search query',
          ...metadata,
        }
        return
      }
      ctx.status = 500
      ctx.body = { error: res.err, ...metadata }
      return
    }

    const hits = await addAddressesToSearchHits(res.data)
    ctx.status = 200
    ctx.body = makeSuccessResponseBody(hits, metadata)
  })

  /**
   * @swagger
   * /contacts/for-identity-check:
   *   get:
   *     summary: Get contacts for deceased/protected identity check
   *     tags:
   *       - Lease service
   *     description: Returns paginated list of person contacts eligible for deceased/protected identity verification. Note - Results are validated using the personnummer package, so the actual count may be fewer than the requested limit if invalid personnummer are filtered out.
   *     parameters:
   *       - in: query
   *         name: page
   *         schema:
   *           type: integer
   *           minimum: 1
   *           default: 1
   *         description: Page number (starts from 1)
   *       - in: query
   *         name: limit
   *         schema:
   *           type: integer
   *           minimum: 1
   *           default: 20
   *         description: Number of records per page
   *     responses:
   *       '200':
   *         description: Successfully retrieved contacts for identity check.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/IdentityCheckContact'
   *                 _meta:
   *                   type: object
   *                   properties:
   *                     totalRecords:
   *                       type: integer
   *                     page:
   *                       type: integer
   *                     limit:
   *                       type: integer
   *                     count:
   *                       type: integer
   *                 _links:
   *                   type: array
   *                   items:
   *                     type: object
   *                     properties:
   *                       href:
   *                         type: string
   *                       rel:
   *                         type: string
   *       '500':
   *         description: Internal server error.
   *     security:
   *       - bearerAuth: []
   */
  router.get('/contacts/for-identity-check', async (ctx) => {
    const metadata = generateRouteMetadata(ctx, ['page', 'limit'])
    const page = Number(ctx.query.page) || 1
    const limit = Number(ctx.query.limit) || 20

    const result = await leasingAdapter.getContactsForIdentityCheck(page, limit)

    if (!result.ok) {
      ctx.status = 500
      ctx.body = { error: result.err, ...metadata }
      return
    }

    ctx.status = 200
    ctx.body = {
      ...result.data,
      ...metadata,
    }
  })

  /**
   * @swagger
   * /contacts/{contactCode}:
   *   get:
   *     summary: Get contact by contact code
   *     tags:
   *       - Lease service
   *     description: Retrieves a contact based on the provided contact code.
   *     parameters:
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The contact code used to identify the contact.
   *     responses:
   *       '200':
   *         description: Successful response with the requested contact
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/Contact'
   *     security:
   *       - bearerAuth: []
   */
  router.get('/contacts/:contactCode', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const res = await leasingAdapter.getContactByContactCode(
      ctx.params.contactCode
    )

    if (!res.ok) {
      if (res.err === 'not-found') {
        ctx.status = 404
        ctx.body = { reason: 'not-found', ...metadata }
        return
      } else {
        ctx.status = 500
        ctx.body = { error: res.err, ...metadata }
        return
      }
    }

    ctx.status = 200
    ctx.body = {
      content: await withProtectedIdentityDetails(
        tenantAwareContactLookup,
        res.data
      ),
      ...metadata,
    }
  })

  /**
   * @swagger
   * /tenants/by-contact-code/{contactCode}:
   *   get:
   *     summary: Get tenant by contact code
   *     tags:
   *       - Lease service
   *     description: Retrieves a tenant based on the provided contact code.
   *     parameters:
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The contact code used to identify the contact.
   *     responses:
   *       200:
   *         description: Successfully retrieved tenant information.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 data:
   *                   type: object
   *                   description: The tenant data.
   *       404:
   *         description: >
   *           No tenant found for this contact code. The response body `type`
   *           distinguishes the cause: `contact-not-found`, `contact-not-tenant`
   *           or `no-valid-housing-contract`.
   *       500:
   *         description: Internal server error. Failed to retrieve Tenant information.
   *     security:
   *       - bearerAuth: []
   */
  router.get('/tenants/by-contact-code/:contactCode', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const res = await leasingAdapter.getTenantByContactCode(
      ctx.params.contactCode
    )

    if (!res.ok) {
      if (res.err === 'contact-not-found') {
        ctx.status = 404
        ctx.body = {
          type: res.err,
          title: 'Contact not found',
          status: 404,
          ...metadata,
        } satisfies RouteErrorResponse
        return
      }

      if (res.err === 'no-valid-housing-contract') {
        ctx.status = 404
        ctx.body = {
          type: res.err,
          title: 'No valid housing contract found',
          status: 404,
          detail: 'No active or upcoming contract found.',
          ...metadata,
        } satisfies RouteErrorResponse

        return
      }

      if (res.err === 'contact-not-tenant') {
        ctx.status = 404
        ctx.body = {
          type: res.err,
          title: 'Contact is not a tenant',
          status: 404,
          detail: 'No active or upcoming contract found.',
          ...metadata,
        } satisfies RouteErrorResponse
        return
      }

      ctx.status = 500
      ctx.body = {
        type: res.err,
        title: 'Internal server error',
        status: 500,
        ...metadata,
      } satisfies RouteErrorResponse
      return
    }

    ctx.status = 200
    ctx.body = {
      content: await withProtectedIdentityDetails(
        tenantAwareContactLookup,
        res.data
      ),
      ...metadata,
    }
  })

  /**
   * @swagger
   * /contacts/by-phone-number/{pnr}:
   *   get:
   *     summary: Get contact by phone number
   *     tags:
   *       - Lease service
   *     description: Retrieves a contact based on the provided phone number.
   *     parameters:
   *       - in: path
   *         name: pnr
   *         required: true
   *         schema:
   *           type: string
   *         description: The phone number used to identify the contact.
   *     responses:
   *       '200':
   *         description: Successful response with the requested contact
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *     security:
   *       - bearerAuth: []
   */
  router.get('/contacts/by-phone-number/:pnr', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const responseData = await leasingAdapter.getContactByPhoneNumber(
      ctx.params.pnr
    )

    ctx.body = {
      content: responseData,
      ...metadata,
    }
  })

  /**
   * @swagger
   * /offers/{offerId}/accept:
   *   post:
   *     summary: Accept an offer
   *     tags:
   *       - Lease service
   *     description: Accepts an offer for the contact of the contactCode provided
   *     parameters:
   *       - in: path
   *         name: offerId
   *         required: true
   *         schema:
   *           type: string
   *         description: The ID of the offer to accept
   *     responses:
   *       '202':
   *         description: Offer accepted successful.
   *       '409':
   *         description: >
   *           The rental object is not available from the lease start date,
   *           so no lease was created. error is rental-object-not-available.
   *       '500':
   *         description: Internal server error. Failed to accept the offer.
   *       '503':
   *         description: The parking space's rent and vacancy date could not be fetched (error service-unavailable). Trying again later may work.
   *     security:
   *       - bearerAuth: []
   */
  router.post('/offers/:offerId/accept', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const result = await internalParkingSpaceProcesses.acceptOffer(
      parseInt(ctx.params.offerId)
    )

    if (result.processStatus === ProcessStatus.successful) {
      logger.info(result)
      ctx.status = 202
      ctx.body = { message: 'Offer accepted successfully', ...metadata }
      return
    }

    ctx.status = result.httpStatus
    ctx.body = { error: result.error, ...metadata }
  })

  /**
   * @swagger
   * /offers/{offerId}/deny:
   *   post:
   *     summary: Deny an offer
   *     tags:
   *       - Lease service
   *     description: Denies an offer
   *     parameters:
   *       - in: path
   *         name: offerId
   *         required: true
   *         schema:
   *           type: string
   *         description: The ID of the offer to deny
   *     responses:
   *       '202':
   *         description: Offer denied successful.
   *       '500':
   *         description: Internal server error. Failed to deny the offer.
   *     security:
   *       - bearerAuth: []
   */
  router.post('/offers/:offerId/deny', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const denyOffer = await internalParkingSpaceProcesses.denyOffer(
      Number.parseInt(ctx.params.offerId)
    )

    if (denyOffer.processStatus !== ProcessStatus.successful) {
      ctx.status = denyOffer.httpStatus
      ctx.body = { error: denyOffer.error, ...metadata }
      return
    }

    ctx.status = 202
    ctx.body = { message: 'Offer denied successfully', ...metadata }
  })

  /**
   * @swagger
   * /applicants:
   *   get:
   *     summary: Get applicants by contact code
   *     tags:
   *       - Lease service
   *     description: Retrieves applicants based on the contact code.
   *     parameters:
   *       - in: query
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The contact code used to fetch applicants.
   *     responses:
   *       '200':
   *         description: Successful retrieval of applicants.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *     security:
   *       - bearerAuth: []
   */
  const GetApplicantsQueryParams = z.object({ contactCode: z.string() })
  router.get('/applicants', async (ctx) => {
    const queryParams = GetApplicantsQueryParams.safeParse(ctx.query)

    if (!queryParams.success) {
      ctx.status = 400
      ctx.body = { error: queryParams.error.errors }
      return
    }

    const metadata = generateRouteMetadata(ctx)
    try {
      const responseData = await leasingAdapter.getApplicantsByContactCode(
        queryParams.data.contactCode
      )

      ctx.status = 200
      ctx.body = { content: responseData, ...metadata }
    } catch (err) {
      logger.error(err, 'Error getting applicants by contact code')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /applicants/validate-rental-rules/property/{contactCode}/{rentalObjectCode}:
   *   get:
   *     summary: Validate property rental rules for applicant
   *     description: Validate property rental rules for an applicant based on contact code and listing ID.
   *     tags:
   *       - Lease service
   *     parameters:
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The contact code of the applicant.
   *       - in: path
   *         name: rentalObjectCode
   *         required: true
   *         schema:
   *           type: integer
   *         description: The xpand rental object code of the property.
   *     responses:
   *       200:
   *         description: No property rental rules apply to this property.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 applicationType:
   *                   type: string
   *                   example: Additional - applicant is eligible for applying for an additional parking space. Replace - applicant is eligible for replacing their current parking space in the same residential area or property.
   *                 reason:
   *                   type: string
   *                   example: No property rental rules applies to this property.
   *       400:
   *         description: Rental object code is not a parking space.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 reason:
   *                   type: string
   *                   example: Rental object code entity is not a parking space.
   *       403:
   *         description: Applicant is not eligible for the property based on property rental rules.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 reason:
   *                   type: string
   *                   examples:
   *                     notTenant:
   *                       value: Applicant is not a current or coming tenant in the property.
   *                     noParkingContracts:
   *                       value: User does not have any active parking space contracts in the property residential area.
   *       404:
   *         description: Listing, property info, or applicant not found.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 reason:
   *                   type: string
   *                   examples:
   *                     listingNotFound:
   *                       value: Listing was not found.
   *                     propertyInfoNotFound:
   *                       value: Property info for listing was not found.
   *                     applicantNotFound:
   *                       value: Applicant was not found.
   *                     contactCodeMismatch:
   *                       value: Applicant not found for this contactCode.
   *       500:
   *         description: An error occurred while validating property rental rules.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: An error occurred while validating property rental rules.
   */
  router.get(
    '/applicants/validate-rental-rules/property/:contactCode/:rentalObjectCode',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const res = await leasingAdapter.validatePropertyRentalRules(
        ctx.params.contactCode,
        ctx.params.rentalObjectCode
      )

      if (!res.ok) {
        if (res.err.tag === 'not-tenant-in-the-property') {
          ctx.status = 403
          ctx.body = { reason: res.err.data, ...metadata }
          return
        }

        if (res.err.tag === 'not-found') {
          ctx.status = 404
          ctx.body = { reason: res.err.data, ...metadata }
          return
        }

        if (res.err.tag === 'not-a-parking-space') {
          ctx.status = 400
          ctx.body = { reason: res.err.data, ...metadata }
          return
        }

        ctx.status = 500
        ctx.body = { error: 'An internal server error occured.', ...metadata }
        return
      }

      ctx.status = 200
      ctx.body = {
        content: res.data,
        ...metadata,
      }
    }
  )
  /**
   * @swagger
   * /applicants/validate-rental-rules/residential-area/{contactCode}/{districtCode}:
   *   get:
   *     summary: Validate residential area rental rules for applicant
   *     description: Validate residential area rental rules for an applicant based on contact code and district code.
   *     tags:
   *       - Lease service
   *     parameters:
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The contact code of the applicant.
   *       - in: path
   *         name: districtCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The xpand district code of the residential area to validate against.
   *     responses:
   *       200:
   *         description: Either no residential area rental rules apply or applicant is eligible to apply for parking space.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 applicationType:
   *                   type: string
   *                   example: Additional - applicant is eligible for applying for an additional parking space. Replace - applicant is eligible for replacing their current parking space in the same residential area or property.
   *                 reason:
   *                   type: string
   *                   examples:
   *                     noRules:
   *                       value: No residential area rental rules applies to this listing.
   *                     eligible:
   *                       value: Applicant does not have any active parking space contracts in the listings residential area. Applicant is eligible to apply to parking space.
   *       403:
   *         description: Applicant is not eligible for the listing based on residential area rental rules.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 reason:
   *                   type: string
   *                   example: Applicant does not have any current or upcoming housing contracts in the residential area.
   *       404:
   *         description: Listing or applicant not found.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 reason:
   *                   type: string
   *                   examples:
   *                     listingNotFound:
   *                       value: Listing was not found.
   *                     applicantNotFound:
   *                       value: Applicant was not found.
   *       500:
   *         description: An error occurred while validating residential area rental rules.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: An error occurred while validating residential area rental rules.
   */
  router.get(
    '/applicants/validate-rental-rules/residential-area/:contactCode/:districtCode',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const res = await leasingAdapter.validateResidentialAreaRentalRules(
        ctx.params.contactCode,
        ctx.params.districtCode
      )

      if (!res.ok) {
        if (res.err.tag === 'no-housing-contract-in-the-area') {
          ctx.status = 403
          ctx.body = { reason: res.err.data, ...metadata }
          return
        }

        if (res.err.tag === 'not-found') {
          ctx.status = 404
          ctx.body = { reason: res.err.data, ...metadata }
          return
        }

        ctx.status = 500
        ctx.body = { error: 'An internal server error occured.', ...metadata }
        return
      }

      ctx.status = 200
      ctx.body = {
        content: res.data,
        ...metadata,
      }
    }
  )

  /**
   * @swagger
   * /applicants-with-listings/by-contact-code/{contactCode}:
   *   get:
   *     summary: Get applicants with listings by contact code
   *     tags:
   *       - Lease service
   *     description: Retrieves applicants along with their listings based on the contact code.
   *     parameters:
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The contact code used to fetch applicants and their associated listings.
   *     responses:
   *       '200':
   *         description: Successful retrieval of applicants with their listings.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *     security:
   *       - bearerAuth: []
   */
  router.get(
    '/applicants-with-listings/by-contact-code/:contactCode',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const responseData =
        await leasingAdapter.getApplicantsAndListingByContactCode(
          ctx.params.contactCode
        )

      ctx.body = { content: responseData, ...metadata }
    }
  )

  /**
   * @swagger
   * /applicants/{contactCode}/{listingId}:
   *   get:
   *     summary: Get applicant by contact code and listing ID
   *     tags:
   *       - Lease service
   *     description: Retrieves an applicant by their contact code and listing ID.
   *     parameters:
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The contact code of the applicant.
   *       - in: path
   *         name: listingId
   *         required: true
   *         schema:
   *           type: string
   *         description: The ID of the listing associated with the applicant.
   *     responses:
   *       '200':
   *         description: Successful retrieval of the applicant.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *     security:
   *       - bearerAuth: []
   */
  router.get('/applicants/:contactCode/:listingId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { contactCode, listingId } = ctx.params
    const responseData =
      await leasingAdapter.getApplicantByContactCodeAndListingId(
        contactCode,
        listingId
      )

    ctx.body = { content: responseData, ...metadata }
  })

  /**
   * @swagger
   * /applicants/{applicantId}/by-manager:
   *   delete:
   *     summary: Withdraw applicant by manager
   *     tags:
   *       - Lease service
   *     description: Withdraws an applicant by the manager using the applicant ID.
   *     parameters:
   *       - in: path
   *         name: applicantId
   *         required: true
   *         schema:
   *           type: string
   *         description: The ID of the applicant to be withdrawn.
   *     responses:
   *       '200':
   *         description: Successful withdrawal of the applicant by manager.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 message:
   *                   type: string
   *                   example: Applicant successfully withdrawn by manager.
   *       '500':
   *         description: Internal server error. Failed to withdraw the applicant.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Error message describing the issue.
   *     security:
   *       - bearerAuth: []
   */
  router.delete('/applicants/:applicantId/by-manager', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const responseData = await leasingAdapter.withdrawApplicantByManager(
      ctx.params.applicantId
    )

    if (responseData.error) {
      ctx.status = 500 // Internal Server Error
      ctx.body = { error: responseData.error, ...metadata }
    } else {
      ctx.status = 200 // OK
      ctx.body = {
        message: 'Applicant successfully withdrawn by manager.',
        ...metadata,
      }
    }
  })

  /**
   * @swagger
   * /applicants/{applicantId}/by-user/{contactCode}:
   *   delete:
   *     summary: Withdraw applicant by user
   *     tags:
   *       - Lease service
   *     description: Withdraws an applicant by the user identified by contact code and applicant ID.
   *     parameters:
   *       - in: path
   *         name: applicantId
   *         required: true
   *         schema:
   *           type: string
   *         description: The ID of the applicant to be withdrawn.
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The contact code of the user initiating the withdrawal.
   *     responses:
   *       '200':
   *         description: Successful withdrawal of the applicant by user.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 message:
   *                   type: string
   *                   example: Applicant successfully withdrawn by user.
   *       '500':
   *         description: Internal server error. Failed to withdraw the applicant.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Error message describing the issue.
   *     security:
   *       - bearerAuth: []
   */
  router.delete(
    '/applicants/:applicantId/by-user/:contactCode',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const responseData = await leasingAdapter.withdrawApplicantByUser(
        ctx.params.applicantId,
        ctx.params.contactCode
      )

      if (responseData.error) {
        ctx.status = 500 // Internal Server Error
        ctx.body = { error: responseData.error, ...metadata }
      } else {
        ctx.status = 200 // OK
        ctx.body = {
          message: 'Applicant successfully withdrawn by user.',
          ...metadata,
        }
      }
    }
  )

  /**
   * @swagger
   * /contacts/{contactCode}/application-profile:
   *   get:
   *     summary: Gets an application profile by contact code
   *     description: Retrieve application profile information by contact code.
   *     tags:
   *       - Lease service
   *     parameters:
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The contact code associated with the application profile.
   *     responses:
   *       200:
   *         description: Successfully retrieved application profile.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 data:
   *                   type: object
   *                   description: The application profile data.
   *       404:
   *         description: Not found.
   *       500:
   *         description: Internal server error. Failed to retrieve application profile information.
   */

  router.get('/contacts/:contactCode/application-profile', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const profile = await leasingAdapter.getApplicationProfileByContactCode(
      ctx.params.contactCode
    )

    if (!profile.ok) {
      if (profile.err === 'not-found') {
        ctx.status = 404
        ctx.body = { error: 'not-found', ...metadata }
        return
      }

      ctx.status = 500
      ctx.body = { error: 'unknown', ...metadata }
      return
    }

    ctx.status = 200
    ctx.body = {
      content: profile.data satisfies z.infer<
        typeof schemas.client.applicationProfile.GetApplicationProfileResponseData
      >,

      ...metadata,
    }
  })

  /**
   * @swagger
   * /contacts/{contactCode}/application-profile/admin:
   *   post:
   *     summary: Creates or updates an application profile by contact code
   *     description: Create or update application profile information by contact code.
   *     tags:
   *       - Lease service
   *     parameters:
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The contact code associated with the application profile.
   *     requestBody:
   *       required: true
   *       content:
   *          application/json:
   *             schema:
   *               type: object
   *       properties:
   *         numAdults:
   *           type: number
   *           description: Number of adults in the current housing.
   *         numChildren:
   *           type: number
   *           description: Number of children in the current housing.
   *     responses:
   *       200:
   *         description: Successfully updated application profile.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 data:
   *                   type: object
   *                   description: The application profile data.
   *       201:
   *         description: Successfully created application profile.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 data:
   *                   type: object
   *                   description: The application profile data.
   *       500:
   *         description: Internal server error. Failed to update application profile information.
   */

  type UpdateAdminApplicationProfileRequestParams = z.infer<
    typeof schemas.admin.applicationProfile.UpdateApplicationProfileRequestParams
  >

  router.post(
    '/contacts/:contactCode/application-profile/admin',
    parseRequestBody(
      schemas.admin.applicationProfile.UpdateApplicationProfileRequestParams
    ),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      // TODO: Something wrong with parseRequestBody types.
      // Body should be inferred from middleware
      const body = ctx.request
        .body as UpdateAdminApplicationProfileRequestParams

      const getApplicationProfile =
        await leasingAdapter.getApplicationProfileByContactCode(
          ctx.params.contactCode
        )

      if (
        !getApplicationProfile.ok &&
        getApplicationProfile.err !== 'not-found'
      ) {
        ctx.status = 500
        ctx.body = { error: 'unknown', ...metadata }
        return
      }

      const createOrUpdate =
        await leasingAdapter.createOrUpdateApplicationProfileByContactCode(
          ctx.params.contactCode,
          makeAdminApplicationProfileRequestParams(
            body,
            getApplicationProfile.ok ? getApplicationProfile.data : undefined
          )
        )

      if (!createOrUpdate.ok) {
        ctx.status = 500
        ctx.body = { error: 'unknown', ...metadata }
        return
      }

      ctx.status = createOrUpdate.statusCode ?? 200
      ctx.body = {
        content:
          schemas.admin.applicationProfile.UpdateApplicationProfileResponseData.parse(
            createOrUpdate.data
          ),
        ...metadata,
      }
    }
  )

  /**
   * @swagger
   * /contacts/{contactCode}/application-profile/client:
   *   post:
   *     summary: Creates or updates an application profile by contact code
   *     description: Create or update application profile information by contact code.
   *     tags:
   *       - Lease service
   *     parameters:
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The contact code associated with the application profile.
   *     requestBody:
   *       required: true
   *       content:
   *          application/json:
   *             schema:
   *               type: object
   *       properties:
   *         numAdults:
   *           type: number
   *           description: Number of adults in the current housing.
   *         numChildren:
   *           type: number
   *           description: Number of children in the current housing.
   *     responses:
   *       200:
   *         description: Successfully updated application profile.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 data:
   *                   type: object
   *                   description: The application profile data.
   *       201:
   *         description: Successfully created application profile.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 data:
   *                   type: object
   *                   description: The application profile data.
   *       500:
   *         description: Internal server error. Failed to update application profile information.
   */
  router.post(
    '/contacts/:contactCode/application-profile/client',
    parseRequestBody(
      schemas.client.applicationProfile.UpdateApplicationProfileRequestParams
    ),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      // TODO: Something wrong with parseRequestBody types.
      // Body should be inferred from middleware
      const body = ctx.request.body as z.infer<
        typeof schemas.client.applicationProfile.UpdateApplicationProfileRequestParams
      >

      const getApplicationProfile =
        await leasingAdapter.getApplicationProfileByContactCode(
          ctx.params.contactCode
        )

      if (
        !getApplicationProfile.ok &&
        getApplicationProfile.err !== 'not-found'
      ) {
        ctx.status = 500
        ctx.body = { error: 'unknown', ...metadata }
        return
      } else {
        const createOrUpdate =
          await leasingAdapter.createOrUpdateApplicationProfileByContactCode(
            ctx.params.contactCode,
            makeClientApplicationProfileRequestParams(
              body,
              getApplicationProfile.ok ? getApplicationProfile.data : undefined
            )
          )

        if (!createOrUpdate.ok) {
          ctx.status = 500
          ctx.body = { error: 'unknown', ...metadata }
          return
        }

        ctx.status = createOrUpdate.statusCode ?? 200
        ctx.body = {
          content:
            schemas.client.applicationProfile.UpdateApplicationProfileResponseData.parse(
              createOrUpdate.data
            ),
          ...metadata,
        }
      }
    }
  )

  /**
   * @swagger
   * /contacts/{contactCode}/{rentalObjectCode}/verify-application:
   *   get:
   *     summary: Validate max num residents.
   *     description: Checks if application is allowed based on current number of residents.
   *     tags:
   *       - Lease service
   *     parameters:
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The contact code associated with the application profile.
   *       - in: path
   *         name: rentalObjectCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The rental object code associated with the rental property.
   *     responses:
   *       200:
   *         description: Application allowed.
   *       403:
   *         description: Application not allowed.
   *       404:
   *         description: Not found.
   *       500:
   *         description: Internal server error. Failed to retrieve application profile information.
   */
  router.get(
    '/contacts/:contactCode/:rentalObjectCode/verify-application',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const applicationProfile =
        await leasingAdapter.getApplicationProfileByContactCode(
          ctx.params.contactCode
        )

      if (!applicationProfile.ok) {
        if (applicationProfile.err === 'not-found') {
          ctx.status = 404
          ctx.body = { reason: 'Application profile not found', ...metadata }
          return
        } else {
          ctx.status = 500
          ctx.body = { error: 'Error getting application profile', ...metadata }
          return
        }
      }

      const rentalPropertyInfo =
        await propertyManagementAdapter.getApartmentRentalPropertyInfo(
          ctx.params.rentalObjectCode
        )

      if (!rentalPropertyInfo.ok) {
        if (rentalPropertyInfo.err === 'not-found') {
          ctx.status = 404
          ctx.body = { reason: 'Rental property info not found', ...metadata }
          return
        } else {
          ctx.status = 500
          ctx.body = {
            error: 'Error getting rental property info',
            ...metadata,
          }
          return
        }
      }

      const isAllowedApplication = isAllowedNumResidents(
        rentalPropertyInfo.data.roomTypeCode,
        applicationProfile.data.numAdults + applicationProfile.data.numChildren
      )

      if (!isAllowedApplication) {
        ctx.status = 403
        ctx.body = {
          reason: 'Too many residents for this rental property',
          ...metadata,
        }
        return
      }

      ctx.status = 200
      ctx.body = { ...metadata }
    }
  )

  /**
   * @swagger
   * /parking-spaces/{parkingSpaceId}/leases:
   *   post:
   *     summary: Create lease for an external parking space
   *     tags:
   *       - Lease service
   *     description: Creates a new lease for the specified external parking space.
   *     parameters:
   *       - in: path
   *         name: parkingSpaceId
   *         required: true
   *         schema:
   *           type: string
   *         description: ID of the parking space for which the lease is being created.
   *       - in: body
   *         name: Lease details
   *         required: true
   *         description: Lease information including contact ID and start date.
   *         schema:
   *           type: object
   *           required:
   *             - contactId
   *             - startDate
   *           properties:
   *             contactId:
   *               type: string
   *               description: ID of the contact associated with the lease.
   *             startDate:
   *               type: string
   *               format: date-time
   *               description: Start date of the lease.
   *     responses:
   *       '200':
   *         description: Lease successfully created
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     leaseId:
   *                       type: string
   *                     message:
   *                       type: string
   *                     creditCheckType:
   *                       type: string
   *                       enum: [extern, intern]
   *                     vat:
   *                       type: object
   *                       description: >
   *                         Whether the lease got VAT, and why. No VAT when the
   *                         tenant has a current or upcoming housing contract
   *                         in the parking space's residential area.
   *                       properties:
   *                         includeVAT:
   *                           type: boolean
   *                         reason:
   *                           type: string
   *                           enum:
   *                             - housing-contract-in-area
   *                             - no-housing-contract-in-area
   *                             - not-a-tenant
   *       '400':
   *         description: Bad request
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 message:
   *                   type: string
   *                   example: Parking space id is missing. It needs to be passed in the url.
   *       '409':
   *         description: >
   *           The rental object is not available from the start date, so no
   *           lease was created. error is rental-object-not-available.
   *       '500':
   *         description: >
   *           Internal server error. error is get-tenant-failed when the
   *           applicant's housing contracts could not be fetched to decide VAT;
   *           no lease was created then.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   enum:
   *                     - get-tenant-failed
   *                     - fetch-invoices-failed
   *                     - create-lease-failed
   *                     - internal-error
   *                 content:
   *                   type: object
   *                   properties:
   *                     message:
   *                       type: string
   *       '503':
   *         description: The internal credit check could not be done because invoices are temporarily unavailable (error fetch-invoices-failed), or the parking space's rent and vacancy date could not be fetched (error service-unavailable). Trying again later may work.
   *     security:
   *       - bearerAuth: []
   */
  router.post('/parking-spaces/:parkingSpaceId/leases', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const parkingSpaceId = ctx.params.parkingSpaceId

    if (!parkingSpaceId) {
      ctx.status = 400
      ctx.body = {
        message:
          'Parking space id is missing. It needs to be passed in the url.',
        ...metadata,
      }
      return
    }

    // Accept both contactId and contactCode for backward compatibility
    const contactId = ctx.request.body.contactId || ctx.request.body.contactCode

    if (!contactId) {
      ctx.status = 400
      ctx.body = {
        reason:
          'Contact id/code is missing. It needs to be passed in the body (contactId or contactCode)',
        ...metadata,
      }
      return
    }

    const startDate = ctx.request.body.startDate
    const triggeredBy =
      ctx.state.user?.name ?? ctx.state.user?.preferred_username

    try {
      const result = await createLeaseForExternalParkingSpace(
        parkingSpaceId,
        contactId,
        startDate,
        triggeredBy
      )
      ctx.status = result.httpStatus
      ctx.body =
        result.processStatus === ProcessStatus.successful
          ? { content: result.response, ...metadata }
          : { error: result.error, content: result.response, ...metadata }
    } catch (error) {
      logger.error(error, 'Error')
      ctx.status = 500
      ctx.body = { error: 'A technical error has occured', ...metadata }
    }
  })

  /**
   * @swagger
   * /parking-spaces/{parkingSpaceId}/note-of-interests:
   *   post:
   *     summary: Create a note of interest for an internal parking space
   *     tags:
   *       - Lease service
   *     description: Creates a new note of interest for the specified internal parking space.
   *     parameters:
   *       - in: path
   *         name: parkingSpaceId
   *         required: true
   *         schema:
   *           type: string
   *         description: ID of the parking space for which the note of interest is being created.
   *       - in: body
   *         name: Note of interest details
   *         required: true
   *         description: Note of interest information including contact code and application type.
   *         schema:
   *           type: object
   *           required:
   *             - contactCode
   *           properties:
   *             contactCode:
   *               type: string
   *               description: Code of the contact associated with the note of interest.
   *             applicationType:
   *               type: string
   *               description: Optional. Type of application for the note of interest.
   *     responses:
   *       '201':
   *         description: Note of interest successfully created
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *       '400':
   *         description: Bad request
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 message:
   *                   type: string
   *                   example: Contact code is missing. It needs to be passed in the body (contactCode)
   *       '403':
   *         description: The applicant may not rent a scored parking space. errorCode applicant-not-tenant when they have no current or upcoming lease, or housing-contract-terminated when they have given notice on their only housing contract and have no upcoming one.
   *       '500':
   *         description: Internal server error
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 message:
   *                   type: string
   *                   example: A technical error has occured.
   *       '503':
   *         description: The internal credit check could not be done because invoices are temporarily unavailable, or the parking space's rent and vacancy date could not be fetched (errorCode service-unavailable). Trying again later may work.
   *     security:
   *       - bearerAuth: []
   */
  router.post(
    '/parking-spaces/:parkingSpaceId/note-of-interests',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const parkingSpaceId = ctx.params.parkingSpaceId

      const contactCode = ctx.request.body.contactCode

      if (!contactCode) {
        ctx.status = 400
        ctx.body = {
          reason:
            'Contact code is missing. It needs to be passed in the body (contactCode)',
          ...metadata,
        }
        return
      }

      const applicationType = ctx.request.body.applicationType
      if (applicationType && applicationType == '') {
        ctx.status = 400
        ctx.body = {
          reason:
            'Application type is missing. It needs to be passed in the body (applicationType)',
          ...metadata,
        }
        return
      }

      try {
        const result =
          await internalParkingSpaceProcesses.createNoteOfInterestForInternalParkingSpace(
            parkingSpaceId,
            contactCode,
            applicationType
          )
        ctx.status = result.httpStatus
        ctx.body = { content: result.response, ...metadata }
      } catch (err) {
        logger.error({ err }, 'Error when creating note of interest')
        ctx.status = 500
        ctx.body = { error: 'A technical error has occured', ...metadata }
      }
    }
  )
}
