import { createHash } from 'node:crypto'

import type { LeaseTerminationNotification } from './send-notification'

export type IdempotencyClaimOutcome =
  'claimed' | 'duplicate' | 'conflict' | 'in-flight' | 'outcome-unknown'

/** Who got the confirmation, kept so a replayed request gets the same answer. */
export type DeliverySummary = {
  sentCount: number
  skippedContactCodes: string[]
}

export type IdempotencyStore = {
  /** Synchronous reservation — must run before any await on the send path. */
  claim: (key: string, payloadHash: string) => IdempotencyClaimOutcome
  markSucceeded: (
    key: string,
    payloadHash: string,
    summary?: DeliverySummary
  ) => void
  /** The summary stored with a succeeded key, if any. */
  getSummary: (key: string, payloadHash: string) => DeliverySummary | undefined
  /** Drops an in-flight reservation so the caller can retry after send failure. */
  release: (key: string, payloadHash: string) => void
  /**
   * Keeps an in-flight key whose send may or may not have gone out. Later
   * claims of it answer 'outcome-unknown', so a retry cannot send twice.
   */
  markOutcomeUnknown: (key: string, payloadHash: string) => void
  clear: () => void
}

/** Stable hash of a flat payload: key order does not change it. */
export const hashPayload = (payload: Record<string, unknown>): string => {
  const canonical = JSON.stringify(
    Object.keys(payload)
      .sort()
      .reduce<Record<string, unknown>>((acc, key) => {
        acc[key] = payload[key]
        return acc
      }, {})
  )
  return createHash('sha256').update(canonical).digest('hex')
}

/** Stable hash of the integration payload (excludes server-added attribution). */
export const hashNotificationPayload = (
  notification: LeaseTerminationNotification
): string => {
  const { triggeredByUser: _triggeredByUser, ...dedupeFields } = notification
  return hashPayload(dedupeFields)
}

type IdempotencyRecord = {
  payloadHash: string
  state: 'in-flight' | 'succeeded' | 'outcome-unknown'
  expiresAt: number
  summary?: DeliverySummary
}

/** In-process store with TTL. Swap for shared storage when Core runs multi-instance. */
export const createInMemoryIdempotencyStore = (
  ttlMs: number
): IdempotencyStore => {
  const records = new Map<string, IdempotencyRecord>()

  const purgeExpired = (now: number) => {
    for (const [key, record] of records) {
      if (record.expiresAt <= now) records.delete(key)
    }
  }

  return {
    claim(key, payloadHash) {
      const now = Date.now()
      purgeExpired(now)

      const existing = records.get(key)
      if (!existing) {
        records.set(key, {
          payloadHash,
          state: 'in-flight',
          expiresAt: now + ttlMs,
        })
        return 'claimed'
      }

      if (existing.payloadHash !== payloadHash) {
        return 'conflict'
      }

      if (existing.state === 'succeeded') {
        return 'duplicate'
      }

      return existing.state
    },
    markSucceeded(key, payloadHash, summary) {
      const existing = records.get(key)
      if (
        !existing ||
        existing.payloadHash !== payloadHash ||
        existing.state !== 'in-flight'
      ) {
        return
      }

      records.set(key, {
        payloadHash,
        state: 'succeeded',
        expiresAt: Date.now() + ttlMs,
        summary,
      })
    },
    getSummary(key, payloadHash) {
      const existing = records.get(key)
      return existing?.payloadHash === payloadHash &&
        existing.state === 'succeeded'
        ? existing.summary
        : undefined
    },
    release(key, payloadHash) {
      const existing = records.get(key)
      if (
        !existing ||
        existing.payloadHash !== payloadHash ||
        existing.state !== 'in-flight'
      ) {
        return
      }

      records.delete(key)
    },
    markOutcomeUnknown(key, payloadHash) {
      const existing = records.get(key)
      if (
        !existing ||
        existing.payloadHash !== payloadHash ||
        existing.state !== 'in-flight'
      ) {
        return
      }

      records.set(key, {
        payloadHash,
        state: 'outcome-unknown',
        expiresAt: Date.now() + ttlMs,
      })
    },
    clear() {
      records.clear()
    },
  }
}

export const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000

export const tenantNotificationIdempotencyStore =
  createInMemoryIdempotencyStore(DEFAULT_TTL_MS)
