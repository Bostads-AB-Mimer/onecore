import { z } from 'zod'

export const CoreWorkOrderMessageSchema = z.object({
  id: z.number(),
  body: z.string(),
  messageType: z.string(),
  author: z.string(),
  createDate: z.coerce.date(),
})

export const CoreWorkOrderSchema = z.object({
  accessCaption: z.string(),
  caption: z.string(),
  code: z.string(),
  contactCode: z.string(),
  description: z.string(),
  detailsCaption: z.string(),
  externalResource: z.boolean(),
  id: z.string(),
  lastChanged: z.coerce.date(),
  priority: z.string(),
  registered: z.coerce.date(),
  dueDate: z.union([z.null(), z.coerce.date()]),
  rentalObjectCode: z.string(),
  status: z.string(),
  maintenanceTeam: z.string().nullable().optional(),
  hiddenFromMyPages: z.boolean().optional(),
  // True while the tenant's request to close the case awaits a decision in Odoo.
  closeRequestPending: z.boolean(),
  workOrderRows: z.array(
    z.object({
      description: z.string().nullable(),
      locationCode: z.string().nullable(),
      equipmentCode: z.string().nullable(),
    })
  ),
  messages: z.array(CoreWorkOrderMessageSchema).optional(),
  url: z.string().optional(),
})

export const CoreXpandWorkOrderSchema = z.object({
  accessCaption: z.string(),
  caption: z.string().nullable(),
  code: z.string(),
  contactCode: z.string().nullable(),
  id: z.string(),
  lastChanged: z.coerce.date(),
  priority: z.string().nullable(),
  registered: z.coerce.date(),
  dueDate: z.union([z.null(), z.coerce.date()]),
  rentalObjectCode: z.string(),
  status: z.string(),
})

export const CoreXpandWorkOrderDetailsSchema = z.object({
  accessCaption: z.string(),
  caption: z.string().nullable(),
  code: z.string(),
  contactCode: z.string().nullable(),
  description: z.string(),
  id: z.string(),
  lastChanged: z.coerce.date(),
  priority: z.string().nullable(),
  registered: z.coerce.date(),
  dueDate: z.union([z.null(), z.coerce.date()]),
  rentalObjectCode: z.string(),
  status: z.string(),
  workOrderRows: z.array(
    z.object({
      description: z.string().nullable(),
      locationCode: z.string().nullable(),
      equipmentCode: z.string().nullable(),
    })
  ),
})

export const CreateWorkOrderResponseSchema = z.object({
  newWorkOrderId: z.number(),
})

// Shared with the work-order service via @onecore/types
// (libs/types/src/work-order/schema.ts) — re-exported so core's swagger
// registration and consumers keep a single import path.
export {
  MaintenanceTeamSchema,
  CreateInspectionWorkOrdersRequestSchema,
  CreateInspectionWorkOrdersResponseSchema,
  CloseWorkOrderRequestSchema,
} from '@onecore/types'

export const GetWorkOrdersFromXpandQuerySchema = z.object({
  skip: z.coerce.number().optional(),
  limit: z.coerce.number().optional(),
  sortAscending: z
    .string()
    .transform((s) => (s === 'true' ? true : false))
    .optional(),
})

export const TenantComponentOptionsQuerySchema = z.object({
  contactCode: z.string().min(1),
  rentalObjectCode: z.string().min(1),
})

export const TenantComponentOptionSchema = z.object({
  id: z.string(),
  typeName: z.string(),
  subtypeName: z.string().nullable(),
  modelName: z.string().nullable(),
  manufacturer: z.string().nullable(),
  roomId: z.string(),
  roomName: z.string(),
  equipmentCodes: z.array(z.string()),
})

export type CoreWorkOrderMessage = z.infer<typeof CoreWorkOrderMessageSchema>
export type CoreWorkOrder = z.infer<typeof CoreWorkOrderSchema>
export type CoreXpandWorkOrder = z.infer<typeof CoreXpandWorkOrderSchema>
export type CoreXpandWorkOrderDetails = z.infer<
  typeof CoreXpandWorkOrderDetailsSchema
>
export type CreateWorkOrderResponse = z.infer<
  typeof CreateWorkOrderResponseSchema
>
export type {
  MaintenanceTeam,
  CreateInspectionWorkOrdersResponse,
} from '@onecore/types'
export type TenantComponentOption = z.infer<typeof TenantComponentOptionSchema>

export const LogCallRequestSchema = z.object({
  // od-<odoo id> of the errand the call was about, e.g. od-12345.
  workOrderCode: z.string().min(1),
  contactCode: z.string().min(1),
  phoneNumber: z.string().min(1),
  // Taken from the body: source systems authenticate with a service account.
  triggeredByUser: z.string().optional(),
  // The system the call was made from, stored as the dispatch provider.
  source: z.string().min(1).optional(),
})
