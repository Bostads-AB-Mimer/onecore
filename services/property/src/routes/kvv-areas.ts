import KoaRouter from '@koa/router'
import { generateRouteMetadata, logger } from '@onecore/utilities'
import { z } from 'zod'

import {
  listKvvAreas,
  listRentalIdsInKvvArea,
  resolveKvvArea,
  updateKvvAreaResponsible,
} from '../adapters/kvv-area-adapter'
import { parseRequest } from '../middleware/parse-request'
import {
  KvvAreaSchema,
  KvvAreaWithCostCenterSchema,
  PatchKvvAreaResponsibleSchema,
  PropertyKvvAreaLookupSchema,
  ResolveKvvAreaQuerySchema,
} from '../types/kvv-area'

const RentalObjectsQuerySchema = z.object({
  type: z.enum(['parking-space']),
})

const QuerySchema = z.object({
  responsibleUserId: z
    .union([z.string(), z.array(z.string())])
    .transform((val) => (Array.isArray(val) ? val : [val]))
    .optional(),
})

const PathParamsSchema = z.object({ id: z.string().uuid() })

const formatZodIssues = (error: z.ZodError) =>
  error.issues.map(({ message, path }) => ({ message, path }))

/**
 * @swagger
 * openapi: 3.0.0
 * tags:
 *   - name: Kvv Areas
 *     description: Operations related to OneCore kvv-areas (förvaltningsområden)
 */
export const routes = (router: KoaRouter) => {
  /**
   * @swagger
   * /kvv-areas:
   *   get:
   *     summary: List kvv-areas (förvaltningsområden) with their cost center
   *     description: |
   *       Returns every kvv-area with its cost center (distrikt) and the
   *       responsible kvartersvärd as a Keycloak user id. When one or more
   *       `responsibleUserId` query params are given, only areas whose
   *       responsible is one of those users are returned. Keycloak user details
   *       are NOT expanded here — that composition happens in core.
   *     tags:
   *       - Kvv Areas
   *     parameters:
   *       - in: query
   *         name: responsibleUserId
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *         description: Keycloak user ids (repeatable). Omit to list all areas.
   *     responses:
   *       200:
   *         description: List of kvv-areas
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/KvvAreaWithCostCenter'
   *       400:
   *         description: Invalid query parameters
   *       500:
   *         description: Internal server error
   */
  router.get('(.*)/kvv-areas', async (ctx) => {
    const metadata = generateRouteMetadata(ctx, ['responsibleUserId'])
    const parsed = QuerySchema.safeParse(ctx.query)
    if (!parsed.success) {
      ctx.status = 400
      ctx.body = { reason: 'Invalid query parameters', ...metadata }
      return
    }
    try {
      const areas = await listKvvAreas({
        responsibleUserIds: parsed.data.responsibleUserId,
      })
      ctx.body = {
        content: z.array(KvvAreaWithCostCenterSchema).parse(areas),
        ...metadata,
      }
    } catch (err) {
      logger.error({ err }, 'kvv-areas.get')
      ctx.status = 500
      const errorMessage = err instanceof Error ? err.message : 'unknown error'
      ctx.body = { reason: errorMessage, ...metadata }
    }
  })

  /**
   * @swagger
   * /kvv-areas/resolve:
   *   get:
   *     summary: Resolve the KVV-area (förvaltningsområde) and cost center of a location
   *     description: |
   *       Location-level lookup that honours split properties: if the
   *       location's building carries a row in `onecore_kvv_area_exception`,
   *       that area wins; otherwise the property's `onecore_property_kvv_area`
   *       link applies. The location is given as exactly one of `rentalId`
   *       (lägenhet, bilplats, lokal), `buildingCode` (facilities and
   *       building-level errands) or `propertyCode` (markyta objects and
   *       property-level errands). Rental ids and building codes are resolved
   *       to their property via Xpand. Send the most specific key you have;
   *       the keys are not combined since they may disagree. Returns 404 when
   *       the location is unknown or nothing resolves.
   *     tags:
   *       - Kvv Areas
   *     parameters:
   *       - in: query
   *         name: rentalId
   *         schema:
   *           type: string
   *         description: Rental object id (Xpand `hyresid`).
   *       - in: query
   *         name: buildingCode
   *         schema:
   *           type: string
   *         description: Building code (Xpand `bygcode`).
   *       - in: query
   *         name: propertyCode
   *         schema:
   *           type: string
   *         description: Property code (Xpand `Property.code`).
   *     responses:
   *       200:
   *         description: The location's KVV-area, cost center and responsible.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/PropertyKvvAreaLookup'
   *       400:
   *         description: Not exactly one of rentalId, buildingCode or propertyCode was given.
   *       404:
   *         description: Unknown location, or no KVV-area resolves for it.
   *       500:
   *         description: Internal server error.
   */
  router.get('(.*)/kvv-areas/resolve', async (ctx) => {
    const metadata = generateRouteMetadata(ctx, [
      'rentalId',
      'propertyCode',
      'buildingCode',
    ])
    const parsed = ResolveKvvAreaQuerySchema.safeParse(ctx.query)
    if (!parsed.success) {
      ctx.status = 400
      ctx.body = {
        reason: 'Invalid query parameters',
        data: formatZodIssues(parsed.error),
        ...metadata,
      }
      return
    }

    try {
      const lookup = await resolveKvvArea(parsed.data)

      if (!lookup) {
        ctx.status = 404
        ctx.body = {
          reason: 'Location has no KVV-area',
          code: 'KVV_AREA_NOT_FOUND',
          ...metadata,
        }
        return
      }

      ctx.body = {
        content: PropertyKvvAreaLookupSchema.parse(lookup),
        ...metadata,
      }
    } catch (err) {
      logger.error({ err, query: parsed.data }, 'kvv-areas.resolve')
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
   * /kvv-areas/{code}/rental-objects:
   *   get:
   *     summary: List the rental ids of the parking spaces in a KVV-area
   *     description: |
   *       Returns the rental ids (Xpand `hyresid`) of the parking spaces that
   *       lie in the KVV-area with the given code. Like /kvv-areas/resolve, a
   *       building's row in `onecore_kvv_area_exception` wins over its
   *       property's `onecore_property_kvv_area` link. An area without parking
   *       spaces gives an empty list.
   *     tags:
   *       - Kvv Areas
   *     parameters:
   *       - in: path
   *         name: code
   *         required: true
   *         schema:
   *           type: string
   *         description: The KVV-area code, e.g. 61150.
   *       - in: query
   *         name: type
   *         required: true
   *         schema:
   *           type: string
   *           enum: [parking-space]
   *         description: Which rental objects to list. Only parking spaces today.
   *     responses:
   *       200:
   *         description: The rental ids in the area.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     type: string
   *       400:
   *         description: Missing or unsupported type.
   *       404:
   *         description: No KVV-area has the code.
   *       500:
   *         description: Internal server error.
   */
  router.get('(.*)/kvv-areas/:code/rental-objects', async (ctx) => {
    const metadata = generateRouteMetadata(ctx, ['type'])
    const type = RentalObjectsQuerySchema.safeParse(ctx.query)
    if (!type.success) {
      ctx.status = 400
      ctx.body = {
        reason: 'Invalid query parameters',
        code: 'INVALID_TYPE',
        data: formatZodIssues(type.error),
        ...metadata,
      }
      return
    }

    try {
      const rentalIds = await listRentalIdsInKvvArea(
        ctx.params.code,
        type.data.type
      )

      if (!rentalIds) {
        ctx.status = 404
        ctx.body = {
          reason: 'KVV-area not found',
          code: 'KVV_AREA_NOT_FOUND',
          ...metadata,
        }
        return
      }

      ctx.body = { content: rentalIds, ...metadata }
    } catch (err) {
      logger.error({ err, code: ctx.params.code }, 'kvv-areas.rental-objects')
      ctx.status = 500
      ctx.body = {
        reason: 'Internal server error',
        code: 'KVV_AREA_RENTAL_OBJECTS_FAILED',
        ...metadata,
      }
    }
  })

  /**
   * @swagger
   * /kvv-areas/{id}/responsible:
   *   patch:
   *     summary: Update the responsible kvartersvärd for a KVV area
   *     description: |
   *       Sets `responsible_keycloak_user_id` for the given KVV area and stamps
   *       `updated_by`. Target-user role validation happens in core; this
   *       endpoint trusts the caller.
   *     tags:
   *       - Kvv Areas
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [keycloakUserId, updatedBy]
   *             properties:
   *               keycloakUserId:
   *                 type: string
   *                 format: uuid
   *               updatedBy:
   *                 type: string
   *     responses:
   *       200:
   *         description: Updated KVV area
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/KvvArea'
   *       400:
   *         description: Invalid id or body
   *       404:
   *         description: KVV area not found
   *       500:
   *         description: Internal server error
   */
  router.patch(
    '(.*)/kvv-areas/:id/responsible',
    parseRequest({ body: PatchKvvAreaResponsibleSchema }),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const params = PathParamsSchema.safeParse(ctx.params)
      if (!params.success) {
        ctx.status = 400
        ctx.body = {
          status: 'error with request params',
          data: formatZodIssues(params.error),
        }
        return
      }

      const { keycloakUserId, updatedBy } = ctx.request.parsedBody

      try {
        const result = await updateKvvAreaResponsible(params.data.id, {
          responsibleKeycloakUserId: keycloakUserId,
          updatedBy,
        })

        if (!result.ok) {
          ctx.status = 404
          ctx.body = { reason: 'KVV area not found', ...metadata }
          return
        }

        ctx.body = {
          content: KvvAreaSchema.parse(result.data),
          ...metadata,
        }
      } catch (err) {
        logger.error(
          { err, id: params.data.id },
          'kvv-areas.route.updateResponsible'
        )
        ctx.status = 500
        ctx.body = { reason: 'Internal server error', ...metadata }
      }
    }
  )
}
