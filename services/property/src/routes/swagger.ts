import KoaRouter from '@koa/router'
import swaggerJsdoc from 'swagger-jsdoc'
import { property } from '@onecore/types'
import { zodToOpenApiSchemas } from '@onecore/utilities'
import { z } from 'zod'

import * as types from '@src/types'

import { swaggerSpec } from '../swagger'

const schemas = {
  ...zodToOpenApiSchemas('Residence', types.ResidenceSchema),
  ...zodToOpenApiSchemas('ResidenceDetails', types.ResidenceDetailedSchema),
  ...zodToOpenApiSchemas('ResidenceMedia', property.ResidenceMediaSchema),
  ...zodToOpenApiSchemas(
    'ResidenceSearchResult',
    types.ResidenceSearchResultSchema
  ),
  ...zodToOpenApiSchemas('Building', types.BuildingSchema),
  ...zodToOpenApiSchemas('Property', types.PropertySchema),
  ...zodToOpenApiSchemas('PropertyAreas', property.PropertyAreasSchema),
  ...zodToOpenApiSchemas('PropertyDetails', types.PropertyDetailsSchema),
  ...zodToOpenApiSchemas('Staircase', types.StaircaseSchema),
  ...zodToOpenApiSchemas('Room', types.RoomSchema),
  ...zodToOpenApiSchemas('CreateRoomRequest', types.CreateRoomRequestSchema),
  ...zodToOpenApiSchemas('Company', types.CompanySchema),
  ...zodToOpenApiSchemas('CompanyDetails', types.CompanyDetailsSchema),
  ...zodToOpenApiSchemas('MaintenanceUnit', types.MaintenanceUnitSchema),
  ...zodToOpenApiSchemas('ResidenceDetailed', types.ResidenceDetailedSchema),
  ...zodToOpenApiSchemas('ResidenceSummary', types.ResidenceSummarySchema),
  ...zodToOpenApiSchemas(
    'GetResidenceByRentalIdResponse',
    types.GetResidenceByRentalIdResponseSchema
  ),
  ...zodToOpenApiSchemas('ParkingSpace', types.ParkingSpaceSchema),
  ...zodToOpenApiSchemas(
    'ParkingSpaceSearchResult',
    types.ParkingSpaceSearchResultSchema
  ),
  ...zodToOpenApiSchemas('FacilityDetails', types.FacilityDetailsSchema),
  ...zodToOpenApiSchemas(
    'FacilitySearchResult',
    types.FacilitySearchResultSchema
  ),
  ...zodToOpenApiSchemas(
    'GetFacilityByRentalIdResponse',
    types.GetFacilityByRentalIdResponseSchema
  ),
  ...zodToOpenApiSchemas(
    'GetFacilitiesByPropertyCodeResponse',
    types.GetFacilitiesByPropertyCodeResponseSchema
  ),
  ...zodToOpenApiSchemas(
    'GetFacilitiesByBuildingCodeResponse',
    types.GetFacilitiesByBuildingCodeResponseSchema
  ),
  ...zodToOpenApiSchemas('RentalBlock', types.RentalBlockSchema),
  ...zodToOpenApiSchemas(
    'RentalBlockWithRentalObject',
    types.RentalBlockWithRentalObjectSchema
  ),
  ...zodToOpenApiSchemas('BlockReason', types.BlockReasonSchema),
  ...zodToOpenApiSchemas(
    'GetRentalIdsWithBlockResponse',
    types.GetRentalIdsWithBlockResponseSchema
  ),
  ...zodToOpenApiSchemas('ComponentCategory', types.ComponentCategorySchema),
  ...zodToOpenApiSchemas(
    'CreateComponentCategoryRequest',
    types.CreateComponentCategorySchema
  ),
  ...zodToOpenApiSchemas(
    'UpdateComponentCategoryRequest',
    types.UpdateComponentCategorySchema
  ),
  ...zodToOpenApiSchemas('ComponentType', types.ComponentTypeSchema),
  ...zodToOpenApiSchemas('ComponentSubtype', types.ComponentSubtypeSchema),
  ...zodToOpenApiSchemas('ComponentModel', types.ComponentModelSchema),
  ...zodToOpenApiSchemas('Component', types.ComponentSchema),
  ...zodToOpenApiSchemas(
    'ComponentInstallation',
    types.ComponentInstallationSchema
  ),
  ...zodToOpenApiSchemas(
    'CreateComponentTypeRequest',
    types.CreateComponentTypeSchema
  ),
  ...zodToOpenApiSchemas(
    'UpdateComponentTypeRequest',
    types.UpdateComponentTypeSchema
  ),
  ...zodToOpenApiSchemas(
    'CreateComponentSubtypeRequest',
    types.CreateComponentSubtypeSchema
  ),
  ...zodToOpenApiSchemas(
    'UpdateComponentSubtypeRequest',
    types.UpdateComponentSubtypeSchema
  ),
  ...zodToOpenApiSchemas(
    'CreateComponentModelRequest',
    types.CreateComponentModelSchema
  ),
  ...zodToOpenApiSchemas(
    'UpdateComponentModelRequest',
    types.UpdateComponentModelSchema
  ),
  ...zodToOpenApiSchemas('CreateComponentRequest', types.CreateComponentSchema),
  ...zodToOpenApiSchemas('UpdateComponentRequest', types.UpdateComponentSchema),
  ...zodToOpenApiSchemas(
    'CreateComponentInstallationRequest',
    types.CreateComponentInstallationSchema
  ),
  ...zodToOpenApiSchemas(
    'UpdateComponentInstallationRequest',
    types.UpdateComponentInstallationSchema
  ),
  ...zodToOpenApiSchemas('Document', types.DocumentSchema),
  ...zodToOpenApiSchemas('DocumentWithUrl', types.DocumentWithUrlSchema),
  ...zodToOpenApiSchemas(
    'AnalyzeComponentImageRequest',
    property.AnalyzeComponentImageRequestSchema
  ),
  ...zodToOpenApiSchemas(
    'AnalyzeComponentImageError',
    z.object({
      error: z.string(),
      reason: property.AnalyzeComponentImageErrorCodeSchema,
    })
  ),
  ...zodToOpenApiSchemas(
    'AIComponentAnalysis',
    property.AIComponentAnalysisSchema
  ),
  ...zodToOpenApiSchemas('CostCenterTree', types.CostCenterTreeSchema),
  ...zodToOpenApiSchemas('CostCenterSummary', types.CostCenterSummarySchema),
  ...zodToOpenApiSchemas(
    'KvvAreaWithCostCenter',
    types.KvvAreaWithCostCenterSchema
  ),
  ...zodToOpenApiSchemas(
    'PropertyKvvAreaLookup',
    types.PropertyKvvAreaLookupSchema
  ),
  ...zodToOpenApiSchemas('PropertyTree', types.PropertyTreeSchema),
  ...zodToOpenApiSchemas(
    'RentalObjectSubtype',
    types.RentalObjectSubtypeSchema
  ),
  ...zodToOpenApiSchemas(
    'PutPropertyKvvAreaBody',
    types.PutPropertyKvvAreaBodySchema
  ),
  ...zodToOpenApiSchemas(
    'PropertyKvvAreaLink',
    types.PropertyKvvAreaLinkSchema
  ),
  ...zodToOpenApiSchemas('KvvArea', types.KvvAreaSchema),
  ...zodToOpenApiSchemas('MarketArea', types.MarketAreaSchema),
  ...zodToOpenApiSchemas(
    'RentalObjectSummary',
    types.RentalObjectSummarySchema
  ),
  ...zodToOpenApiSchemas(
    'RentalObjectDetails',
    types.RentalObjectDetailsSchema
  ),
}

swaggerSpec.definition.components = {
  ...swaggerSpec.definition.components,
  schemas,
}

const swaggerOptions = swaggerJsdoc(swaggerSpec)

export const routes = (router: KoaRouter) => {
  router.get('/swagger.json', async (ctx) => {
    ctx.set('Content-Type', 'application/json')
    ctx.body = swaggerOptions
  })
}
