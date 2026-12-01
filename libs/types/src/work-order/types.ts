import { z } from 'zod'
import {
  AddWorkOrderMessageRequestSchema,
  CloseWorkOrderRequestSchema,
  CreateInspectionWorkOrderGroupSchema,
  CreateInspectionWorkOrderResultSchema,
  CreateInspectionWorkOrdersRequestSchema,
  CreateInspectionWorkOrdersResponseSchema,
  MaintenanceTeamSchema,
  WorkOrderInvalidAttachmentReasonSchema,
  WorkOrderMessageImageSchema,
} from './schema'

export type MaintenanceTeam = z.infer<typeof MaintenanceTeamSchema>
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
export type CloseWorkOrderRequest = z.infer<typeof CloseWorkOrderRequestSchema>
export type WorkOrderMessageImage = z.infer<typeof WorkOrderMessageImageSchema>
export type AddWorkOrderMessageRequest = z.infer<
  typeof AddWorkOrderMessageRequestSchema
>
export type WorkOrderInvalidAttachmentReason = z.infer<
  typeof WorkOrderInvalidAttachmentReasonSchema
>
