import { logger } from '@onecore/utilities'
import { z } from 'zod'

import {
  SendInvoiceEmailFailure,
  sendInvoiceEmail,
  toSendInvoiceEmailError,
} from '../../../services/economy-service/send-invoice-email'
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
      // A lookup in the rent system, the ledger or contacts failed; nothing
      // was sent.
      return { status: 502, error: 'lookup-failed' }
    default: {
      const _exhaustive: never = reason
      throw new Error(`Unhandled send invoice email reason: ${_exhaustive}`)
    }
  }
}

/*
 * Emails an invoice once per Idempotency-Key. A replay of a key that already
 * succeeded answers success without sending again; the same key with another
 * invoice or contact is a conflict. A failed send releases the key so the
 * integration can retry with it; after send-failed that retry may email the
 * tenant twice, which is the caller's call (as for lease termination).
 */
export const sendInvoiceEmailOnce = async (
  invoiceId: string,
  contactCode: string | undefined,
  idempotencyKey: string,
  store: IdempotencyStore = invoiceEmailIdempotencyStore
): Promise<SendInvoiceEmailApiResult> => {
  // null, not undefined: JSON.stringify drops undefined keys.
  const payloadHash = hashPayload({
    invoiceId,
    contactCode: contactCode ?? null,
  })

  const claim = store.claim(idempotencyKey, payloadHash)
  if (claim === 'duplicate') return { ok: true }
  if (claim === 'conflict') {
    return { ok: false, status: 409, error: 'idempotency-conflict' }
  }
  if (claim === 'in-flight') {
    return { ok: false, status: 409, error: 'request-in-progress' }
  }

  let sent = false
  try {
    const result = await sendInvoiceEmail(invoiceId, {
      recipientContactCode: contactCode,
    })
    if (result.ok) {
      sent = true
      return { ok: true }
    }

    // Adapters log their own failures; this adds which step failed.
    logger.warn(
      { invoiceId, contactCode, failure: result.err },
      'sendInvoiceEmailOnce: invoice email not sent'
    )
    return { ok: false, ...toApiError(result.err) }
  } finally {
    // Released on any outcome but success, including a throw, so the key is
    // never left in-flight.
    if (sent) store.markSucceeded(idempotencyKey, payloadHash)
    else store.release(idempotencyKey, payloadHash)
  }
}
