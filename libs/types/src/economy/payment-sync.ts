import z from 'zod'

export const RecordPaymentRejectedResponseSchema = z.object({
  error: z.literal('payment-rejected'),
  reason: z.string(),
})

export type RecordPaymentRejectedResponse = z.infer<
  typeof RecordPaymentRejectedResponseSchema
>
