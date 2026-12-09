/**
 * All adapters such as database clients etc. should go into subfolders of the service,
 * not in a general top-level adapter folder to avoid service interdependencies (but of
 * course, there are always exceptions).
 */
import KoaRouter from '@koa/router'
import { generateRouteMetadata, logger } from '@onecore/utilities'
import { z } from 'zod'

import {
  getProperties,
  getPropertiesWithAreaRefs,
  getPropertyByCode,
  getPropertyValuesByPropertyObjectId,
  searchProperties,
} from '../adapters/property-adapter'
import {
  getKvvAreaByPropertyCode,
  getKvvAreasByPropertyCodes,
  upsertPropertyKvvArea,
} from '../adapters/kvv-area-adapter'
import { withAreas } from '../utils/property-areas'
import {
  propertiesQueryParamsSchema,
  PropertyDetailsSchema,
  PropertySchema,
} from '../types/property'
import {
  PutPropertyKvvAreaBodySchema,
  PropertyKvvAreaLinkSchema,
  PropertyKvvAreaLookupSchema,
} from '../types/kvv-area'
import { parseRequest } from '../middleware/parse-request'

/**
 * @swagger
 * openapi: 3.0.0
 * tags:
 *   - name: Properties
 *     description: Operations related to properties
 */
export const routes = (router: KoaRouter) => {
  /**
   * @swagger
   * /properties:
   *   get:
   *     summary: Get a list of all properties belonging to a company
   *     description: |
   *       Retrieves a list of all real estate properties belonging to a specific company.
   *       Can be filtered by tract if provided. Returns basic property information
   *       including property ID, code, tract, and designation.
   *
   *       With includeAreas=true each property also gets an `areas` object with
   *       its cost center (distrikt), KVV-area, market area and city district
   *       (stadsdel). A level the property has no link to is null. Use the
   *       codes to match areas across environments; the ids differ between them.
   *       A KVV-area has no name (name is null): use its code as the name.
   *       A split property (some buildings excepted into another KVV-area) gets
   *       the property's own KVV-area and cost center; the excepted buildings
   *       are not reflected.
   *     tags:
   *       - Properties
   *     parameters:
   *       - in: query
   *         name: companyCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The code of the company that owns the properties.
   *       - in: query
   *         name: tract
   *         schema:
   *           type: string
   *         description: Optional filter to get properties in a specific tract.
   *       - in: query
   *         name: includeAreas
   *         schema:
   *           type: boolean
   *         description: When true, each property includes its areas. Only true or false is accepted.
   *     responses:
   *       200:
   *         description: Successfully retrieved list of properties.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     allOf:
   *                       - $ref: '#/components/schemas/Property'
   *                       - type: object
   *                         properties:
   *                           areas:
   *                             $ref: '#/components/schemas/PropertyAreas'
   *       400:
   *         description: Invalid query parameters.
   *       500:
   *         description: Internal server error.
   */
  router.get(
    '(.*)/properties',
    parseRequest({ query: propertiesQueryParamsSchema }),
    async (ctx) => {
      const { companyCode, tract, includeAreas } = ctx.request.parsedQuery

      const metadata = generateRouteMetadata(ctx)

      try {
        if (!includeAreas) {
          ctx.body = { content: await getProperties(companyCode, tract) }
          return
        }

        const rows = await getPropertiesWithAreaRefs(companyCode, tract)
        const kvvAreasByCode = await getKvvAreasByPropertyCodes(
          rows.map((row) => row.code)
        )
        ctx.body = { content: withAreas(rows, kvvAreasByCode) }
      } catch (err) {
        ctx.status = 500
        const errorMessage =
          err instanceof Error ? err.message : 'unknown error'
        ctx.body = { reason: errorMessage, ...metadata }
      }
    }
  )

  /**
   * @swagger
   * /properties/search:
   *   get:
   *     summary: Search properties
   *     description: |
   *       Retrieves a list of all real estate properties by name.
   *     tags:
   *       - Properties
   *     parameters:
   *       - in: query
   *         name: q
   *         schema:
   *           type: string
   *         description: The search query.
   *     responses:
   *       200:
   *         description: Successfully retrieved list of properties.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/Property'
   *       400:
   *         description: Invalid query parameters.
   *       500:
   *         description: Internal server error.
   */
  const PropertySearchQueryParamsSchema = z.object({
    q: z.string().min(3),
  })

  router.get(
    '(.*)/properties/search',
    parseRequest({ query: PropertySearchQueryParamsSchema }),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const { q } = ctx.request.parsedQuery

      try {
        const properties = await searchProperties(q)

        const responseContent = properties.map(
          (p): z.infer<typeof PropertySchema> => ({
            id: p.id,
            code: p.code,
            designation: p.designation ?? '',
            tract: p.tract ?? '',
            municipality: p.municipality ?? '',
            block: p.block ?? '',
            sector: p.sector,
            propertyIndexNumber: p.propertyIndexNumber,
            congregation: p.congregation ?? '',
            builtStatus: p.builtStatus,
            separateAssessmentUnit: p.separateAssessmentUnit,
            consolidationNumber: p.consolidationNumber ?? '',
            ownershipType: p.ownershipType,
            registrationDate: p.registrationDate?.toISOString() ?? null,
            acquisitionDate: p.acquisitionDate?.toISOString() ?? null,
            isLeasehold: p.isLeasehold,
            area: p.area ?? '',
            purpose: p.purpose ?? '',
            buildingType: p.buildingType ?? '',
            propertyTaxNumber: p.propertyTaxNumber ?? '',
            mainPartAssessedValue: p.mainPartAssessedValue,
            includeInAssessedValue: p.includeInAssessedValue,
            grading: p.grading,
            deleteMark: p.deleteMark,
            fromDate: p.fromDate,
            toDate: p.toDate,
            timestamp: p.timestamp,
            propertyObjectId: p.propertyObjectId,
            marketAreaId: p.marketAreaId ?? '',
            districtId: p.districtId ?? '',
            propertyDesignationId: p.propertyDesignationId ?? '',
            valueAreaId: p.valueAreaId,
            leaseholdTerminationDate:
              p.leaseholdTerminationDate?.toISOString() ?? null,
          })
        )

        ctx.body = {
          content: responseContent,
          ...metadata,
        }
      } catch (err) {
        ctx.status = 500
        const errorMessage =
          err instanceof Error ? err.message : 'unknown error'
        ctx.body = { reason: errorMessage, ...metadata }
      }
    }
  )

  /**
   * @swagger
   * /properties/{code}:
   *   get:
   *     summary: Get detailed information about a specific property
   *     description: |
   *       Retrieves comprehensive information about a real estate property using its unique code.
   *       Returns detailed property information including property code, tract, designation,
   *       and associated property objects.
   *     tags:
   *       - Properties
   *     parameters:
   *       - in: path
   *         name: code
   *         required: true
   *         schema:
   *           type: string
   *         description: The code of the property.
   *     responses:
   *       200:
   *         description: Successfully retrieved the property.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/PropertyDetails'
   *       404:
   *         description: Property not found
   *       500:
   *         description: Internal server error
   */
  router.get('(.*)/properties/:code', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const code = ctx.params.code

    try {
      const property = await getPropertyByCode(code)

      if (!property) {
        ctx.status = 404
        return
      }

      // Fetch property values such as BOA etc.
      const propertyValues =
        (await getPropertyValuesByPropertyObjectId(
          property.propertyObjectId
        )) || []

      const mappedResponse = {
        ...property,
        propertyValues,
      }

      ctx.body = {
        content: PropertyDetailsSchema.parse(mappedResponse),
        ...metadata,
      }
    } catch (err) {
      ctx.status = 500
      const errorMessage = err instanceof Error ? err.message : 'unknown error'
      ctx.body = { reason: errorMessage, ...metadata }
    }
  })

  /**
   * @swagger
   * /properties/{code}/kvv-area:
   *   get:
   *     summary: Get the KVV-area (förvaltningsområde) and cost center of a property
   *     description: |
   *       Reverse lookup from a property code to the KVV-area it is linked to in
   *       `onecore_property_kvv_area`, the cost center (distrikt) that area
   *       belongs to, and the responsible kvartersvärd (as a Keycloak user id).
   *       Returns 404 when the property has no KVV-area link.
   *
   *       **Deprecated.** Answers the property default only and ignores
   *       building-level exceptions on split properties. Use
   *       `GET /kvv-areas/resolve` instead. Kept until Odoo has moved over.
   *     deprecated: true
   *     tags:
   *       - Properties
   *     parameters:
   *       - in: path
   *         name: code
   *         required: true
   *         schema:
   *           type: string
   *         description: The property code (Xpand `Property.code`).
   *     responses:
   *       200:
   *         description: The property's KVV-area, cost center and responsible.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/PropertyKvvAreaLookup'
   *       404:
   *         description: The property has no KVV-area link.
   *       500:
   *         description: Internal server error.
   */
  // Deprecated: property default only, blind to split-property exceptions.
  // Remove once Odoo calls GET /kvv-areas/resolve (its only caller).
  router.get('(.*)/properties/:code/kvv-area', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const propertyCode = ctx.params.code

    try {
      const lookup = await getKvvAreaByPropertyCode(propertyCode)

      if (!lookup) {
        ctx.status = 404
        ctx.body = {
          reason: 'Property has no KVV-area',
          code: 'PROPERTY_KVV_AREA_NOT_FOUND',
          ...metadata,
        }
        return
      }

      ctx.body = {
        content: PropertyKvvAreaLookupSchema.parse(lookup),
        ...metadata,
      }
    } catch (err) {
      logger.error({ err, propertyCode }, 'properties.getKvvAreaByPropertyCode')
      ctx.status = 500
      ctx.body = {
        reason: 'Internal server error',
        code: 'KVV_AREA_LOOKUP_FAILED',
        ...metadata,
      }
    }
  })

  /**
   * @swagger
   * /properties/{code}/kvv-area:
   *   put:
   *     summary: Set the KVV-area (förvaltningsområde) membership of a property
   *     description: |
   *       Upserts the property → KVV-area link in `onecore_property_kvv_area`.
   *       Cross-cost-center moves are allowed without validation: the target
   *       KVV-area does not have to belong to the same cost center the property
   *       was previously associated with.
   *     tags:
   *       - Properties
   *     parameters:
   *       - in: path
   *         name: code
   *         required: true
   *         schema:
   *           type: string
   *         description: The property code (Xpand `Property.code`).
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [kvvAreaId]
   *             properties:
   *               kvvAreaId:
   *                 type: string
   *                 format: uuid
   *               updatedBy:
   *                 type: string
   *                 description: |
   *                   Identifier of the user performing the change. Stored in
   *                   `updated_by` for audit. Typically the Keycloak
   *                   preferred_username forwarded by core.
   *     responses:
   *       200:
   *         description: Link upserted successfully.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/PropertyKvvAreaLink'
   *       400:
   *         description: Invalid request body.
   *       404:
   *         description: Property or KVV-area not found.
   *       500:
   *         description: Internal server error.
   */
  router.put(
    '(.*)/properties/:code/kvv-area',
    parseRequest({ body: PutPropertyKvvAreaBodySchema }),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const propertyCode = ctx.params.code
      const { kvvAreaId, updatedBy } = ctx.request.parsedBody

      const result = await upsertPropertyKvvArea({
        propertyCode,
        kvvAreaId,
        updatedBy,
      })

      if (!result.ok) {
        if (result.err === 'kvv-area-not-found') {
          ctx.status = 404
          ctx.body = {
            reason: 'KVV-area not found',
            code: 'KVV_AREA_NOT_FOUND',
            ...metadata,
          }
          return
        }
        if (result.err === 'property-not-found') {
          ctx.status = 404
          ctx.body = {
            reason: 'Property not found',
            code: 'PROPERTY_NOT_FOUND',
            ...metadata,
          }
          return
        }
        ctx.status = 500
        ctx.body = { reason: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: PropertyKvvAreaLinkSchema.parse(result.data),
        ...metadata,
      }
    }
  )
}
