import { z } from 'zod'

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

// The status a home insurance gets in the Länsförsäkringar file: G in force,
// K on a lease to come, * the row has an end date.
export const HomeInsuranceLfStatusSchema = z.enum(['G', 'K', '*'])
