import { leasing } from '@onecore/types'
import z from 'zod'

// The error body of the home insurance routes for one lease. error is
// leasing's code, passed on as it is.
export const HomeInsuranceErrorResponseSchema = z.object({
  error: z.enum([
    ...leasing.HomeInsuranceErrorCodeSchema.options,
    'invalid-request',
    'unknown',
  ]),
  reason: z.string(),
})

// The body core answers 400 with when parseRequestBody rejects the request
// body, before leasing is called. It has no error code.
export const InvalidRequestBodyResponseSchema = z.object({
  status: z.literal('error'),
  data: z.array(
    z.object({
      message: z.string(),
      path: z.array(z.union([z.string(), z.number()])),
    })
  ),
})
