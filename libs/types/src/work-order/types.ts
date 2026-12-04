import { z } from 'zod'
import {
  CreateInspectionWorkOrderGroupSchema,
  CreateInspectionWorkOrderResultSchema,
  CreateInspectionWorkOrdersRequestSchema,
  CreateInspectionWorkOrdersResponseSchema,
  InspectionWorkOrderComponentSchema,
  MaintenanceTeamSchema,
} from './schema'

export type MaintenanceTeam = z.infer<typeof MaintenanceTeamSchema>
export type InspectionWorkOrderComponent = z.infer<
  typeof InspectionWorkOrderComponentSchema
>
export type CreateInspectionWorkOrderGroup = z.infer<
  typeof CreateInspectionWorkOrderGroupSchema
>
export type CreateInspectionWorkOrdersRequest = z.infer<
  typeof CreateInspectionWorkOrdersRequestSchema
>
export type CreateInspectionWorkOrderResult = z.infer<
  typeof CreateInspectionWorkOrderResultSchema
>
export type CreateInspectionWorkOrdersResponse = z.infer<
  typeof CreateInspectionWorkOrdersResponseSchema
>
