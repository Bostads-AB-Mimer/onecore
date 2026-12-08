import { logger } from '@onecore/utilities'
import { z } from 'zod'

import {
  SendInvoiceEmailFailure,
  sendRentNoticeEmail,
  toSendInvoiceEmailError,
} from '../../../services/economy-service/send-invoice-email'
import { errorLogFields } from '../../../utils/error-log'
import {
  createInMemoryIdempotencyStore,
  DEFAULT_TTL_MS,
  hashPayload,
  IdempotencyStore,
} from '../tenant-notifications/idempotency'
import { SendInvoiceEmailErrorCodes_APIv1 as ErrorCodes } from './schema'

type ErrorCodeOf<S extends keyof typeof ErrorCodes> = z.infer<
  (typeof ErrorCodes)[S]
>

// The route's 400s (missing key, invalid body) are decided before this runs.
export type SendInvoiceEmailApiError =
  | { status: 404; error: ErrorCodeOf<404> }
  | { status: 409; error: ErrorCodeOf<409> }
  | { status: 422; error: ErrorCodeOf<422> }
  | { status: 502; error: ErrorCodeOf<502> }

export type SendInvoiceEmailApiResult =
  { ok: true } | ({ ok: false } & SendInvoiceEmailApiError)

// Held in this process's memory: a restart, a deploy or another core instance
// does not know the key, so a retry there sends again. The route's OpenAPI
// description and DOCS_Send_Invoice_Email.md tell the integration.
export const invoiceEmailIdempotencyStore =
  createInMemoryIdempotencyStore(DEFAULT_TTL_MS)

// Maps a send failure to what the integration sees. Upstream failures are 502.
// lookup-failed means nothing was sent; send-failed is an unknown outcome (the
// communication service may have sent before it failed or timed out).
export const toApiError = (
  failure: SendInvoiceEmailFailure
): SendInvoiceEmailApiError => {
  const { reason } = toSendInvoiceEmailError(failure)
  switch (reason) {
    case 'invoice-not-found':
    case 'pdf-not-found':
      return { status: 404, error: reason }
    case 'no-recipient':
    case 'no-email':
    case 'missing-due-date':
      return { status: 422, error: reason }
    case 'send-failed':
      return { status: 502, error: 'send-failed' }
    case 'unknown':
      // A lookup in the rent system or contacts failed; nothing was sent.
      return { status: 502, error: 'lookup-failed' }
    default: {
      const _exhaustive: never = reason
      throw new Error(`Unhandled send invoice email reason: ${_exhaustive}`)
    }
  }
}

/*
 * Emails a rent notice once per Idempotency-Key. Only rent notices: the
 * ledger fallback for miscellaneous invoices is not reachable from here.
 *
 * A replay of a key that already succeeded answers success without sending
 * again; the same key with another invoice or contact is a conflict. A
 * failure before the send releases the key so the integration can retry with
 * it. After send-failed the email may have gone out, so the key is kept and a
 * retry with it is refused (outcome-unknown): sending again takes a new key,
 * which makes a possible second email the caller's deliberate choice.
 */
export const sendInvoiceEmailOnce = async (
  invoiceId: string,
  contactCode: string | undefined,
  idempotencyKey: string,
  store: IdempotencyStore = invoiceEmailIdempotencyStore
): Promise<SendInvoiceEmailApiResult> => {
  const payloadHash = hashPayload({
    invoiceId,
    // Upper case: contact codes are matched ignoring case, so a retry that
    // differs only in case is the same request. null, not undefined:
    // JSON.stringify drops undefined keys.
    contactCode: contactCode?.toUpperCase() ?? null,
  })

  const claim = store.claim(idempotencyKey, payloadHash)
  if (claim === 'duplicate') return { ok: true }
  if (claim === 'conflict') {
    return { ok: false, status: 409, error: 'idempotency-conflict' }
  }
  if (claim === 'in-flight') {
    return { ok: false, status: 409, error: 'request-in-progress' }
  }
  if (claim === 'outcome-unknown') {
    return { ok: false, status: 409, error: 'outcome-unknown' }
  }

  let outcome: 'sent' | 'not-sent' | 'unknown' = 'not-sent'
  try {
    const result = await sendRentNoticeEmail(invoiceId, contactCode)
    if (result.ok) {
      outcome = 'sent'
      return { ok: true }
    }

    if (result.err === 'send-failed') outcome = 'unknown'

    const apiError = toApiError(result.err)
    const logFields = { invoiceId, contactCode, failure: result.err }
    if (apiError.status === 404) {
      // The integration just issued this invoice, so it is expected to exist.
      logger.error(logFields, 'sendInvoiceEmailOnce: invoice or PDF not found')
    } else {
      // Adapters log their own failures; this adds which step failed.
      logger.warn(logFields, 'sendInvoiceEmailOnce: invoice email not sent')
    }
    return { ok: false, ...apiError }
  } catch (err: unknown) {
    // Only a lookup throws (the communication adapter returns its failures),
    // so nothing was sent.
    logger.error(
      { invoiceId, contactCode, ...errorLogFields(err) },
      'sendInvoiceEmailOnce: lookup threw'
    )
    return { ok: false, status: 502, error: 'lookup-failed' }
  } finally {
    // Settled on every path, so the key is never left in-flight.
    if (outcome === 'sent') store.markSucceeded(idempotencyKey, payloadHash)
    else if (outcome === 'unknown') {
      store.markOutcomeUnknown(idempotencyKey, payloadHash)
    } else store.release(idempotencyKey, payloadHash)
  }
}
