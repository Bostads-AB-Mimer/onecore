import { z } from 'zod'
import { inspection } from '@onecore/types'

type InspectionRoom = inspection.InspectionRoom

// Undefined from the error function falls back to zod's own text
const required = (message: string) => ({
  error: (iss: { input?: unknown }) =>
    iss.input === undefined ? message : undefined,
})

export const CreateInspectionRemarkSchema = z.object({
  remarkId: z.string(required('Remark ID is required')),
  location: z.string().nullable(),
  buildingComponent: z.string().nullable(),
  notes: z.string().nullable(),
  remarkGrade: z.number(required('Remark grade is required')),
  remarkStatus: z.string().nullable(),
  cost: z.number(required('Cost is required')),
  invoice: z.boolean(required('Invoice flag is required')),
  quantity: z.number(required('Quantity is required')),
  isMissing: z.boolean(required('isMissing flag is required')),
  fixedDate: z.coerce.date().nullable(),
  workOrderCreated: z.boolean(required('workOrderCreated flag is required')),
  workOrderStatus: z.number().nullable(),
})

export const CreateInspectionRoomSchema = z.object({
  room: z
    .string(required('Room name is required'))
    .min(1, 'Room name cannot be empty'),
  remarks: z.array(CreateInspectionRemarkSchema),
})

export const CreateInspectionSchema = z.object({
  status: z.string(required('Status is required')),
  date: z.coerce.date(required('Date is required')),
  startedAt: z.coerce.date().nullable(),
  endedAt: z.coerce.date().nullable(),
  inspector: z.string(required('Inspector is required')),
  type: z.string(required('Inspection type is required')),
  residenceId: z.string(required('Residence ID is required')),
  address: z.string(required('Address is required')),
  apartmentCode: z.string().nullable(),
  isFurnished: z.boolean(required('isFurnished flag is required')),
  leaseId: z.string(required('Lease ID is required')),
  isTenantPresent: z.boolean(required('isTenantPresent flag is required')),
  isNewTenantPresent: z.boolean(
    required('isNewTenantPresent flag is required')
  ),
  masterKeyAccess: z.string().nullable(),
  hasRemarks: z.boolean(required('hasRemarks flag is required')),
  notes: z.string().nullable(),
  totalCost: z.number().nullable(),
  rooms: z
    .array(CreateInspectionRoomSchema, {
      error: (iss) =>
        iss.input === undefined
          ? 'Rooms array is required'
          : iss.code === 'invalid_type'
            ? 'Rooms must be an array'
            : undefined,
    })
    .min(1, 'At least one room is required for an inspection'),
})

export type CreateInspectionParams = z.infer<typeof CreateInspectionSchema>

export const INSPECTION_STATUSES = [
  'Registrerad',
  'Påbörjad',
  'Genomförd',
] as const

export type InspectionStatus = (typeof INSPECTION_STATUSES)[number]

export const INSPECTION_STATUS = {
  REGISTERED: 'Registrerad',
  STARTED: 'Påbörjad',
  COMPLETED: 'Genomförd',
} as const satisfies Record<string, InspectionStatus>

export const VALID_STATUS_TRANSITIONS: Record<string, string> = {
  Registrerad: 'Påbörjad',
  Påbörjad: 'Genomförd',
}

export const UpdateInternalInspectionSchema = z
  .object({
    status: z
      .enum(INSPECTION_STATUSES, {
        error: (iss) =>
          typeof iss.input !== 'string' ? 'Invalid status value' : undefined,
      })
      .optional(),
    inspector: z.string().min(1).optional(),
  })
  .refine((data) => data.status !== undefined || data.inspector !== undefined, {
    message: 'At least one field (status or inspector) must be provided',
  })

export type UpdateInternalInspectionParams = z.infer<
  typeof UpdateInternalInspectionSchema
>

export const UpdateInspectionStatusSchema = UpdateInternalInspectionSchema

export type UpdateInspectionStatusParams = UpdateInternalInspectionParams

export function validateStatusTransition(
  currentStatus: string,
  newStatus: string
): { ok: true } | { ok: false; err: string } {
  const allowedNext = VALID_STATUS_TRANSITIONS[currentStatus]
  if (!allowedNext || allowedNext !== newStatus) {
    return {
      ok: false,
      err: `Invalid status transition from '${currentStatus}' to '${newStatus}'`,
    }
  }
  return { ok: true }
}

export type SaveInspectionDraftParams = {
  inspectorName: string
  rooms: InspectionRoom[]
  isFurnished: boolean
  // Captured in the "Kontrollfrågor" step. Optional so older clients (or
  // test fixtures) can omit them — the adapter only writes the columns when
  // a value is provided, preserving the previously persisted value otherwise.
  isTenantPresent?: boolean
  isNewTenantPresent?: boolean
  checklist?: inspection.Checklist
  // Editable from the conduct-dialog "Info om besiktning" card. date carries
  // the Klockslag (HH:MM) along with the day since the column is DATETIME.
  date?: Date
  type?: string
}

export type AddRoomToInspectionParams = {
  inspectionId: number
  xpandRoomId: string
}
