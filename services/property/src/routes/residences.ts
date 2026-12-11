import KoaRouter from '@koa/router'
import {
  logger,
  generateRouteMetadata,
  buildPaginatedResponse,
  setExcelDownloadHeaders,
  createExcelFromPaginated,
  formatDateForExcel,
} from '@onecore/utilities'
import { z } from 'zod'

import {
  getResidenceSizeByRentalId,
  getResidencesByBuildingCode,
  getResidencesByBuildingCodeAndStaircaseCode,
  searchResidences,
  getResidenceByRentalId,
  getResidenceSummariesByBuildingCodeAndStaircaseCode,
  getRentalBlocksByRentalId,
  getAllRentalBlocks,
  searchRentalBlocks,
  getDistinctBlockReasons,
  getRentalIdsWithBlock,
  getRentalBlocksForRentalIds,
  upsertMalarEnergiFacilityId,
} from '../adapters/residence-adapter'
import { getResidenceMedia } from '../adapters/residence-media-adapter'
import {
  residencesQueryParamsSchema,
  ResidenceSchema,
  ResidenceSearchResult,
  GetResidenceByRentalIdResponse,
  ResidenceSummarySchema,
  RentalBlock,
  RentalBlockWithRentalObject,
  getAllRentalBlocksQueryParamsSchema,
  searchRentalBlocksQueryParamsSchema,
  exportRentalBlocksQueryParamsSchema,
  rentalIdsWithBlockQueryParamsSchema,
  rentalBlocksForRentalIdsQueryParamsSchema,
} from '../types/residence'
import { parseRequest } from '../middleware/parse-request'
import { property } from '@onecore/types'

/**
 * @swagger
 * openapi: 3.0.0
 * tags:
 *   - name: Residences
 *     description: Operations related to residences
 */
export const routes = (router: KoaRouter) => {
  /**
   * @swagger
   * /residences:
   *   get:
   *     summary: Get residences by building code, optionally filtered by staircase code.
   *     description: Returns all residences belonging to a specific building, optionally filtered by staircase code.
   *     tags:
   *       - Residences
   *     parameters:
   *       - in: query
   *         name: buildingCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The building code of the building.
   *       - in: query
   *         name: staircaseCode
   *         required: false
   *         schema:
   *           type: string
   *         description: The code of the staircase (optional).
   *     responses:
   *       200:
   *         description: Successfully retrieved the residences.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/Residence'
   *       400:
   *         description: Invalid query parameters.
   *       500:
   *         description: Internal server error.
   */

  type Residence = z.infer<typeof ResidenceSchema>
  router.get(
    ['(.*)/residences'],
    parseRequest({ query: residencesQueryParamsSchema }),
    async (ctx) => {
      const { buildingCode, staircaseCode } = ctx.request.parsedQuery

      const metadata = generateRouteMetadata(ctx)

      try {
        let dbResidences

        if (staircaseCode) {
          dbResidences = await getResidencesByBuildingCodeAndStaircaseCode(
            buildingCode,
            staircaseCode
          )
        } else {
          dbResidences = await getResidencesByBuildingCode(buildingCode)
        }

        const responseContent = dbResidences.map((v): Residence => ({
          code: v.code,
          id: v.id,
          name: v.name || '',
          deleted: Boolean(v.deleted),
          validityPeriod: { fromDate: v.fromDate, toDate: v.toDate },
        }))

        ctx.status = 200
        ctx.body = {
          content: ResidenceSchema.array().parse(responseContent),
          ...metadata,
        }
      } catch (err) {
        logger.error({ err }, 'residences route error')
        ctx.status = 500
        const errorMessage =
          err instanceof Error ? err.message : 'unknown error'
        ctx.body = { reason: errorMessage, ...metadata }
      }
    }
  )

  /**
   * @swagger
   * /residences/summary/by-building-code/{buildingCode}:
   *   get:
   *     summary: Get residences by building code, optionally filtered by staircase code.
   *     description: Returns all residences belonging to a specific building, optionally filtered by staircase code.
   *     tags:
   *       - Residences
   *     parameters:
   *       - in: path
   *         name: buildingCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The building code of the building.
   *       - in: query
   *         name: staircaseCode
   *         required: false
   *         schema:
   *           type: string
   *         description: The code of the staircase (optional).
   *     responses:
   *       200:
   *         description: Successfully retrieved the residences.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/ResidenceSummary'
   *       400:
   *         description: Invalid query parameters.
   *       500:
   *         description: Internal server error.
   */

  const ResidenceSummaryQueryParamsSchema = z.object({
    staircaseCode: z.string().optional(),
  })

  router.get(
    ['(.*)/residences/summary/by-building-code/:buildingCode'],
    parseRequest({ query: ResidenceSummaryQueryParamsSchema }),
    async (ctx) => {
      const { buildingCode } = ctx.params
      const { staircaseCode } = ctx.request.parsedQuery

      const metadata = generateRouteMetadata(ctx)

      try {
        let dbResidences

        dbResidences =
          await getResidenceSummariesByBuildingCodeAndStaircaseCode(
            buildingCode,
            staircaseCode
          )

        const responseContent = dbResidences.map(
          (v): z.infer<typeof ResidenceSummarySchema> => ({
            id: v.propertyObject.residence?.id || '',
            code: v.propertyObject.residence?.code || '',
            name: v.propertyObject.residence?.name || null,
            buildingCode: v.buildingCode || '',
            buildingName: v.buildingName || '',
            rentalId: v.rentalId || '',
            staircaseName: v.staircaseName || '',
            staircaseCode: v.staircaseCode || '',
            deleted: Boolean(v.propertyObject.residence?.deleted),
            validityPeriod: {
              fromDate: v.propertyObject.residence?.fromDate || null,
              toDate: v.propertyObject.residence?.toDate || null,
            },
            residenceType: {
              code: v.propertyObject.residence?.residenceType?.code || '',
              name: v.propertyObject.residence?.residenceType?.name || '',
              roomCount:
                v.propertyObject.residence?.residenceType?.roomCount || 0,
              kitchen: v.propertyObject.residence?.residenceType?.kitchen || 0,
            },
            quantityValues: v.propertyObject?.quantityValues || [],
            wheelchairAccessible: 0,
            hygieneFacility: null,
            elevator: v.propertyObject.residence?.elevator || null,
            floor: v.propertyObject.residence?.floor || '',
          })
        )

        ctx.status = 200
        ctx.body = {
          content: ResidenceSummarySchema.array().parse(responseContent),
          ...metadata,
        }
      } catch (err) {
        logger.error({ err }, 'residences route error')
        ctx.status = 500
        const errorMessage =
          err instanceof Error ? err.message : 'unknown error'
        ctx.body = { reason: errorMessage, ...metadata }
      }
    }
  )

  /**
   * @swagger
   * /residences/search:
   *   get:
   *     summary: Search residences
   *     description: |
   *       Searches for residences by rental ID or name. The search query is matched against both fields using a case-insensitive contains operation. Returns up to 10 results.
   *     tags:
   *       - Residences
   *     parameters:
   *       - in: query
   *         name: q
   *         schema:
   *           type: string
   *         description: The search query. Matches against rental ID or residence name.
   *     responses:
   *       200:
   *         description: Successfully retrieved list of residences.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/ResidenceSearchResult'
   *       400:
   *         description: Invalid query parameters.
   *       500:
   *         description: Internal server error.
   */
  const ResidenceSearchQueryParamsSchema = z.object({
    q: z.string().min(3),
  })

  router.get(
    '(.*)/residences/search',
    parseRequest({ query: ResidenceSearchQueryParamsSchema }),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const { q } = ctx.request.parsedQuery

      try {
        // Search for residences by rental id and name
        const residences = await searchResidences(q, ['rentalId', 'name'])

        const content = residences.map((r): ResidenceSearchResult => ({
          id: r.id,
          code: r.code,
          name: r.name || '',
          deleted: Boolean(r.deleted),
          validityPeriod: { fromDate: r.fromDate, toDate: r.toDate },
          rentalId: r.propertyObject.propertyStructures[0].rentalId,
          property: {
            code: r.propertyObject.propertyStructures[0].propertyCode,
            name: r.propertyObject.propertyStructures[0].propertyName,
          },
          building: {
            code: r.propertyObject.propertyStructures[0].buildingCode,
            name: r.propertyObject.propertyStructures[0].buildingName,
          },
        }))

        // rentalId comes from a nested to-many relation, so it can't be ordered
        // in the Prisma query like the other search endpoints — sort the mapped
        // results here instead. Object numbers are zero-padded fixed-width
        // (e.g. "807-033-03-0302"), so a plain lexicographic sort yields numeric
        // order and stays consistent with the DB-side `orderBy` used by the
        // other search endpoints (and with keys-portal's sortByRentalId).
        content.sort((a, b) =>
          (a.rentalId ?? '').localeCompare(b.rentalId ?? '', 'sv')
        )

        ctx.status = 200
        ctx.body = {
          content,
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
   * /residences/rental-id/{rentalId}:
   *   get:
   *     summary: Get a residence by rental ID
   *     description: Returns a residence with the specified rental ID
   *     tags:
   *       - Residences
   *     parameters:
   *       - in: path
   *         name: rentalId
   *         required: true
   *         schema:
   *           type: string
   *         description: The rental ID of the residence
   *     responses:
   *       200:
   *         description: Successfully retrieved the residence
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/GetResidenceByRentalIdResponse'
   *       404:
   *         description: Residence not found
   *       500:
   *         description: Internal server error
   */
  router.get('(.*)/residences/rental-id/:rentalId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    try {
      const result = await getResidenceByRentalId(ctx.params.rentalId)
      const areaSize = await getResidenceSizeByRentalId(ctx.params.rentalId)
      const residence = result.propertyObject.residence
      const residenceType = residence.residenceType

      const payload: GetResidenceByRentalIdResponse = {
        content: {
          id: residence.id,
          code: residence.code,
          name: residence.name,
          entrance: result.staircaseCode,
          location: residence.location,
          floor: residence.floor,
          partNo: residence.partNo,
          part: residence.part,
          deleted: Boolean(residence.deleted),
          validityPeriod: {
            fromDate: residence.fromDate,
            toDate: residence.toDate,
          },
          accessibility: {
            elevator: Boolean(residence.elevator),
            wheelchairAccessible: Boolean(residence.wheelchairAccessible),
            residenceAdapted: Boolean(residence.residenceAdapted),
          },
          features: {
            hygieneFacility: residence.hygieneFacility,
            balcony1: residence.balcony1Location
              ? {
                  location: residence.balcony1Location,
                  type: residence.balcony1Type || '',
                }
              : undefined,
            balcony2: residence.balcony2Location
              ? {
                  location: residence.balcony2Location,
                  type: residence.balcony2Type || '',
                }
              : undefined,
            patioLocation: residence.patioLocation,
            sauna: Boolean(residence.sauna),
            extraToilet: Boolean(residence.extraToilet),
            sharedKitchen: Boolean(residence.sharedKitchen),
            petAllergyFree: Boolean(residence.petAllergyFree),
            electricAllergyIntolerance: Boolean(
              residence.electricAllergyIntolerance
            ),
            smokeFree: Boolean(residence.smokeFree),
            asbestos: Boolean(residence.asbestos),
          },
          type: {
            code: residenceType.code,
            name: residenceType.name,
            roomCount: residenceType.roomCount,
            kitchen: residenceType.kitchen,
          },
          residenceType: {
            residenceTypeId: residenceType.id || '',
            code: residenceType.code,
            name: residenceType.name,
            roomCount: residenceType.roomCount,
            kitchen: residenceType.kitchen,
            systemStandard: residenceType.systemStandard || 0,
            checklistId: residenceType.checklistId,
            componentTypeActionId: residenceType.componentTypeActionId,
            statisticsGroupSCBId: residenceType.statisticsGroupSCBId,
            statisticsGroup2Id: residenceType.statisticsGroup2Id,
            statisticsGroup3Id: residenceType.statisticsGroup3Id,
            statisticsGroup4Id: residenceType.statisticsGroup4Id,
            timestamp: residenceType.timestamp || new Date().toISOString(),
          },
          rentalInformation: {
            rentalId: result.rentalId,
            apartmentNumber:
              result.propertyObject.rentalInformation.apartmentNumber,
            type: {
              code: result.propertyObject.rentalInformation
                .rentalInformationType.code,
              name: result.propertyObject.rentalInformation
                .rentalInformationType.name,
            },
          },
          propertyObject: {
            energy: {
              energyClass: result.propertyObject.energyClass || 0,
              energyRegistered:
                result.propertyObject.energyRegistered || undefined,
              energyReceived: result.propertyObject.energyReceived || undefined,
              energyIndex: result.propertyObject.energyIndex?.toNumber(),
            },
            rentalId: result.rentalId,
            rentalInformation: !result.propertyObject.rentalInformation
              ? null
              : {
                  apartmentNumber:
                    result.propertyObject.rentalInformation.apartmentNumber,
                  type: {
                    code: result.propertyObject.rentalInformation
                      .rentalInformationType.code,
                    name: result.propertyObject.rentalInformation
                      .rentalInformationType.name,
                  },
                },
            rentalBlocks:
              result.propertyObject.rentalBlocks?.map((rb) => ({
                id: rb.id,
                blockReasonId: rb.blockReasonId,
                blockReason: rb.blockReason?.caption ?? null,
                fromDate: rb.fromDate,
                toDate: rb.toDate,
                amount: rb.amount,
              })) || [],
          },
          building: {
            id: result.buildingId,
            code: result.buildingCode,
            name: result.buildingName,
          },
          property: {
            id: result.propertyId,
            code: result.propertyCode,
            name: result.propertyName,
          },
          staircase: result.staircase
            ? {
                id: result.staircase.id,
                code: result.staircase.code,
                name: result.staircase.name,
                features: {
                  floorPlan: result.staircase.floorPlan,
                  accessibleByElevator: Boolean(
                    result.staircase.accessibleByElevator
                  ),
                },
                dates: {
                  from: result.staircase.fromDate,
                  to: result.staircase.toDate,
                },
                deleted: Boolean(result.staircase.deleteMark),
                timestamp: result.staircase.timestamp,
              }
            : null,
          areaSize: areaSize?.value ?? null,
          malarEnergiFacilityId: residence.comments?.[0]?.text || null,
        },
        ...metadata,
      }

      ctx.status = 200
      ctx.body = payload
    } catch (err) {
      logger.error(err, 'Error fetching residence rental property info')
      ctx.status = 500
      const errorMessage = err instanceof Error ? err.message : 'unknown error'
      ctx.body = { reason: errorMessage, ...metadata }
    }
  })

  /**
   * @swagger
   * /residences/rental-id/{rentalId}/malar-energi-facility-id:
   *   put:
   *     summary: Update or add a residence's Mälarenergi facility id.
   *     description: |
   *       Upserts the "Anläggnings ID Mälarenergi" for the residence identified
   *       by the rental id. The value is stored as a free-text comment row in
   *       Xpand (cmtex) under the shared "Anläggningsid" template — the existing
   *       row is updated when present, otherwise a new one is inserted.
   *     tags:
   *       - Residences
   *     parameters:
   *       - in: path
   *         name: rentalId
   *         required: true
   *         schema:
   *           type: string
   *         description: The rental id of the residence.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - malarEnergiFacilityId
   *             properties:
   *               malarEnergiFacilityId:
   *                 type: string
   *     responses:
   *       200:
   *         description: The updated Mälarenergi facility id.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     malarEnergiFacilityId:
   *                       type: string
   *       400:
   *         description: Invalid request body.
   *       404:
   *         description: Residence not found for the supplied rentalId.
   *       500:
   *         description: Internal server error.
   */
  router.put(
    '(.*)/residences/rental-id/:rentalId/malar-energi-facility-id',
    parseRequest({ body: property.UpdateMalarEnergiFacilityIdRequestSchema }),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const { malarEnergiFacilityId } = ctx.request
        .parsedBody as property.UpdateMalarEnergiFacilityIdRequest

      const result = await upsertMalarEnergiFacilityId(
        ctx.params.rentalId,
        malarEnergiFacilityId
      )

      if (!result.ok) {
        if (result.err === 'residence-not-found') {
          ctx.status = 404
          ctx.body = { reason: 'Residence not found', ...metadata }
          return
        }
        if (result.err === 'template-not-found') {
          ctx.status = 500
          ctx.body = {
            reason: 'Anläggningsid template not found',
            ...metadata,
          }
          return
        }
        ctx.status = 500
        ctx.body = { reason: 'Internal server error', ...metadata }
        return
      }

      ctx.status = 200
      ctx.body = {
        content: {
          malarEnergiFacilityId: result.data,
        } satisfies property.UpdateMalarEnergiFacilityIdResponse,
        ...metadata,
      }
    }
  )

  /**
   * @swagger
   * /residences/rental-id/{rentalId}/media:
   *   get:
   *     summary: Get published photos and energy declaration for a residence.
   *     description: |
   *       Finds the files published on the public media host. A residence
   *       without files returns 200 with an empty list, since this searches for
   *       files rather than looking up one resource.
   *     tags:
   *       - Residences
   *     parameters:
   *       - in: path
   *         name: rentalId
   *         required: true
   *         schema:
   *           type: string
   *         description: The rental id of the residence.
   *     responses:
   *       200:
   *         description: The published media, empty when nothing is published.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ResidenceMedia'
   *       400:
   *         description: The rental id does not have the residence code format.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 reason:
   *                   type: string
   *                   example: invalid-rental-id
   *       503:
   *         description: The public media host could not be reached.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 reason:
   *                   type: string
   *                   example: media-unavailable
   */
  router.get('(.*)/residences/rental-id/:rentalId/media', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    const result = await getResidenceMedia(ctx.params.rentalId)

    if (!result.ok) {
      ctx.status = result.err === 'invalid-rental-id' ? 400 : 503
      ctx.body = { reason: result.err, ...metadata }
      return
    }

    ctx.status = 200
    ctx.body = { content: result.data, ...metadata }
  })

  /**
   * @swagger
   * /residences/rental-id/{rentalId}/rental-blocks:
   *   get:
   *     summary: Get rental blocks by rental ID
   *     description: Returns all rental blocks for the specified rental ID
   *     tags:
   *       - Residences
   *     parameters:
   *       - in: path
   *         name: rentalId
   *         required: true
   *         schema:
   *           type: string
   *         description: The rental ID
   *       - in: query
   *         name: active
   *         required: false
   *         schema:
   *           type: boolean
   *         description: Filter rental blocks by active status. true = not yet ended (toDate >= today or null), false = already ended (toDate < today). If omitted, include all blocks.
   *     responses:
   *       200:
   *         description: Successfully retrieved the rental blocks
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/RentalBlock'
   *       404:
   *         description: Rental ID not found
   *       500:
   *         description: Internal server error
   */
  router.get(
    '(.*)/residences/rental-id/:rentalId/rental-blocks',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const rentalId = ctx.params.rentalId
      const activeParam = ctx.query.active as string | undefined
      const active =
        activeParam === 'true'
          ? true
          : activeParam === 'false'
            ? false
            : undefined

      try {
        const rentalBlocks = await getRentalBlocksByRentalId(rentalId, {
          active,
        })

        if (rentalBlocks === null) {
          ctx.status = 404
          ctx.body = { reason: 'Rental ID not found', ...metadata }
          return
        }

        const mappedRentalBlocks: RentalBlock[] = rentalBlocks.map((rb) => ({
          id: rb.id,
          blockReasonId: rb.blockReasonId,
          blockReason: rb.blockReason?.caption ?? null,
          fromDate: rb.fromDate,
          toDate: rb.toDate,
          amount: rb.amount,
        }))

        ctx.status = 200
        ctx.body = {
          content: mappedRentalBlocks,
          ...metadata,
        }
      } catch (err) {
        logger.error(err, 'Error fetching rental blocks by rental ID')
        ctx.status = 500
        const errorMessage =
          err instanceof Error ? err.message : 'unknown error'
        ctx.body = { reason: errorMessage, ...metadata }
      }
    }
  )

  /**
   * @swagger
   * /residences/rental-blocks/export:
   *   get:
   *     summary: Export all rental blocks to Excel
   *     description: Generates and downloads an Excel file with all rental blocks matching the filters
   *     tags:
   *       - Residences
   *     parameters:
   *       - in: query
   *         name: q
   *         schema:
   *           type: string
   *         description: Search term (min 2 chars)
   *       - in: query
   *         name: kategori
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *             enum: [Bostad, Bilplats, Lokal, Förråd, Övrigt]
   *         style: form
   *         explode: true
   *         description: Filter by category (supports multiple values)
   *       - in: query
   *         name: distrikt
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *         style: form
   *         explode: true
   *         description: Filter by district (supports multiple values)
   *       - in: query
   *         name: blockReason
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *         style: form
   *         explode: true
   *         description: Filter by block reason (supports multiple values)
   *       - in: query
   *         name: fastighet
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *         style: form
   *         explode: true
   *         description: Filter by property (supports multiple values)
   *       - in: query
   *         name: fromDateGte
   *         schema:
   *           type: string
   *           format: date
   *       - in: query
   *         name: toDateLte
   *         schema:
   *           type: string
   *           format: date
   *       - in: query
   *         name: active
   *         schema:
   *           type: boolean
   *         description: Filter by active status. true = not yet ended (toDate >= today or null), false = already ended (toDate < today). If omitted, all blocks.
   *     produces:
   *       - application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
   *     responses:
   *       200:
   *         description: Excel file download
   *         content:
   *           application/vnd.openxmlformats-officedocument.spreadsheetml.sheet:
   *             schema:
   *               type: string
   *               format: binary
   *       500:
   *         description: Internal server error
   */
  router.get(
    '(.*)/residences/rental-blocks/export',
    parseRequest({ query: exportRentalBlocksQueryParamsSchema }),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)

      try {
        // Create Excel using streaming - fetches pages incrementally
        // Pass all filter params to match search endpoint behavior
        const { active, ...filterParams } = ctx.request.parsedQuery

        const buffer =
          await createExcelFromPaginated<RentalBlockWithRentalObject>(
            async (page: number, limit: number, knownTotal?: number) => {
              const offset = (page - 1) * limit
              const { data, totalCount } = await searchRentalBlocks({
                ...filterParams,
                active,
                limit,
                offset,
                totalCount: knownTotal,
              })
              // Wrap in PaginatedResponse format for the utility
              return {
                content: data,
                _meta: {
                  totalRecords: totalCount,
                  page,
                  limit,
                  count: data.length,
                },
                _links: [],
              }
            },
            {
              sheetName: 'Spärrlista',
              columns: [
                { header: 'Hyresobjekt', key: 'rentalId', width: 15 },
                { header: 'Kategori', key: 'category', width: 12 },
                { header: 'Typ', key: 'type', width: 15 },
                { header: 'Adress', key: 'address', width: 30 },
                { header: 'Fastighet', key: 'property', width: 15 },
                { header: 'Distrikt', key: 'distrikt', width: 15 },
                { header: 'Orsak', key: 'blockReason', width: 35 },
                { header: 'Startdatum', key: 'fromDate', width: 12 },
                { header: 'Slutdatum', key: 'toDate', width: 12 },
                { header: 'Årshyra (kr/år)', key: 'yearlyRent', width: 15 },
              ],
              rowMapper: (block: RentalBlockWithRentalObject) => ({
                rentalId:
                  block.rentalObject?.rentalId ||
                  block.rentalObject?.code ||
                  '',
                category: block.rentalObject?.category || '',
                type: block.rentalObject?.type || '',
                address: block.rentalObject?.address || '',
                property: block.property?.name || '',
                distrikt: block.distrikt || '',
                blockReason: block.blockReason || '',
                fromDate: formatDateForExcel(block.fromDate),
                toDate: formatDateForExcel(block.toDate),
                yearlyRent: block.rentalObject?.yearlyRent
                  ? Math.round(block.rentalObject.yearlyRent)
                  : null,
              }),
              batchSize: 500,
            }
          )

        setExcelDownloadHeaders(ctx, 'sparrlista')
        ctx.body = buffer
      } catch (err) {
        logger.error(err, 'Error exporting rental blocks to Excel')
        ctx.status = 500
        const errorMessage =
          err instanceof Error ? err.message : 'unknown error'
        ctx.body = { reason: errorMessage, ...metadata }
      }
    }
  )

  /**
   * @swagger
   * /residences/rental-blocks/search:
   *   get:
   *     summary: Search rental blocks with server-side filtering
   *     description: Search and filter rental blocks with pagination. Supports free-text search and field filters.
   *     tags:
   *       - Residences
   *     parameters:
   *       - in: query
   *         name: q
   *         schema:
   *           type: string
   *         description: Search term (min 2 chars). Searches across rentalId, address, blockReason
   *       - in: query
   *         name: kategori
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *             enum: [Bostad, Bilplats, Lokal, Förråd, Övrigt]
   *         style: form
   *         explode: true
   *         description: Filter by category (supports multiple values)
   *       - in: query
   *         name: distrikt
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *         style: form
   *         explode: true
   *         description: Filter by district (supports multiple values)
   *       - in: query
   *         name: blockReason
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *         style: form
   *         explode: true
   *         description: Filter by block reason (supports multiple values)
   *       - in: query
   *         name: fastighet
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *         style: form
   *         explode: true
   *         description: Filter by property code/name (supports multiple values)
   *       - in: query
   *         name: fromDateGte
   *         schema:
   *           type: string
   *           format: date
   *         description: Filter blocks starting on or after this date
   *       - in: query
   *         name: toDateLte
   *         schema:
   *           type: string
   *           format: date
   *         description: Filter blocks ending on or before this date
   *       - in: query
   *         name: active
   *         schema:
   *           type: boolean
   *         description: Filter by active status. true = not yet ended (toDate >= today or null), false = already ended (toDate < today). If omitted, all blocks.
   *       - in: query
   *         name: page
   *         schema:
   *           type: integer
   *           minimum: 1
   *           default: 1
   *       - in: query
   *         name: limit
   *         schema:
   *           type: integer
   *           minimum: 1
   *           maximum: 1000
   *           default: 50
   *     responses:
   *       200:
   *         description: Successfully searched rental blocks
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/RentalBlockWithRentalObject'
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
   *                         enum: [self, first, last, prev, next]
   *       500:
   *         description: Internal server error
   */
  router.get(
    '(.*)/residences/rental-blocks/search',
    parseRequest({ query: searchRentalBlocksQueryParamsSchema }),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const { page, limit, active, ...searchParams } = ctx.request.parsedQuery
      const offset = (page - 1) * limit

      try {
        const { data: rentalBlocks, totalCount } = await searchRentalBlocks({
          ...searchParams,
          active,
          limit,
          offset,
        })

        ctx.status = 200
        ctx.body = {
          ...buildPaginatedResponse({
            content: rentalBlocks,
            totalRecords: totalCount,
            ctx,
            defaultLimit: 50,
          }),
          ...metadata,
        }
      } catch (err) {
        logger.error(err, 'Error searching rental blocks')
        ctx.status = 500
        const errorMessage =
          err instanceof Error ? err.message : 'unknown error'
        ctx.body = { reason: errorMessage, ...metadata }
      }
    }
  )

  /**
   * @swagger
   * /residences/rental-blocks/all:
   *   get:
   *     summary: Get all rental blocks (paginated)
   *     description: Returns paginated rental blocks for residences across the system with HATEOAS links
   *     tags:
   *       - Residences
   *     parameters:
   *       - in: query
   *         name: active
   *         required: false
   *         schema:
   *           type: boolean
   *         description: Filter rental blocks by active status. true = not yet ended (toDate >= today or null), false = already ended (toDate < today). If omitted, include all blocks.
   *       - in: query
   *         name: page
   *         required: false
   *         schema:
   *           type: integer
   *           minimum: 1
   *           default: 1
   *         description: Page number (1-indexed)
   *       - in: query
   *         name: limit
   *         required: false
   *         schema:
   *           type: integer
   *           minimum: 1
   *           maximum: 1000
   *           default: 20
   *         description: Number of results per page
   *     responses:
   *       200:
   *         description: Successfully retrieved all rental blocks
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/RentalBlockWithRentalObject'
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
   *                         enum: [self, first, last, prev, next]
   *       500:
   *         description: Internal server error
   */
  router.get(
    '(.*)/residences/rental-blocks/all',
    parseRequest({ query: getAllRentalBlocksQueryParamsSchema }),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const { active, page, limit } = ctx.request.parsedQuery
      const offset = (page - 1) * limit

      try {
        const { data: rentalBlocks, totalCount } = await getAllRentalBlocks({
          active,
          limit,
          offset,
        })

        // Build paginated response with HATEOAS links
        const additionalParams: Record<string, string> = {}
        if (active !== undefined) {
          additionalParams.active = String(active)
        }

        ctx.status = 200
        ctx.body = {
          ...buildPaginatedResponse({
            content: rentalBlocks,
            totalRecords: totalCount,
            ctx,
            additionalParams,
            defaultLimit: 20,
          }),
          ...metadata,
        }
      } catch (err) {
        logger.error(err, 'Error fetching all rental blocks')
        ctx.status = 500
        const errorMessage =
          err instanceof Error ? err.message : 'unknown error'
        ctx.body = { reason: errorMessage, ...metadata }
      }
    }
  )

  /**
   * @swagger
   * /residences/rental-blocks/for-rental-ids:
   *   get:
   *     summary: Rental blocks of the given rental ids ending on or after a day
   *     description: >
   *       Rental blocks on the given rental objects that end on or after
   *       endedOnOrAfter, or have no end, with dates and reason. Lean: no
   *       count or enrichment. For lists that already know their objects and
   *       also need blocks that ended after a lease did.
   *     tags:
   *       - Residences
   *     parameters:
   *       - in: query
   *         name: rentalId
   *         required: true
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *         style: form
   *         explode: true
   *         description: Rental ids (1 to 500).
   *       - in: query
   *         name: endedOnOrAfter
   *         required: true
   *         schema:
   *           type: string
   *           format: date
   *         description: Leave out blocks that ended before this day.
   *     responses:
   *       200:
   *         description: The blocks.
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
   *                       rentalId:
   *                         type: string
   *                       fromDate:
   *                         type: string
   *                         format: date-time
   *                       toDate:
   *                         type: string
   *                         format: date-time
   *                         nullable: true
   *                       blockReason:
   *                         type: string
   *                         nullable: true
   *       400:
   *         description: No or too many rental ids, or no valid day.
   *       500:
   *         description: Internal server error
   */
  router.get(
    '(.*)/residences/rental-blocks/for-rental-ids',
    parseRequest({ query: rentalBlocksForRentalIdsQueryParamsSchema }),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)

      try {
        const { rentalId, endedOnOrAfter } = ctx.request.parsedQuery
        const blocks = await getRentalBlocksForRentalIds(
          rentalId,
          endedOnOrAfter
        )

        ctx.status = 200
        ctx.body = { content: blocks, ...metadata }
      } catch (err) {
        logger.error({ err }, 'residences.rental-blocks.for-rental-ids')
        ctx.status = 500
        ctx.body = { reason: 'Internal server error', ...metadata }
      }
    }
  )

  /**
   * @swagger
   * /residences/rental-blocks/rental-ids:
   *   get:
   *     summary: Rental ids carrying a matching rental block
   *     description: >
   *       Lean companion to /residences/rental-blocks/search. Returns only the
   *       distinct rental ids, with no pagination, rent data or district
   *       enrichment - for consumers that need to answer "is this object
   *       blocked" in bulk.
   *     tags:
   *       - Residences
   *     parameters:
   *       - in: query
   *         name: blockReason
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *         style: form
   *         explode: true
   *         description: Filter by block reason caption (supports multiple values)
   *       - in: query
   *         name: active
   *         schema:
   *           type: boolean
   *         description: >
   *           true = not yet ended (toDate >= today or null), false = already
   *           ended (toDate < today). If omitted, all blocks.
   *     responses:
   *       200:
   *         description: Successfully retrieved rental ids
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/GetRentalIdsWithBlockResponse'
   *       400:
   *         description: Invalid query parameters.
   *       500:
   *         description: Internal server error
   */
  router.get(
    '(.*)/residences/rental-blocks/rental-ids',
    parseRequest({ query: rentalIdsWithBlockQueryParamsSchema }),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)

      try {
        const rentalIds = await getRentalIdsWithBlock(ctx.request.parsedQuery)

        ctx.status = 200
        ctx.body = { content: rentalIds, ...metadata }
      } catch (err) {
        logger.error({ err }, 'Error fetching rental ids with block')
        ctx.status = 500
        const errorMessage =
          err instanceof Error ? err.message : 'unknown error'
        ctx.body = { reason: errorMessage, ...metadata }
      }
    }
  )

  /**
   * @swagger
   * /residences/block-reasons:
   *   get:
   *     summary: Get all block reasons
   *     description: Returns all available block reasons for rental blocks. Used for filtering dropdowns.
   *     tags:
   *       - Residences
   *     responses:
   *       200:
   *         description: Successfully retrieved block reasons
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/BlockReason'
   *       500:
   *         description: Internal server error
   */
  router.get('(.*)/residences/block-reasons', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    try {
      const blockReasons = await getDistinctBlockReasons()

      ctx.status = 200
      ctx.body = {
        content: blockReasons.map((br: { id: string; caption: string }) => ({
          id: br.id,
          caption: br.caption,
        })),
        ...metadata,
      }
    } catch (err) {
      logger.error(err, 'Error fetching block reasons')
      ctx.status = 500
      const errorMessage = err instanceof Error ? err.message : 'unknown error'
      ctx.body = { reason: errorMessage, ...metadata }
    }
  })
}
