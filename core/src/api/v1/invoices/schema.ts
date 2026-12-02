import { z } from 'zod'
import { economy } from '@onecore/types'

// An integration only ever sends rent notices, so the internal route's
// invoiceType shortcut is left out.
export const SendInvoiceEmailRequestBodySchema_APIv1 =
  economy.SendInvoiceEmailRequestSchema.pick({ contactCode: true })

export const SendInvoiceEmailResponseBodySchema_APIv1 = z
  .object({
    _links: z.any(),
  })
  .extend({
    content: z.object({
      sent: z.literal(true),
    }),
  })

// Error codes per status, so the integration can tell from the spec alone
// what to do next: 400/404/422 need a changed request or data, 409
// request-in-progress and 502 lookup-failed can be retried with the same key,
// and 409 outcome-unknown / 502 send-failed need a new key to send again.
export const SendInvoiceEmailErrorCodes_APIv1 = {
  400: z.enum(['missing-idempotency-key', 'invalid-request']),
  404: z.enum(['invoice-not-found', 'pdf-not-found']),
  409: z.enum([
    'idempotency-conflict',
    'request-in-progress',
    'outcome-unknown',
  ]),
  422: z.enum(['no-recipient', 'no-email', 'missing-due-date']),
  502: z.enum(['lookup-failed', 'send-failed']),
}

const errorResponseBody = <T extends z.ZodTypeAny>(error: T) =>
  z.object({
    error,
    detail: z.string().optional(),
  })

export const SendInvoiceEmailErrorResponseBodySchemas_APIv1 = {
  400: errorResponseBody(SendInvoiceEmailErrorCodes_APIv1[400]),
  404: errorResponseBody(SendInvoiceEmailErrorCodes_APIv1[404]),
  409: errorResponseBody(SendInvoiceEmailErrorCodes_APIv1[409]),
  422: errorResponseBody(SendInvoiceEmailErrorCodes_APIv1[422]),
  502: errorResponseBody(SendInvoiceEmailErrorCodes_APIv1[502]),
}
