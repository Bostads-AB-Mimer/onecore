import KoaRouter from '@koa/router'
import { isAxiosError } from 'axios'
import {
  errorMessage,
  logger,
  generateRouteMetadata,
  makeSuccessResponseBody,
} from '@onecore/utilities'
import { LeaseType, property } from '@onecore/types'
import { z } from 'zod'

import * as propertyBaseAdapter from '../../adapters/property-base-adapter'
import * as leasingAdapter from '../../adapters/leasing-adapter'
import { registerSchema } from '../../utils/openapi'
import { parseUpstream } from '../../utils/route-helpers'
import * as schemas from './schemas'
import { calculateResidenceStatus } from './calculate-residence-status'

import { routes as componentRoutes } from './components'
import { routes as costCenterRoutes } from './cost-centers'
import { routes as kvvAreaRoutes } from './kvv-areas'
import { routes as marketAreaRoutes } from './market-areas'
import { routes as propertyKvvAreaRoutes } from './property-kvv-area'
import { routes as propertyTreeRoutes } from './property-tree'
import { routes as rentalObjectRoutes } from './rental-objects'
import { routes as rentalObjectExportRoutes } from './rental-objects-export'

/**
 * @swagger
 * openapi: 3.0.0
 * tags:
 *   - name: Property base Service
 *     description: Operations related to property base
 *   - name: Property-base/Components
 *     description: |
 *       Component management for property building parts and installations.
 *
 *       **Entity Hierarchy:**
 *       Category → Type → Subtype → Model → Component → Installation
 *
 *       - **Categories**: Top-level groupings (e.g., Vitvaror, VVS, Ventilation, Tak, Undercentral)
 *       - **Types**: Component types within a category (e.g., Diskmaskin, Värmepump, Takbeläggning)
 *       - **Subtypes**: Variants with specifications and lifecycle data. Contains depreciation price, technical/economic lifespan, replacement interval.
 *       - **Models**: Specific manufacturer products. Contains current prices, warranty, specifications, dimensions.
 *       - **Components**: Physical units with serial numbers. Tracks purchase price, warranty start date, NCS color code, status (ACTIVE/INACTIVE/MAINTENANCE/DECOMMISSIONED).
 *       - **Installations**: Placement records linking components to property locations (spaceId). Tracks installation/deinstallation dates, order number, and cost. A component can be moved between locations over time.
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
  registerSchema('Building', schemas.BuildingSchema)
  registerSchema('Company', schemas.CompanySchema)
  registerSchema('CompanyDetails', schemas.CompanyDetailsSchema)
  registerSchema('Property', schemas.PropertySchema)
  registerSchema('PropertyListItem', schemas.PropertyListItemSchema)
  registerSchema('Residence', schemas.ResidenceSchema)
  registerSchema('ResidenceDetails', schemas.ResidenceDetailsSchema)
  registerSchema('ResidenceMedia', property.ResidenceMediaSchema)
  registerSchema('ResidenceSummary', schemas.ResidenceSummarySchema)
  registerSchema('Staircase', schemas.StaircaseSchema)
  registerSchema('Room', schemas.RoomSchema)
  registerSchema('CreateRoomRequest', schemas.CreateRoomRequestSchema)
  registerSchema('ParkingSpace', schemas.ParkingSpaceSchema)
  registerSchema('MaintenanceUnit', schemas.MaintenanceUnitSchema)
  registerSchema('FacilityDetails', schemas.FacilityDetailsSchema)
  registerSchema('RentalBlock', schemas.RentalBlockSchema)
  registerSchema(
    'RentalBlockWithRentalObject',
    schemas.RentalBlockWithRentalObjectSchema
  )
  registerSchema(
    'RentalIdsWithBlockResponse',
    schemas.RentalIdsWithBlockResponseSchema
  )
  registerSchema('FacilitySearchResult', schemas.FacilitySearchResultSchema)
  registerSchema('ResidenceSearchResult', schemas.ResidenceSearchResultSchema)
  registerSchema(
    'ParkingSpaceSearchResult',
    schemas.ParkingSpaceSearchResultSchema
  )
  registerSchema('Component', schemas.ComponentSchema)
  registerSchema('ComponentCategory', schemas.ComponentCategorySchema)
  registerSchema('ComponentType', schemas.ComponentTypeSchema)
  registerSchema('ComponentSubtype', schemas.ComponentSubtypeSchema)
  registerSchema('ComponentModel', schemas.ComponentModelSchema)
  registerSchema('ComponentInstallation', schemas.ComponentInstallationSchema)
  registerSchema(
    'CreateComponentCategoryRequest',
    schemas.CreateComponentCategorySchema
  )
  registerSchema(
    'UpdateComponentCategoryRequest',
    schemas.UpdateComponentCategorySchema
  )
  registerSchema(
    'CreateComponentTypeRequest',
    schemas.CreateComponentTypeSchema
  )
  registerSchema(
    'UpdateComponentTypeRequest',
    schemas.UpdateComponentTypeSchema
  )
  registerSchema(
    'CreateComponentSubtypeRequest',
    schemas.CreateComponentSubtypeSchema
  )
  registerSchema(
    'UpdateComponentSubtypeRequest',
    schemas.UpdateComponentSubtypeSchema
  )
  registerSchema(
    'CreateComponentModelRequest',
    schemas.CreateComponentModelSchema
  )
  registerSchema(
    'UpdateComponentModelRequest',
    schemas.UpdateComponentModelSchema
  )
  registerSchema('CreateComponentRequest', schemas.CreateComponentSchema)
  registerSchema('UpdateComponentRequest', schemas.UpdateComponentSchema)
  registerSchema(
    'CreateComponentInstallationRequest',
    schemas.CreateComponentInstallationSchema
  )
  registerSchema(
    'UpdateComponentInstallationRequest',
    schemas.UpdateComponentInstallationSchema
  )
  registerSchema('DocumentWithUrl', schemas.DocumentWithUrlSchema)
  registerSchema(
    'AnalyzeComponentImageRequest',
    property.AnalyzeComponentImageRequestSchema
  )
  registerSchema('AIComponentAnalysis', property.AIComponentAnalysisSchema)
  registerSchema(
    'AnalyzeComponentImageError',
    schemas.AnalyzeComponentImageErrorSchema
  )
  registerSchema(
    'ApartmentTemperaturePoint',
    schemas.ApartmentTemperaturePointSchema
  )
  registerSchema(
    'ApartmentTemperatureSeries',
    schemas.ApartmentTemperatureSeriesSchema
  )
  registerSchema(
    'ApartmentTemperaturesResponse',
    schemas.ApartmentTemperaturesResponseSchema
  )

  registerSchema('KeycloakUserSummary', schemas.KeycloakUserSummarySchema)
  registerSchema(
    'CostCenterTreeStaircase',
    schemas.CostCenterTreeStaircaseSchema
  )
  registerSchema('CostCenterTreeBuilding', schemas.CostCenterTreeBuildingSchema)
  registerSchema(
    'CostCenterTreeParkingArea',
    schemas.CostCenterTreeParkingAreaSchema
  )
  registerSchema(
    'CostCenterTreeAggregates',
    schemas.CostCenterTreeAggregatesSchema
  )
  registerSchema('CostCenterTreeProperty', schemas.CostCenterTreePropertySchema)
  registerSchema('CostCenterTreeKvvArea', schemas.CostCenterTreeKvvAreaSchema)
  registerSchema('CostCenterTree', schemas.CostCenterTreeSchema)
  registerSchema('CostCenterSummary', schemas.CostCenterSummarySchema)
  registerSchema('KvvAreaWithResponsible', schemas.KvvAreaWithResponsibleSchema)
  registerSchema('MarketArea', property.MarketAreaSchema)
  registerSchema('PropertyKvvAreaLookup', schemas.PropertyKvvAreaLookupSchema)
  registerSchema('PutPropertyKvvAreaBody', schemas.PutPropertyKvvAreaBodySchema)
  registerSchema('PropertyKvvAreaLink', schemas.PropertyKvvAreaLinkSchema)
  registerSchema('PatchedKvvArea', schemas.PatchedKvvAreaSchema)
  registerSchema('RentalObjectSummary', schemas.RentalObjectSummarySchema)
  registerSchema('RentalObjectDetails', schemas.RentalObjectDetailsSchema)
  registerSchema('RentalObjectSubtype', schemas.RentalObjectSubtypeSchema)
  registerSchema('PropertyTreeGroup', schemas.PropertyTreeGroupSchema)
  registerSchema('PropertyTree', schemas.PropertyTreeSchema)

  // Component routes (categories, types, subtypes, models, components, installations, uploads)
  componentRoutes(router)
  costCenterRoutes(router)
  kvvAreaRoutes(router)
  marketAreaRoutes(router)
  propertyKvvAreaRoutes(router)
  rentalObjectRoutes(router)
  rentalObjectExportRoutes(router)
  propertyTreeRoutes(router)

  /**
   * @swagger
   * /buildings:
   *   get:
   *     summary: Get all buildings for a specific property
   *     tags:
   *       - Property base Service
   *     description: |
   *       Retrieves all buildings associated with a given property code.
   *       Returns detailed information about each building including its code, name,
   *       construction details, and associated property information.
   *     parameters:
   *       - in: query
   *         name: propertyCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The code of the property.
   *     responses:
   *       200:
   *         description: Successfully retrieved the buildings.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/Building'
   *       400:
   *         description: Invalid query parameters.
   *       500:
   *         description: Internal server error.
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/buildings', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const params = schemas.GetBuildingsQueryParamsSchema.safeParse(ctx.query)
    if (!params.success) {
      ctx.status = 400
      ctx.body = { error: params.error.errors }
      return
    }
    const { propertyCode } = params.data

    try {
      const result = await propertyBaseAdapter.getBuildings(propertyCode)

      if (!result.ok) {
        logger.error(
          {
            err: result.err,
            metadata,
          },
          'Internal server error'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies schemas.Building[],
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /buildings/{id}:
   *   get:
   *     summary: Get detailed information about a specific building
   *     tags:
   *       - Property base Service
   *     description: |
   *       Retrieves comprehensive information about a building using its unique building id.
   *       Returns details including construction year, renovation history, insurance information,
   *       and associated property data.
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *         description: The unique id of the building
   *     responses:
   *       200:
   *         description: Successfully retrieved building information
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/Building'
   *       404:
   *         description: Building not found
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Building not found
   *       500:
   *         description: Internal server error
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/buildings/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { id } = ctx.params

    try {
      const result = await propertyBaseAdapter.getBuildingById(id)

      if (!result.ok) {
        if (result.err === 'not-found') {
          ctx.status = 404
          ctx.body = { error: 'Building not found', ...metadata }
          return
        }

        logger.error(
          {
            err: result.err,
            metadata,
          },
          'Internal server error'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies schemas.Building,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /buildings/by-building-code/{buildingCode}:
   *   get:
   *     summary: Get building by building code
   *     tags:
   *       - Property base Service
   *     description: Retrieves building data by building code
   *     parameters:
   *       - in: path
   *         name: buildingCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The code of the building
   *     responses:
   *       200:
   *         description: Successfully retrieved building
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/Building'
   *       404:
   *         description: Building not found
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Building not found
   *       500:
   *         description: Internal server error
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/buildings/by-building-code/:buildingCode', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { buildingCode } = ctx.params

    try {
      const result = await propertyBaseAdapter.getBuildingByCode(buildingCode)

      if (!result.ok) {
        if (result.err === 'not-found') {
          ctx.status = 404
          ctx.body = { error: 'Building not found', ...metadata }
          return
        }

        logger.error(
          {
            err: result.err,
            metadata,
          },
          'Internal server error'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies schemas.Building,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /buildings/by-property-code/{propertyCode}:
   *   get:
   *     summary: Get buildings by property code
   *     tags:
   *       - Property base Service
   *     description: Retrieves buildings by property code
   *     parameters:
   *       - in: path
   *         name: propertyCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The code of the property to fetch buildings for
   *     responses:
   *       '200':
   *         description: Successfully retrieved buildings
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/Building'
   *       '500':
   *         description: Internal server error
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/buildings/by-property-code/:propertyCode', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { propertyCode } = ctx.params

    try {
      const result =
        await propertyBaseAdapter.getBuildingsByPropertyCode(propertyCode)
      if (!result.ok) {
        logger.error({ err: result.err, metadata }, 'Internal server error')
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies schemas.Building[],
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /companies:
   *   get:
   *     summary: Get all companies
   *     tags:
   *       - Property base Service
   *     description: Retrieves companies from property base
   *     responses:
   *       200:
   *         description: Successfully retrieved companies
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/Company'
   *       500:
   *          description: Internal server error
   *          content:
   *            application/json:
   *              schema:
   *                type: object
   *                properties:
   *                  error:
   *                    type: string
   *                    example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/companies', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    try {
      const response = await propertyBaseAdapter.getCompanies()

      if (!response.ok) {
        logger.error(
          {
            err: response.err,
            metadata,
          },
          'Internal server error'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: response.data satisfies schemas.Company[],
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /companies/{organizationNumber}:
   *   get:
   *     summary: Get detailed information about a specific company
   *     tags:
   *       - Property base Service
   *     description: |
   *       Retrieves comprehensive information about a company using its organization number.
   *     parameters:
   *       - in: path
   *         name: organizationNumber
   *         required: true
   *         schema:
   *           type: string
   *         description: The organization number of the company.
   *     responses:
   *       '200':
   *         description: Successfully retrieved company information
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/CompanyDetails'
   *       '404':
   *         description: Company not found
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Company not found
   *       '500':
   *         description: Internal server error
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/companies/:organizationNumber', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { organizationNumber } = ctx.params

    try {
      const result =
        await propertyBaseAdapter.getCompanyByOrganizationNumber(
          organizationNumber
        )

      if (!result.ok) {
        if (result.err === 'not-found') {
          ctx.status = 404
          ctx.body = { error: 'Company not found', ...metadata }
          return
        }

        logger.error(
          {
            err: result.err,
            metadata,
          },
          'Internal server error'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies schemas.CompanyDetails,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /residences:
   *   get:
   *     summary: Get residences by building code and (optional) staircase code
   *     tags:
   *       - Property base Service
   *     description: Retrieves residences by building code and (optional) staircase code
   *     parameters:
   *       - in: query
   *         name: buildingCode
   *         required: true
   *         schema:
   *           type: string
   *         description: Code for the building to fetch residences from
   *       - in: query
   *         name: staircaseCode
   *         required: false
   *         schema:
   *           type: string
   *         description: Code for the staircase to fetch residences from
   *     responses:
   *       200:
   *         description: Successfully retrieved residences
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
   *         description: Missing building code or invalid query parameters
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                   error:
   *                     type: object
   *       500:
   *          description: Internal server error
   *          content:
   *            application/json:
   *              schema:
   *                type: object
   *                properties:
   *                  error:
   *                    type: string
   *                    example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/residences', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const params = schemas.GetResidencesQueryParamsSchema.safeParse(ctx.query)
    if (!params.success) {
      ctx.status = 400
      ctx.body = { error: params.error.errors }
      return
    }
    const { buildingCode, staircaseCode } = params.data

    try {
      const result = await propertyBaseAdapter.getResidences(
        buildingCode,
        staircaseCode
      )
      if (!result.ok) {
        logger.error(
          {
            err: result.err,
            metadata,
          },
          'Internal server error'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies schemas.Residence[],
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /properties:
   *   get:
   *     summary: Get properties by company code and (optional) tract
   *     tags:
   *       - Property base Service
   *     description: Retrieves properties by company code and (optional) tract
   *     parameters:
   *       - in: query
   *         name: companyCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The code of the company that owns the properties.
   *       - in: query
   *         name: tract
   *         required: false
   *         schema:
   *           type: string
   *         description: Optional filter to get properties in a specific tract.
   *       - in: query
   *         name: includeAreas
   *         required: false
   *         schema:
   *           type: boolean
   *         description: |
   *           When true, each property includes an areas object with its cost
   *           center (distrikt), KVV-area, market area and city district
   *           (stadsdel); a level without a link is null. Match areas on code:
   *           ids differ between environments. A KVV-area's name can be
   *           null: then use its code as the name. A split property (some
   *           buildings excepted into another KVV-area) gets the property's own
   *           KVV-area and cost center; the excepted buildings are not
   *           reflected. Only true or false is accepted.
   *     responses:
   *       200:
   *         description: Successfully retrieved properties
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/PropertyListItem'
   *       400:
   *         description: Missing company code or invalid query parameters
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: object
   *       500:
   *         description: Internal server error
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/properties', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const params = schemas.GetPropertiesQueryParamsSchema.safeParse(ctx.query)
    if (!params.success) {
      ctx.status = 400
      ctx.body = { error: params.error.errors }
      return
    }
    const { companyCode, tract, includeAreas } = params.data

    try {
      const result = await propertyBaseAdapter.getProperties(
        companyCode,
        tract,
        includeAreas
      )

      if (!result.ok) {
        logger.error(
          {
            err: result.err,
            metadata,
          },
          'Internal server error'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      // Parsed at core's boundary: integrations read this list directly.
      const content = parseUpstream(
        ctx,
        schemas.PropertyListItemSchema.array(),
        result.data,
        metadata
      )
      if (!content) return
      ctx.body = { content, ...metadata }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /properties/search:
   *   get:
   *     summary: Search properties
   *     description: |
   *       Retrieves a list of all real estate properties by name.
   *     tags:
   *       - Property base Service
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
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/properties/search', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const params = z.object({ q: z.string() }).safeParse(ctx.query)

    if (!params.success) {
      ctx.status = 400
      ctx.body = { error: params.error.errors }
      return
    }

    const { q } = params.data

    try {
      const result = await propertyBaseAdapter.searchProperties(q)

      if (!result.ok) {
        logger.error(
          {
            err: result.err,
            metadata,
          },
          'Internal server error'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies schemas.Property[],
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /properties/{propertyCode}:
   *   get:
   *     summary: Get property by property code
   *     tags:
   *       - Property base Service
   *     description: Retrieves property by property code
   *     parameters:
   *       - in: path
   *         name: propertyCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The code of the property
   *     responses:
   *       200:
   *         description: Successfully retrieved property
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/Property'
   *       404:
   *         description: Property not found
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Property not found
   *       500:
   *         description: Internal server error
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/properties/:propertyCode', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { propertyCode } = ctx.params

    try {
      const result = await propertyBaseAdapter.getPropertyDetails(propertyCode)

      if (!result.ok) {
        if (result.err === 'not-found') {
          ctx.status = 404
          ctx.body = { error: 'Property not found', ...metadata }
          return
        }

        logger.error({ err: result.err, metadata }, 'Internal server error')
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies schemas.PropertyDetails,
        ...metadata,
      }
    } catch (error) {
      logger.error({ metadata, error }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /residences/by-rental-id/{rentalId}:
   *   get:
   *     summary: Get residence data by residence rental id
   *     tags:
   *       - Property base Service
   *     description: Retrieves residence data by residence rental id
   *     parameters:
   *       - in: path
   *         name: rentalId
   *         required: true
   *         schema:
   *           type: string
   *         description: Rental id for the residence to fetch
   *     responses:
   *       200:
   *         description: Successfully retrieved residence.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ResidenceDetails'
   *       404:
   *         description: Residence not found
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Residence not found
   *       500:
   *         description: Internal server error. Failed to retrieve residence data.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/residences/by-rental-id/:rentalId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { rentalId } = ctx.params

    const getResidence =
      await propertyBaseAdapter.getResidenceByRentalId(rentalId)

    if (!getResidence.ok) {
      if (getResidence.err === 'not-found') {
        ctx.status = 404
        ctx.body = { error: 'Residence not found', ...metadata }
        return
      }

      logger.error({ err: getResidence.err, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
      return
    }

    const residence = getResidence.data
    const rentalPropertyId = residence.propertyObject.rentalId

    let status: schemas.ResidenceDetails['status'] = null
    if (rentalPropertyId) {
      const leases = await leasingAdapter.getLeasesForPropertyId(
        rentalPropertyId,
        {
          includeUpcomingLeases: true,
          includeTerminatedLeases: false,
          includeContacts: false,
        }
      )
      status = calculateResidenceStatus(leases)
    }

    ctx.status = 200
    ctx.body = {
      content: schemas.ResidenceDetailsSchema.parse({ ...residence, status }),
      ...metadata,
    }
  })

  /**
   * @swagger
   * /residences/by-rental-id/{rentalId}/media:
   *   get:
   *     summary: Get published photos and energy declaration for a residence
   *     description: |
   *       Returns 200 with an empty list when nothing is published. imageLevel
   *       is 'shared' when the photos are published for a coarser code level
   *       and may show the building rather than this residence.
   *     tags:
   *       - Property base Service
   *     parameters:
   *       - in: path
   *         name: rentalId
   *         required: true
   *         schema:
   *           type: string
   *         description: Rental id of the residence
   *     responses:
   *       200:
   *         description: The published media, empty when nothing is published.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required:
   *                 - content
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
   *       500:
   *         description: Internal server error.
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
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/residences/by-rental-id/:rentalId/media', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    const result = await propertyBaseAdapter.getResidenceMedia(
      ctx.params.rentalId
    )

    if (result.ok) {
      ctx.status = 200
      ctx.body = makeSuccessResponseBody(result.data, metadata)
      return
    }

    if (result.err === 'invalid-rental-id') {
      ctx.status = 400
    } else if (result.err === 'media-unavailable') {
      ctx.status = 503
    } else {
      ctx.status = 500
    }
    ctx.body = { reason: result.err, ...metadata }
  })

  /**
   * @swagger
   * /residences/by-rental-id/{rentalId}/malar-energi-facility-id:
   *   put:
   *     summary: Update or add a residence's Mälarenergi facility id.
   *     description: |
   *       Forwards to property-base-service which upserts the "Anläggnings ID
   *       Mälarenergi" comment row (cmtex) in Xpand for the residence.
   *     tags:
   *       - Property base Service
   *     parameters:
   *       - in: path
   *         name: rentalId
   *         required: true
   *         schema:
   *           type: string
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
   *         description: Residence not found.
   *       500:
   *         description: Internal server error.
   *     security:
   *       - bearerAuth: []
   */
  router.put(
    '(.*)/residences/by-rental-id/:rentalId/malar-energi-facility-id',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const { rentalId } = ctx.params

      const parsed =
        property.UpdateMalarEnergiFacilityIdRequestSchema.safeParse(
          ctx.request.body
        )
      if (!parsed.success) {
        ctx.status = 400
        ctx.body = { errors: parsed.error.errors, ...metadata }
        return
      }

      try {
        const result = await propertyBaseAdapter.updateMalarEnergiFacilityId(
          rentalId,
          parsed.data
        )

        if (!result.ok) {
          if (result.err === 'not-found') {
            ctx.status = 404
            ctx.body = { error: 'Residence not found', ...metadata }
            return
          }
          logger.error(
            { err: result.err, metadata },
            'PUT /residences/by-rental-id/:rentalId/malar-energi-facility-id failed'
          )
          ctx.status = 500
          ctx.body = { error: 'Internal server error', ...metadata }
          return
        }

        ctx.status = 200
        ctx.body = {
          content:
            result.data satisfies property.UpdateMalarEnergiFacilityIdResponse,
          ...metadata,
        }
      } catch (err) {
        logger.error(
          { err, metadata },
          'PUT /residences/by-rental-id/:rentalId/malar-energi-facility-id failed'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
      }
    }
  )

  /**
   * @swagger
   * /residences/rental-blocks/by-rental-id/{rentalId}:
   *   get:
   *     summary: Get rental blocks by rental ID
   *     tags:
   *       - Property base Service
   *     description: Retrieves rental blocks by rental ID
   *     parameters:
   *       - in: path
   *         name: rentalId
   *         required: true
   *         schema:
   *           type: string
   *         description: Rental id to fetch rental blocks for
   *       - in: query
   *         name: active
   *         required: false
   *         schema:
   *           type: boolean
   *         description: Filter rental blocks by active status. true = currently active blocks, false = ended blocks. If omitted, include all blocks.
   *     responses:
   *       '200':
   *         description: Successfully retrieved rental blocks.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/RentalBlock'
   *       '404':
   *         description: Rental ID not found
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Rental ID not found
   *       '500':
   *         description: Internal server error. Failed to retrieve rental blocks.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get(
    '(.*)/residences/rental-blocks/by-rental-id/:rentalId',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const { rentalId } = ctx.params
      const queryParams =
        schemas.GetRentalBlocksByRentalIdQueryParamsSchema.safeParse(ctx.query)

      if (!queryParams.success) {
        ctx.status = 400
        ctx.body = { error: queryParams.error.errors, ...metadata }
        return
      }

      const { active } = queryParams.data

      try {
        const getRentalBlocks =
          await propertyBaseAdapter.getRentalBlocksByRentalId(rentalId, {
            active,
          })

        if (!getRentalBlocks.ok) {
          if (getRentalBlocks.err === 'not-found') {
            ctx.status = 404
            ctx.body = { error: 'Rental ID not found', ...metadata }
            return
          }

          logger.error(
            { err: getRentalBlocks.err, metadata },
            'Internal server error'
          )
          ctx.status = 500
          ctx.body = { error: 'Internal server error', ...metadata }
          return
        }

        ctx.status = 200
        ctx.body = {
          content: getRentalBlocks.data,
          ...metadata,
        }
      } catch (error) {
        logger.error({ error, metadata }, 'Internal server error')
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
      }
    }
  )

  /**
   * @swagger
   * /residences/rental-blocks/export:
   *   get:
   *     summary: Export rental blocks to Excel
   *     tags:
   *       - Property base Service
   *     description: Generates and downloads an Excel file with all rental blocks matching the filters
   *     parameters:
   *       - in: query
   *         name: q
   *         schema:
   *           type: string
   *         description: Search term
   *       - in: query
   *         name: kategori
   *         schema:
   *           type: array
   *           items:
   *             type: string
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
   *         description: Filter by start date
   *       - in: query
   *         name: toDateLte
   *         schema:
   *           type: string
   *         description: Filter by end date
   *       - in: query
   *         name: active
   *         schema:
   *           type: boolean
   *         description: Filter by active status. true = currently active blocks, false = ended blocks. If omitted, all blocks.
   *     produces:
   *       - application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
   *     responses:
   *       200:
   *         description: Excel file download
   *       500:
   *         description: Internal server error
   */
  router.get('(.*)/residences/rental-blocks/export', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    try {
      const result = await propertyBaseAdapter.exportRentalBlocksToExcel(
        ctx.query
      )

      if (!result.ok) {
        logger.error({ err: result.err, metadata }, 'Export failed')
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      const timestamp = new Date().toISOString().split('T')[0]
      ctx.set(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      )
      ctx.set(
        'Content-Disposition',
        `attachment; filename="sparrlista-${timestamp}.xlsx"`
      )
      ctx.status = 200
      ctx.body = Buffer.from(result.data)
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /residences/rental-blocks/search:
   *   get:
   *     summary: Search rental blocks with server-side filtering
   *     tags:
   *       - Property base Service
   *     description: Search and filter rental blocks. Searches by rentalId and address.
   *     parameters:
   *       - in: query
   *         name: q
   *         schema:
   *           type: string
   *         description: Search term (searches rentalId, address)
   *       - in: query
   *         name: fields
   *         schema:
   *           type: string
   *         description: Comma-separated fields to search (default rentalId,address,propertyName,blockReason)
   *       - in: query
   *         name: kategori
   *         schema:
   *           type: array
   *           items:
   *             type: string
   *         style: form
   *         explode: true
   *         description: Filter by category (Bostad, Bilplats, Lokal, Förråd) - supports multiple values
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
   *         description: Filter blocks starting on or after this date
   *       - in: query
   *         name: toDateLte
   *         schema:
   *           type: string
   *         description: Filter blocks ending on or before this date
   *       - in: query
   *         name: active
   *         schema:
   *           type: boolean
   *         description: Filter by active status. true = currently active blocks, false = ended blocks. If omitted, all blocks.
   *       - in: query
   *         name: page
   *         schema:
   *           type: integer
   *           default: 1
   *       - in: query
   *         name: limit
   *         schema:
   *           type: integer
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
  router.get('(.*)/residences/rental-blocks/search', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    try {
      const result = await propertyBaseAdapter.searchRentalBlocks(ctx.query)

      if (!result.ok) {
        logger.error({ err: result.err, metadata }, 'Internal server error')
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.status = 200
      ctx.body = {
        ...result.data,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /residences/rental-blocks/all:
   *   get:
   *     summary: Get all rental blocks (paginated)
   *     tags:
   *       - Property base Service
   *     description: |
   *       Retrieves all rental blocks for residences across the system with pagination support.
   *       Blocks on sold stock are left out. Requires the realm role rental-blocks:read or api-access.
   *     parameters:
   *       - in: query
   *         name: active
   *         required: false
   *         schema:
   *           type: boolean
   *         description: Filter rental blocks by active status. true = currently active blocks, false = ended blocks. If omitted, include all blocks.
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
   *         description: Number of items per page
   *     responses:
   *       '200':
   *         description: Successfully retrieved all rental blocks.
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
   *       '400':
   *         description: Invalid query parameters, e.g. limit above 1000 or page below 1.
   *       '500':
   *         description: Internal server error.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/residences/rental-blocks/all', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const queryParams = schemas.GetAllRentalBlocksQueryParamsSchema.safeParse(
      ctx.query
    )

    if (!queryParams.success) {
      ctx.status = 400
      ctx.body = { error: queryParams.error.errors, ...metadata }
      return
    }

    const { active, page, limit } = queryParams.data

    try {
      const getAllRentalBlocksResult =
        await propertyBaseAdapter.getAllRentalBlocks({
          active,
          page,
          limit,
        })

      if (!getAllRentalBlocksResult.ok) {
        logger.error(
          { err: getAllRentalBlocksResult.err, metadata },
          'Internal server error'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.status = 200
      ctx.body = {
        ...getAllRentalBlocksResult.data,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /residences/rental-blocks/rental-ids:
   *   get:
   *     summary: Rental ids carrying a matching rental block
   *     description: >
   *       Lean bulk lookup - distinct rental ids only, no pagination or
   *       enrichment. Used by Odoo to render the "Spärr skadedjur" badge on
   *       every kanban card from a single call.
   *     tags:
   *       - Property base Service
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
   *         description: true = not yet ended (toDate >= today or null), false = already ended (toDate < today). If omitted, all blocks.
   *     responses:
   *       200:
   *         description: Successfully retrieved rental ids
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/RentalIdsWithBlockResponse'
   *       400:
   *         description: Invalid query parameters
   *       500:
   *         description: Internal server error
   */
  router.get('(.*)/residences/rental-blocks/rental-ids', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const queryParams =
      schemas.GetRentalIdsWithBlockQueryParamsSchema.safeParse(ctx.query)

    if (!queryParams.success) {
      ctx.status = 400
      ctx.body = { error: queryParams.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getRentalIdsWithBlock(
        queryParams.data
      )

      if (!result.ok) {
        logger.error({ err: result.err, metadata }, 'Internal server error')
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.status = 200
      ctx.body = { content: result.data, ...metadata }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /residences/block-reasons:
   *   get:
   *     summary: Get all block reasons
   *     tags:
   *       - Property base Service
   *     description: |
   *       Returns all available block reasons for rental blocks. Used for filtering dropdowns.
   *       Requires the realm role rental-blocks:read or api-access.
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
   *                     type: object
   *                     properties:
   *                       id:
   *                         type: string
   *                       caption:
   *                         type: string
   *       500:
   *         description: Internal server error
   */
  router.get('(.*)/residences/block-reasons', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    try {
      const result = await propertyBaseAdapter.getBlockReasons()

      if (!result.ok) {
        logger.error(
          { err: result.err, metadata },
          'Error fetching block reasons'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.status = 200
      ctx.body = {
        content: result.data,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /residences/search:
   *   get:
   *     summary: Search residences
   *     description: |
   *       Searches for residences by rental object id.
   *     tags:
   *       - Residences
   *     parameters:
   *       - in: query
   *         name: q
   *         required: true
   *         schema:
   *           type: string
   *         description: The search query (rental object id).
   *     responses:
   *       200:
   *         description: |
   *           Successfully retrieved residences matching the search query.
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
   *         description: Invalid query provided
   *       500:
   *         description: Internal server error
   */
  router.get('(.*)/residences/search', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const q = ctx.query.q as string

    logger.info(`GET /residences/search?q=${q}`)

    if (!q) {
      ctx.status = 400
      ctx.body = {
        error: 'Query parameter "q" is required',
        ...metadata,
      }
      return
    }

    try {
      const result = await propertyBaseAdapter.searchResidences(q)

      if (!result.ok) {
        logger.error(
          { err: result.err, metadata },
          'Error searching residences from property-base'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies Array<schemas.ResidenceSearchResult>,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /residences/summary/by-building-code/{buildingCode}:
   *   get:
   *     summary: Get residences by building code, optionally filtered by staircase code.
   *     description: Returns all residences belonging to a specific building, optionally filtered by staircase code.
   *     tags:
   *       - Property base Service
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
   *     security:
   *       - bearerAuth: []
   */
  router.get(
    '(.*)/residences/summary/by-building-code/:buildingCode',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const { buildingCode } = ctx.params
      const params = schemas.ResidenceSummaryQueryParamsSchema.safeParse(
        ctx.query
      )

      if (!params.success) {
        ctx.status = 400
        ctx.body = { error: params.error.errors, ...metadata }
        return
      }

      const { staircaseCode } = params.data

      try {
        const result =
          await propertyBaseAdapter.getResidenceSummariesByBuildingCode(
            buildingCode,
            staircaseCode
          )

        if (!result.ok) {
          logger.error(
            { err: result.err, metadata },
            'Error getting residence summaries from property-base'
          )
          ctx.status = 500
          ctx.body = { error: 'Internal server error', ...metadata }
          return
        }

        ctx.body = {
          content: result.data satisfies schemas.ResidenceSummary[],
          ...metadata,
        }
      } catch (error) {
        logger.error({ error, metadata }, 'Internal server error')
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
      }
    }
  )

  /**
   * @swagger
   * /staircases:
   *   get:
   *     summary: Get staircases for a building
   *     tags:
   *       - Property base Service
   *     description: Retrieves staircases for a building
   *     parameters:
   *       - in: query
   *         name: buildingCode
   *         required: true
   *         schema:
   *           type: string
   *         description: Code for the building to fetch staircases for
   *       - in: query
   *         name: staircaseCode
   *         required: false
   *         schema:
   *           type: string
   *         description: The code of the staircase (optional).
   *     responses:
   *       200:
   *         description: Successfully retrieved staircases.
   *         content:
   *           application/json:
   *             schema:
   *              type: object
   *              properties:
   *                content:
   *                  type: array
   *                  items:
   *                    $ref: '#/components/schemas/Staircase'
   *       400:
   *         description: Missing buildingCode
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Missing buildingCode
   *       500:
   *         description: Internal server error
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/staircases', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const queryParams = schemas.StaircasesQueryParamsSchema.safeParse(ctx.query)
    if (!queryParams.success) {
      ctx.status = 400
      ctx.body = { errors: queryParams.error.errors }
      return
    }
    const { buildingCode, staircaseCode } = queryParams.data

    try {
      const result = await propertyBaseAdapter.getStaircases(
        buildingCode,
        staircaseCode
      )
      if (!result.ok) {
        logger.error({ metadata, err: result.err }, 'Internal server error')
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies schemas.Staircase[],
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')

      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /rooms:
   *   get:
   *     summary: Get rooms by rental id.
   *     description: Returns all rooms belonging to a residence.
   *     tags:
   *       - Property base Service
   *     parameters:
   *       - in: query
   *         name: rentalId
   *         required: true
   *         schema:
   *           type: string
   *         description: The rental id of the residence.
   *       - in: query
   *         name: roomCode
   *         required: false
   *         schema:
   *           type: string
   *         description: The code of the room (optional).
   *     responses:
   *       200:
   *         description: Successfully retrieved the rooms.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/Room'
   *       400:
   *         description: Invalid query parameters.
   *       500:
   *         description: Internal server error.
   */
  router.get('(.*)/rooms', async (ctx) => {
    const queryParams = schemas.GetRoomsQueryParamsSchema.safeParse(ctx.query)
    if (!queryParams.success) {
      ctx.status = 400
      ctx.body = { errors: queryParams.error.errors }
      return
    }

    const { rentalId, roomCode } = queryParams.data

    const metadata = generateRouteMetadata(ctx)

    try {
      const result = await propertyBaseAdapter.getRooms(rentalId, roomCode)
      if (!result.ok) {
        logger.error(
          { err: result.err, metadata },
          'Error getting rooms from property-base'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies Array<schemas.Room>,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /rooms:
   *   post:
   *     summary: Create a room for a residence.
   *     description: |
   *       Forwards to property-base-service which performs a transactional
   *       3-table Xpand write (cmobj, barum, babuf). Returns the created
   *       Room in the same shape as GET /rooms.
   *     tags:
   *       - Property base Service
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/CreateRoomRequest'
   *     responses:
   *       201:
   *         description: Room created.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/Room'
   *       400:
   *         description: Invalid request body.
   *       404:
   *         description: Residence not found.
   *       500:
   *         description: Internal server error.
   */
  // Note: literal '/rooms' rather than '(.*)/rooms' — the wildcard prefix
  // (used elsewhere in this file) would also match e.g.
  // /inspections/internal/:id/rooms and intercept that route's POST.
  router.post('/rooms', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const parsed = schemas.CreateRoomRequestSchema.safeParse(ctx.request.body)
    if (!parsed.success) {
      ctx.status = 400
      ctx.body = { errors: parsed.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.createRoom(parsed.data)
      if (!result.ok) {
        if (result.err === 'not-found') {
          ctx.status = 404
          ctx.body = { error: 'Residence not found', ...metadata }
          return
        }
        if (result.err === 'validation') {
          ctx.status = 400
          ctx.body = {
            error: 'Validation error from property service',
            ...metadata,
          }
          return
        }
        logger.error({ err: result.err, metadata }, 'Error creating room')
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.status = 201
      ctx.body = {
        content: result.data satisfies schemas.Room,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /rooms/by-facility-id/{facilityId}:
   *   get:
   *     summary: Get rooms by facility id.
   *     description: Returns all rooms belonging to a facility.
   *     tags:
   *       - Property base Service
   *     parameters:
   *       - in: path
   *         name: facilityId
   *         required: true
   *         schema:
   *           type: string
   *         description: The id of the facility.
   *     responses:
   *       200:
   *         description: Successfully retrieved the rooms.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/Room'
   *       500:
   *         description: Internal server error.
   */
  router.get('(.*)/rooms/by-facility-id/:facilityId', async (ctx) => {
    const { facilityId } = ctx.params
    const metadata = generateRouteMetadata(ctx)

    try {
      const result = await propertyBaseAdapter.getRoomsByFacilityId(facilityId)
      if (!result.ok) {
        logger.error(
          { err: result.err, metadata },
          'Error getting rooms by facility id from property-base'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies Array<schemas.Room>,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /parking-spaces/by-rental-id/{rentalId}:
   *   get:
   *     summary: Get parking space data by rentalId
   *     tags:
   *       - Property base Service
   *     description: Retrieves parking space data by rentalId
   *     parameters:
   *       - in: path
   *         name: rentalId
   *         required: true
   *         schema:
   *           type: string
   *         description: Rental id to fetch parking space for
   *     responses:
   *       200:
   *         description: Successfully retrieved parking space.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ParkingSpace'
   *       404:
   *         description: Parking space not found
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Parking space not found
   *       500:
   *         description: Internal server error. Failed to retrieve parking space data.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/parking-spaces/by-rental-id/:rentalId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { rentalId } = ctx.params

    try {
      const response =
        await propertyBaseAdapter.getParkingSpaceByRentalId(rentalId)

      if (!response.ok) {
        if (response.err === 'not-found') {
          ctx.status = 404
          ctx.body = { error: 'Parking space not found', ...metadata }
          return
        }

        logger.error({ metadata, err: response.err }, 'Internal server error')
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }
      ctx.status = 200

      ctx.body = {
        content: schemas.ParkingSpaceSchema.parse(response.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /maintenance-units/by-rental-id/{rentalId}:
   *   get:
   *     summary: Get maintenance units by rental id.
   *     description: Returns all maintenance units belonging to a rental property.
   *     tags:
   *       - Property base Service
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: rentalId
   *         required: true
   *         schema:
   *           type: string
   *         description: The ID of the rental property for which to retrieve maintenance units.
   *     responses:
   *       200:
   *         description: Successfully retrieved the maintenance units.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/MaintenanceUnit'
   *       400:
   *         description: Invalid query parameters.
   *       500:
   *         description: Internal server error.
   */
  router.get('(.*)/maintenance-units/by-rental-id/:rentalId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { rentalId } = ctx.params

    try {
      const result =
        await propertyBaseAdapter.getMaintenanceUnitsForRentalProperty(rentalId)
      if (!result.ok) {
        logger.error(
          {
            err: result.err,
            metadata,
          },
          'Error getting maintenance units from property-base'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies Array<schemas.MaintenanceUnit>,
        ...metadata,
      }
    } catch (error) {
      logger.error({ metadata, error }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /maintenance-units/by-building-code/{buildingCode}:
   *   get:
   *     summary: Get maintenance units by building code.
   *     description: Returns all maintenance units belonging to a building.
   *     tags:
   *       - Property base Service
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: buildingCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The code of the building for which to retrieve maintenance units.
   *     responses:
   *       200:
   *         description: Successfully retrieved the maintenance units.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/MaintenanceUnit'
   *       400:
   *         description: Invalid query parameters.
   *       500:
   *         description: Internal server error.
   */
  router.get(
    '(.*)/maintenance-units/by-building-code/:buildingCode',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const { buildingCode } = ctx.params

      logger.info(
        metadata,
        `GET /maintenance-units/by-building-code/${buildingCode}`
      )

      try {
        const result =
          await propertyBaseAdapter.getMaintenanceUnitsByBuildingCode(
            buildingCode
          )

        if (!result.ok) {
          if (result.err === 'not-found') {
            ctx.status = 404
            ctx.body = { error: 'No maintenance units found', ...metadata }
            return
          }

          logger.error(
            { err: result.err, metadata },
            'Error getting maintenance units from property-base'
          )
          ctx.status = 500
          ctx.body = { error: 'Internal server error', ...metadata }
          return
        }

        ctx.body = {
          content: result.data satisfies Array<schemas.MaintenanceUnit>,
          ...metadata,
        }
      } catch (error) {
        logger.error({ error, metadata }, 'Internal server error')
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
      }
    }
  )

  /**
   * @swagger
   * /maintenance-units/by-contact-code/{contactCode}:
   *   get:
   *     summary: Get maintenance units by contact code.
   *     description: Returns all maintenance units belonging to a contact code.
   *     tags:
   *       - Property base Service
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The contact code for which to retrieve maintenance units.
   *     responses:
   *       200:
   *         description: Successfully retrieved the maintenance units.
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
   *                       ok:
   *                         type: boolean
   *                       data:
   *                         type: array
   *                         items:
   *                           $ref: '#/components/schemas/MaintenanceUnit'
   *       400:
   *         description: Invalid query parameters.
   *       500:
   *         description: Internal server error.
   */
  router.get(
    '(.*)/maintenance-units/by-contact-code/:contactCode',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      try {
        const leases = await leasingAdapter.getLeasesByContactCode(
          ctx.params.contactCode,
          {
            status: ['current', 'upcoming'],
          }
        )

        // TODO: This (Promise.all) doesn't work as intended because getMaintenanceUnitsForRentalProperty is not going to throw an error bc of AdapterResult
        const promises = leases
          .filter((lease) => lease.type === LeaseType.HousingContract)
          .map((lease) =>
            propertyBaseAdapter.getMaintenanceUnitsForRentalProperty(
              lease.rentalPropertyId
            )
          )

        const maintenanceUnits = await Promise.all(promises).then((units) =>
          units.filter((unit) => unit !== undefined).flat()
        )

        if (maintenanceUnits && maintenanceUnits.length > 0) {
          ctx.status = 200
          ctx.body = { content: maintenanceUnits, ...metadata }
        } else {
          ctx.status = 200
          ctx.body = {
            content: [],
            reason: 'No maintenance units found',
            ...metadata,
          }
          logger.info('No maintenance units found')
          return
        }
      } catch (error) {
        // Not the raw error: an AxiosError carries the request headers,
        // including the service token.
        logger.error(
          {
            status: isAxiosError(error) ? error.response?.status : undefined,
            error: errorMessage(error),
          },
          'Failed to get maintenance units by contact code'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }
    }
  )

  /**
   * @swagger
   * /facilities/by-rental-id/{rentalId}:
   *   get:
   *     summary: Get facility by rental id.
   *     description: Returns facility.
   *     tags:
   *       - Property base Service
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: rentalId
   *         required: true
   *         schema:
   *           type: string
   *         description: The rental id of the facility.
   *     responses:
   *       200:
   *         description: Successfully retrieved the facility.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/FacilityDetails'
   *       404:
   *         description: Not found.
   *       500:
   *         description: Internal server error.
   */
  router.get('(.*)/facilities/by-rental-id/:rentalId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { rentalId } = ctx.params

    logger.info(`GET /facilities/by-rental-id/${rentalId}`)

    try {
      const result = await propertyBaseAdapter.getFacilityByRentalId(rentalId)

      if (!result.ok) {
        if (result.err === 'not-found') {
          ctx.status = 404
          ctx.body = { error: 'Facility not found', ...metadata }
          return
        }

        logger.error(
          { err: result.err },
          'Error getting facility from property-base'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies schemas.FacilityDetails,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')

      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /maintenance-units/by-property-code/{code}:
   *   get:
   *     summary: Get maintenance units by property code.
   *     description: Returns all maintenance units belonging to a property.
   *     tags:
   *       - Property base Service
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: code
   *         required: true
   *         schema:
   *           type: string
   *         description: The code of the property for which to retrieve maintenance units.
   *     responses:
   *       200:
   *         description: Successfully retrieved the maintenance units.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/MaintenanceUnit'
   *       400:
   *         description: Invalid query parameters.
   *       500:
   *         description: Internal server error.
   */
  router.get('(.*)/maintenance-units/by-property-code/:code', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { code } = ctx.params

    logger.info(`GET /maintenance-units/by-property-code/${code}`)

    try {
      const result =
        await propertyBaseAdapter.getMaintenanceUnitsByPropertyCode(code)
      if (!result.ok) {
        logger.error(
          {
            err: result.err,
            metadata,
          },
          'Error getting maintenance units from property-base'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies Array<schemas.MaintenanceUnit>,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /maintenance-units/by-code/{code}:
   *   get:
   *     summary: Get a maintenance unit by its code
   *     description: Returns a single maintenance unit by its unique code.
   *     tags:
   *       - Property base Service
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: code
   *         required: true
   *         schema:
   *           type: string
   *         description: The code of the maintenance unit to retrieve.
   *     responses:
   *       200:
   *         description: Successfully retrieved the maintenance unit.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/MaintenanceUnit'
   *       404:
   *         description: Maintenance unit not found.
   *       500:
   *         description: Internal server error.
   */
  router.get('(.*)/maintenance-units/by-code/:code', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { code } = ctx.params

    logger.info(`GET /maintenance-units/by-code/${code}`)

    try {
      const result = await propertyBaseAdapter.getMaintenanceUnitByCode(code)
      if (!result.ok) {
        logger.error(
          {
            err: result.err,
            metadata,
          },
          'Error getting maintenance unit from property-base'
        )
        ctx.status = 404
        ctx.body = { error: 'Maintenance unit not found', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies schemas.MaintenanceUnit,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /maintenance-units/search:
   *   get:
   *     summary: Search maintenance units
   *     description: |
   *       Searches for maintenance units by code.
   *     tags:
   *       - Property base Service
   *     parameters:
   *       - in: query
   *         name: q
   *         required: true
   *         schema:
   *           type: string
   *         description: The search query (maintenance unit code).
   *     responses:
   *       200:
   *         description: |
   *           Successfully retrieved maintenance units matching the search query.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/MaintenanceUnit'
   *       400:
   *         description: Invalid query provided
   *       500:
   *         description: Internal server error
   */
  router.get('(.*)/maintenance-units/search', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const q = ctx.query.q as string

    logger.info(`GET /maintenance-units/search?q=${q}`)

    if (!q) {
      ctx.status = 400
      ctx.body = {
        error: 'Query parameter "q" is required',
        ...metadata,
      }
      return
    }

    try {
      const result = await propertyBaseAdapter.searchMaintenanceUnits(q)

      if (!result.ok) {
        logger.error(
          { err: result.err, metadata },
          'Error searching maintenance units from property-base'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies Array<schemas.MaintenanceUnit>,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /facilities/by-property-code/{propertyCode}:
   *   get:
   *     summary: Get facilities by property code.
   *     description: Returns all facilities belonging to a property.
   *     tags:
   *       - Property base Service
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: propertyCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The code of the property for which to retrieve facilities.
   *     responses:
   *       200:
   *         description: Successfully retrieved the facilities.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     type: object
   *       404:
   *         description: Facilities not found.
   *       500:
   *         description: Internal server error.
   */
  router.get('(.*)/facilities/by-property-code/:propertyCode', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { propertyCode } = ctx.params

    logger.info(`GET /facilities/by-property-code/${propertyCode}`)

    try {
      const result =
        await propertyBaseAdapter.getFacilitiesByPropertyCode(propertyCode)

      if (!result.ok) {
        if (result.err === 'not-found') {
          ctx.status = 404
          ctx.body = { error: 'Facilities not found', ...metadata }
          return
        }

        logger.error(
          { err: result.err, metadata },
          'Error getting facilities from property-base'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies Array<schemas.FacilityDetails>,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /facilities/by-building-code/{buildingCode}:
   *   get:
   *     summary: Get facilities by building code.
   *     description: Returns all facilities belonging to a building.
   *     tags:
   *       - Property base Service
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: buildingCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The code of the building for which to retrieve facilities.
   *     responses:
   *       200:
   *         description: Successfully retrieved the facilities.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     type: object
   *       404:
   *         description: Facilities not found.
   *       500:
   *         description: Internal server error.
   */
  router.get('(.*)/facilities/by-building-code/:buildingCode', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { buildingCode } = ctx.params

    logger.info(`GET /facilities/by-building-code/${buildingCode}`)

    try {
      const result =
        await propertyBaseAdapter.getFacilitiesByBuildingCode(buildingCode)

      if (!result.ok) {
        if (result.err === 'not-found') {
          ctx.status = 404
          ctx.body = { error: 'Facilities not found', ...metadata }
          return
        }

        logger.error(
          { err: result.err, metadata },
          'Error getting facilities from property-base'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies Array<schemas.FacilityDetails>,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /facilities/search:
   *   get:
   *     summary: Search facilities
   *     description: |
   *       Searches for facilities by rental id.
   *     tags:
   *       - Facilities
   *     parameters:
   *       - in: query
   *         name: q
   *         required: true
   *         schema:
   *           type: string
   *         description: The search query (rental id).
   *     responses:
   *       200:
   *         description: |
   *           Successfully retrieved facilities matching the search query.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/FacilitySearchResult'
   *       400:
   *         description: Invalid query provided
   *       500:
   *         description: Internal server error
   */
  router.get('(.*)/facilities/search', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const q = ctx.query.q as string

    logger.info(`GET /facilities/search?q=${q}`)

    if (!q) {
      ctx.status = 400
      ctx.body = {
        error: 'Query parameter "q" is required',
        ...metadata,
      }
      return
    }

    try {
      const result = await propertyBaseAdapter.searchFacilities(q)

      if (!result.ok) {
        logger.error(
          { err: result.err, metadata },
          'Error searching facilities from property-base'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies Array<schemas.FacilitySearchResult>,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /parking-spaces/search:
   *   get:
   *     summary: Search parking spaces
   *     description: |
   *       Searches for parking spaces by rental id.
   *     tags:
   *       - Parking Spaces
   *     parameters:
   *       - in: query
   *         name: q
   *         required: true
   *         schema:
   *           type: string
   *         description: The search query (rental id).
   *     responses:
   *       200:
   *         description: |
   *           Successfully retrieved parking spaces matching the search query.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/ParkingSpaceSearchResult'
   *       400:
   *         description: Invalid query provided
   *       500:
   *         description: Internal server error
   */
  router.get('(.*)/parking-spaces/search', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const q = ctx.query.q as string

    logger.info(`GET /parking-spaces/search?q=${q}`)

    if (!q) {
      ctx.status = 400
      ctx.body = {
        error: 'Query parameter "q" is required',
        ...metadata,
      }
      return
    }

    try {
      const result = await propertyBaseAdapter.searchParkingSpaces(q)

      if (!result.ok) {
        logger.error(
          { err: result.err, metadata },
          'Error searching parking spaces from property-base'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: result.data satisfies Array<schemas.ParkingSpaceSearchResult>,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /apartments/{objectNumber}/temperatures:
   *   get:
   *     summary: Get indoor temperatures for an apartment
   *     description: |
   *       Fetches indoor temperature time series for an apartment by its object
   *       number, sourced from the EcoGuard "Curves" platform. Each series entry
   *       corresponds to one sub-node (sensor) under the apartment node, with
   *       avg/min/max merged per time bucket. Defaults to the last 24 hours at
   *       hourly intervals.
   *     tags:
   *       - Property base Service
   *     parameters:
   *       - in: path
   *         name: objectNumber
   *         required: true
   *         schema:
   *           type: string
   *         description: Apartment object number (e.g. "806-032-01-0101").
   *       - in: query
   *         name: from
   *         required: false
   *         schema:
   *           type: integer
   *         description: Unix timestamp (seconds) for range start. Defaults to `to - 86400`.
   *       - in: query
   *         name: to
   *         required: false
   *         schema:
   *           type: integer
   *         description: Unix timestamp (seconds) for range end. Defaults to now.
   *       - in: query
   *         name: interval
   *         required: false
   *         schema:
   *           type: string
   *           enum: [H, D]
   *         description: Aggregation bucket size. Defaults to "H" (hourly).
   *     responses:
   *       200:
   *         description: Temperature series successfully retrieved.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ApartmentTemperaturesResponse'
   *       400:
   *         description: Invalid query parameters.
   *       404:
   *         description: No apartment node found for the given object number.
   *       500:
   *         description: Internal server error.
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/apartments/:objectNumber/temperatures', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const params = schemas.ApartmentTemperaturesQueryParamsSchema.safeParse(
      ctx.query
    )
    if (!params.success) {
      ctx.status = 400
      ctx.body = { error: params.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getApartmentTemperatures(
        ctx.params.objectNumber,
        params.data
      )

      if (!result.ok) {
        if (result.err === 'not-found') {
          ctx.status = 404
          ctx.body = { error: 'apartment-node-not-found', ...metadata }
          return
        }
        logger.error(
          { err: result.err, metadata },
          'Error fetching apartment temperatures from property-base'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = { content: result.data, ...metadata }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })
}
