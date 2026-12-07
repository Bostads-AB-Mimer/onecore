import z from 'zod'

// Body of the economy service's 409 response when the invoice can never take
// the payment because it is credited or voided in Tenfast. `reason` says which.
export const RecordPaymentRejectedResponseSchema = z.object({
  error: z.literal('payment-rejected'),
  reason: z.string(),
})

export type RecordPaymentRejectedResponse = z.infer<
  typeof RecordPaymentRejectedResponseSchema
>
