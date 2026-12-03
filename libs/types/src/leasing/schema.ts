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
