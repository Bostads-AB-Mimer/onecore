import { OkapiRouter } from 'koa-okapi-router'
import { z } from 'zod'
import {
  generateRouteMetadata,
  makeSuccessResponseBody,
} from '@onecore/utilities'

import { Config } from '@/common/config'
import {
  SendInvoiceEmailErrorResponseBodySchemas_APIv1 as ErrorBody,
  SendInvoiceEmailRequestBodySchema_APIv1,
  SendInvoiceEmailResponseBodySchema_APIv1,
} from './schema'
import { sendInvoiceEmailOnce } from './send-invoice-email'

const IDEMPOTENCY_HEADER = 'idempotency-key'

// An invoice number is digits only. Anything else is refused before it can
// reach an upstream URL: the router decodes %2F, so a free-form id could
// otherwise address another path on the economy service.
const INVOICE_ID_PATTERN = /^\d+$/

export const routes = (router: OkapiRouter, _config: Config) => {
  router.post(
    '/v1/invoices/:invoiceId/send',
    {
      summary: 'Email an invoice to the tenant',
      description:
        'Emails a rent notice to a tenant on its lease, with the rent notice ' +
        'PDF attached, on behalf of an integration (e.g. Tenfast). ' +
        '`invoiceId` is the invoice number (the OCR number). `contactCode` ' +
        'picks the tenant on a lease with several tenants; it must be a ' +
        'tenant on the lease. Without it the first tenant is emailed. ' +
        'The address comes from the contacts service; a protected identity ' +
        'that is not revealed is not emailed (422 no-recipient). Outside ' +
        'production the email goes to the test inbox. ' +
        'Only rent notices are sent; any other invoice number answers 404. ' +
        'Requires `Idempotency-Key`: a retry with the same key after a 200 ' +
        'answers 200 without sending again. 400, 404 and 422 are not worth ' +
        'retrying unchanged. 409 request-in-progress means an earlier ' +
        'request with the key is still running: retry later. After 502 ' +
        'lookup-failed nothing was sent and the same key may be retried. ' +
        '502 send-failed is an unknown outcome: the email may have gone out. ' +
        'The key is then kept, and a retry with it answers 409 ' +
        'outcome-unknown without sending; send again with a new key if a ' +
        'possible second email is acceptable. ' +
        'Keys are held in memory by one OneCore process for 24 hours, so ' +
        'these guarantees only hold while retries reach the same running ' +
        'process: after a restart or deploy, or on another instance, the ' +
        'key is unknown and a retry with it sends the email again, also ' +
        'after 502 send-failed. ' +
        'Requires `invoices:send-email` or `api-access`.',
      tags: ['Invoices'],
      params: {
        invoiceId: {
          description: 'The invoice number (the OCR number), digits only',
          schema: z.string(),
        },
      },
      body: {
        name: 'SendInvoiceEmailRequest',
        schema: SendInvoiceEmailRequestBodySchema_APIv1,
      },
      response: {
        200: SendInvoiceEmailResponseBodySchema_APIv1,
        400: ErrorBody[400],
        404: ErrorBody[404],
        409: ErrorBody[409],
        422: ErrorBody[422],
        502: ErrorBody[502],
      },
    },
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const invoiceId = ctx.params.invoiceId.trim()

      const idempotencyKey = ctx.get(IDEMPOTENCY_HEADER)?.trim()
      if (!idempotencyKey) {
        ctx.status = 400
        ctx.body = {
          error: 'missing-idempotency-key',
          detail: `${IDEMPOTENCY_HEADER} header is required`,
          ...metadata,
        }
        return
      }

      // The router does no runtime validation; an empty body means no
      // contactCode.
      const parsed = SendInvoiceEmailRequestBodySchema_APIv1.safeParse(
        ctx.request.body ?? {}
      )
      if (!parsed.success || !INVOICE_ID_PATTERN.test(invoiceId)) {
        ctx.status = 400
        ctx.body = {
          error: 'invalid-request',
          detail: parsed.success
            ? 'invoiceId: must be digits only'
            : parsed.error.issues
                .map((i) => `${i.path.join('.')}: ${i.message}`)
                .join('; '),
          ...metadata,
        }
        return
      }

      const result = await sendInvoiceEmailOnce(
        invoiceId,
        parsed.data.contactCode,
        idempotencyKey
      )

      if (!result.ok) {
        ctx.status = result.status
        ctx.body = { error: result.error, ...metadata }
        return
      }

      ctx.status = 200
      ctx.body = makeSuccessResponseBody({ sent: true as const }, metadata)
    }
  )
}
