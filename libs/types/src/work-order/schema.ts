import { z } from 'zod'

// Odoo "Resursgrupp" (maintenance.team) — the board a work order is routed to.
export const MaintenanceTeamSchema = z.object({
  id: z.number(),
  name: z.string(),
})

// One work order per resursgrupp: the components an inspector assigned to a
// team are aggregated into `descriptionHtml` (HTML, <br>-joined).
export const CreateInspectionWorkOrderGroupSchema = z.object({
  maintenanceTeamId: z.number(),
  maintenanceTeamName: z.string(),
  descriptionHtml: z.string(),
})

// Frontend → core: the inspector groups damaged components by resursgrupp. Core
// resolves the rental property from `rentalObjectCode` before calling the
// work-order service.
export const CreateInspectionWorkOrdersRequestSchema = z.object({
  rentalObjectCode: z.string(),
  // Keys the Odoo records to the inspection so retries and re-submissions
  // upsert the existing request instead of creating duplicates. Optional for
  // clients that predate the field — without it, creation is not idempotent.
  inspectionId: z.string().optional(),
  groups: z.array(CreateInspectionWorkOrderGroupSchema).min(1),
})

// Per-group outcome — the batch is N separate Odoo commits, not a transaction,
// so each group succeeds or fails independently.
export const CreateInspectionWorkOrderResultSchema = z.object({
  maintenanceTeamId: z.number(),
  ok: z.boolean(),
  workOrderId: z.number().optional(),
  err: z.string().optional(),
})

export const CreateInspectionWorkOrdersResponseSchema = z.object({
  results: z.array(CreateInspectionWorkOrderResultSchema),
})

// Tenant → Odoo, via core and the work-order service: asks the handler to
// close a work order. Odoo decides. The reason is optional free text shown to
// the handler in the chatter. The bound is enforced here, in the shared schema,
// so core and the work-order service both answer 400 before Odoo is called.
export const CLOSE_WORK_ORDER_REASON_MAX_LENGTH = 1000

export const CloseWorkOrderRequestSchema = z.object({
  reason: z.string().max(CLOSE_WORK_ORDER_REASON_MAX_LENGTH).optional(),
})

// Tenant → Odoo, via core and the work-order service: a message on an ongoing
// work order, optionally with images. The work-order service decides a file's
// type from its content (magic bytes), so ImageType is accepted but ignored.
export const WORK_ORDER_MESSAGE_MAX_FILES = 5
export const WORK_ORDER_MESSAGE_MAX_FILE_BYTES = 10 * 1024 * 1024
export const WORK_ORDER_MESSAGE_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/heic',
] as const

export const WorkOrderMessageImageSchema = z.object({
  Filename: z.string().min(1),
  ImageType: z.number(),
  Base64String: z.string().min(1),
})

// An image without text is a valid message, so a blank message is only
// rejected when there are no images. The message is passed on untrimmed.
export const AddWorkOrderMessageRequestSchema = z
  .object({
    message: z.string(),
    images: z.array(WorkOrderMessageImageSchema).optional(),
  })
  .refine(
    ({ message, images }) =>
      message.trim().length > 0 || (images !== undefined && images.length > 0),
    {
      message: 'A message needs text or at least one image',
      path: ['message'],
    }
  )

export const WorkOrderInvalidAttachmentReasonSchema = z.enum([
  'too-many-files',
  'file-too-large',
  'file-type-not-allowed',
])
