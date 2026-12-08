import fs from 'fs/promises'
import path from 'path'
import { errorMessage, logger } from '@onecore/utilities'
import { PaymentSyncEvent } from '@onecore/types'
import {
  getLatestPaymentCursor,
  getPaymentsSince,
  recordInvoicePayment,
} from '../../adapters/economy-adapter'
import { sendEmail } from '../../adapters/communication-adapter'
import config from '../../common/config'

type CursorStore = {
  read: () => Promise<string | null>
  save: (cursor: string) => Promise<void>
}

const getStateFile = () =>
  path.join(process.env.DATA_DIR ?? '/data', 'last-xledger-payment-sync.txt')

export const fileCursorStore: CursorStore = {
  async read() {
    const stateFile = getStateFile()
    let content: string
    try {
      content = await fs.readFile(stateFile, 'utf-8')
    } catch (err: unknown) {
      if ((err as { code?: string }).code === 'ENOENT') {
        return null
      }
      throw new Error(
        `Could not read payment sync cursor from ${stateFile}: ${errorMessage(err)}`
      )
    }

    const cursor = content.trim()
    if (cursor.length === 0) {
      throw new Error(`Payment sync cursor file ${stateFile} is empty`)
    }
    return cursor
  },
  // Saved after every payment, so write to a temp file and rename it over the
  // state file: a crash mid-write must never leave an empty cursor, which
  // would read as a first run and skip ahead to Xledger's latest payment.
  async save(cursor) {
    const stateFile = getStateFile()
    const tmpFile = `${stateFile}.tmp`
    await fs.mkdir(path.dirname(stateFile), { recursive: true })
    await fs.writeFile(tmpFile, cursor, 'utf-8')
    await fs.rename(tmpFile, stateFile)
  },
}

async function notifySyncFailure(err: unknown) {
  if (!config.emailAddresses.economy) {
    logger.warn(
      'config.emailAddresses.economy is not set — skipping sync failure notification'
    )
    return
  }

  const result = await sendEmail({
    to: config.emailAddresses.economy,
    subject: 'Fel i körning: sync-xledger-payments-to-tenfast',
    body: [
      'Synkronisering av betalningar från Xledger till Tenfast misslyckades.',
      '',
      `Fel: ${err instanceof Error ? err.message : String(err)}`,
      '',
      'Markören står kvar efter den senast registrerade betalningen. Nästa körning fortsätter därifrån.',
    ].join('\n'),
  })

  if (!result.ok) {
    logger.error(
      { err: result.err, statusCode: result.statusCode },
      'failed to send sync failure notification'
    )
  }
}

async function notifyRejectedPayment(
  event: PaymentSyncEvent,
  reason: string
): Promise<boolean> {
  if (!config.emailAddresses.economy) {
    logger.error(
      { invoiceId: event.invoiceId },
      'config.emailAddresses.economy is not set — cannot report a payment rejected by Tenfast'
    )
    return false
  }

  const result = await sendEmail({
    to: config.emailAddresses.economy,
    subject: 'Betalning avvisad av Tenfast: sync-xledger-payments-to-tenfast',
    body: [
      'Tenfast tar inte emot betalningen nedan från Xledger. Den är inte registrerad i Tenfast och synken går vidare förbi den, så den behöver hanteras manuellt.',
      '',
      `Faktura ${event.invoiceId}: ${Math.abs(event.amount)} kr, betalningsdatum ${event.paymentDate.toISOString().slice(0, 10)}. Orsak: ${reason}`,
    ].join('\n'),
  })

  if (!result.ok) {
    logger.error(
      {
        err: result.err,
        statusCode: result.statusCode,
        invoiceId: event.invoiceId,
      },
      'failed to send rejected payment notification'
    )
    return false
  }
  return true
}

async function notifyStartedFromLatest(cursor: string): Promise<boolean> {
  if (!config.emailAddresses.economy) {
    logger.error(
      { cursor },
      'config.emailAddresses.economy is not set — cannot report that the sync started from the latest payment'
    )
    return false
  }

  const result = await sendEmail({
    to: config.emailAddresses.economy,
    subject: 'Betalningssynken startade om: sync-xledger-payments-to-tenfast',
    body: [
      `Synkronisering av betalningar från Xledger till Tenfast saknade sparad markör och startade från Xledgers senaste betalning (markör ${cursor}).`,
      '',
      'Betalningar före den har inte registrerats i Tenfast. Om det inte var den första körningen behöver betalningarna sedan förra lyckade körningen hanteras manuellt.',
    ].join('\n'),
  })

  if (!result.ok) {
    logger.error(
      { err: result.err, statusCode: result.statusCode, cursor },
      'failed to send start-from-latest notification'
    )
    return false
  }
  return true
}

// First run: start from Xledger's latest payment. Earlier payments are not
// synced.
async function startFromLatestCursor(store: CursorStore) {
  logger.warn('no saved cursor, fetching latest cursor from Xledger')
  const latest = await getLatestPaymentCursor()
  if (!latest.ok) {
    throw new Error('Failed to fetch latest cursor from Xledger')
  }
  if (!latest.data) {
    throw new Error('No cursor found in Xledger — ledger may be empty')
  }
  if (!(await notifyStartedFromLatest(latest.data))) {
    throw new Error(
      `Could not report by email that the sync would start from Xledger's latest payment (cursor ${latest.data}); no cursor saved`
    )
  }
  await store.save(latest.data)
  logger.warn(
    { lastCursor: latest.data },
    'latest cursor saved, starting from here on next run'
  )
}

async function fetchPaymentsAfter(cursor: string) {
  logger.info({ lastCursor: cursor }, 'syncing Xledger payments after cursor')
  const result = await getPaymentsSince(cursor)
  if (!result.ok) {
    throw new Error(`Failed to fetch payments from Xledger: ${result.err}`)
  }
  const { events, lastCursor } = result.data
  if (events.length > 0 && !lastCursor) {
    throw new Error(
      'Xledger returned payments but no cursor — cannot advance state safely'
    )
  }
  logger.info({ count: events.length }, 'payments fetched from Xledger')
  return { events, lastCursor }
}

type RecordOutcome =
  { status: 'recorded' } | { status: 'not-in-tenfast' } | { status: 'rejected' }

async function recordPayment(event: PaymentSyncEvent): Promise<RecordOutcome> {
  const result = await recordInvoicePayment(event.invoiceId, {
    amount: event.amount,
    dateTime: event.paymentDate,
    method: event.transactionSourceCode,
  })

  if (result.ok) {
    logger.info(
      { invoiceId: event.invoiceId, amount: event.amount },
      'payment recorded in Tenfast'
    )
    return { status: 'recorded' }
  }

  // Expected — ströfakturor and procurement invoices won't exist in Tenfast
  if (result.err === 'not-found') {
    logger.info(
      { invoiceId: event.invoiceId },
      'invoice not found in Tenfast, skipping'
    )
    return { status: 'not-in-tenfast' }
  }

  if (result.err === 'payment-rejected') {
    const reason = result.detail || 'no reason given'
    logger.error(
      {
        invoiceId: event.invoiceId,
        amount: event.amount,
        paymentDate: event.paymentDate,
        reason,
      },
      'payment rejected by Tenfast, skipping'
    )
    if (!(await notifyRejectedPayment(event, reason))) {
      throw new Error(
        `Payment for invoice ${event.invoiceId} was rejected by Tenfast (${reason}) but could not be reported by email`
      )
    }
    return { status: 'rejected' }
  }

  throw new Error(
    `Failed to record payment for invoice ${event.invoiceId} in Tenfast: ${result.err}`
  )
}

async function syncPayments(store: CursorStore = fileCursorStore) {
  const cursor = await store.read()
  if (!cursor) {
    return startFromLatestCursor(store)
  }

  const { events, lastCursor } = await fetchPaymentsAfter(cursor)

  const notInTenfast = new Set<string>()
  const rejected: string[] = []

  // Payments are recorded in Xledger order and the cursor is saved after each
  // one, so a run that fails part-way resumes after the last recorded payment
  // instead of posting the earlier ones to Tenfast again.
  for (const event of events) {
    if (!notInTenfast.has(event.invoiceId)) {
      const outcome = await recordPayment(event)
      if (outcome.status === 'not-in-tenfast') {
        notInTenfast.add(event.invoiceId)
      } else if (outcome.status === 'rejected') {
        rejected.push(event.invoiceId)
      }
    }
    await store.save(event.cursor)
  }

  // Also covers rows after the last payment that Xledger returned but that
  // had no invoice reference to sync.
  if (lastCursor) {
    await store.save(lastCursor)
  }

  logger.info(
    {
      payments: events.length,
      notInTenfast: [...notInTenfast],
      rejected,
      cursor: lastCursor ?? cursor,
    },
    'payment sync done'
  )
}

export { syncPayments, notifySyncFailure }
