import { z } from 'zod'
import { LeaseStatus } from '../enums'

// A home insurance rent row on a lease. rowId changes every time the row is
// written, so a client sends it back to say which row it saw.
export const HomeInsuranceRowSchema = z.object({
  rowId: z.string(),
  monthlyAmount: z.number(),
  // yyyy-mm-dd, both days included. Left out when the row has no such date.
  from: z.string().optional(),
  to: z.string().optional(),
})

// cancel: end the insurance, removing the row when it would end on or before
// its first day. set-end: move the last day, never before the first day.
export const HomeInsuranceEndActionSchema = z.enum(['cancel', 'set-end'])

export const UpdateHomeInsuranceRowRequestSchema = z.object({
  // The last day the insurance is in force, as yyyy-mm-dd.
  endDate: z.string().date(),
  action: HomeInsuranceEndActionSchema,
})

export const UpdateHomeInsuranceRowResponseSchema = z.discriminatedUnion(
  'action',
  [
    z.object({ action: z.literal('ended'), row: HomeInsuranceRowSchema }),
    z.object({ action: z.literal('deleted'), row: z.null() }),
  ]
)

// Error codes the home insurance routes answer with in `error`.
export const HomeInsuranceErrorCodeSchema = z.enum([
  'lease-not-found',
  'home-insurance-row-not-found',
  // The row the client saw is gone or was changed by someone else.
  'home-insurance-row-changed',
  'home-insurance-already-exists',
  'end-date-before-start',
  'end-date-unchanged',
  'upstream-failed',
])

// The status a home insurance gets in the Länsförsäkringar file: G in force,
// K on a lease to come, * the row has an end date.
export const HomeInsuranceLfStatusSchema = z.enum(['G', 'K', '*'])

// Settings for one of the company's fixed lists (Listor in property-tree),
// such as who the list is sent to.
export const ListSettingsSchema = z.object({
  listId: z.string(),
  recipient: z.string(),
  updatedBy: z.string().nullable(),
  // ISO date-time.
  updatedAt: z.string(),
})

// What a list log entry records: a new recipient, or the list being sent.
export const ListLogEventSchema = z.enum(['recipient-changed', 'sent'])

// One entry in a list's log: a change of who the list is sent to, or one
// time it was sent.
export const ListSettingsLogEntrySchema = z.object({
  event: ListLogEventSchema,
  // The address before a change; null when the list had none before, and
  // always null for a sent list.
  previousRecipient: z.string().nullable(),
  // The new address, or the address the list was sent to.
  recipient: z.string(),
  // How many rows the sent file had; null for a recipient change.
  rowCount: z.number().int().nullable(),
  // Who made the change or sent the list.
  changedBy: z.string().nullable(),
  // ISO date-time.
  changedAt: z.string(),
})

export const LogListSentRequestSchema = z.object({
  recipient: z.string().min(1),
  rowCount: z.number().int().min(0),
  sentBy: z.string().nullable(),
})

export const UpdateListSettingsRequestSchema = z.object({
  recipient: z.string().min(1),
  updatedBy: z.string().nullable(),
})

// Error codes the list settings routes answer with in `reason`.
export const ListSettingsErrorCodeSchema = z.enum([
  // The list is known but no settings are saved for it yet.
  'list-settings-not-found',
  'unknown-list',
  // The database could not be read or written.
  'get-list-settings-failed',
  'save-list-settings-failed',
  'get-list-settings-log-failed',
  'log-list-sent-failed',
])

// A parking space that is vacant (free for a new lease) by a given day.
export const VacantParkingSpaceListItemSchema = z.object({
  rentalObjectCode: z.string(),
  address: z.string(),
  // Tenant-facing type, e.g. Besöksparkering.
  type: z.string(),
  // First day free for a new lease, yyyy-mm-dd.
  vacantFrom: z.string(),
})
