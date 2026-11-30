import { logger } from '@onecore/utilities'

import type { CachedLease } from './lease-cache'
import * as tenfastAdapter from '../services/lease-service/adapters/tenfast/tenfast-adapter'
import { mapTenfastLeaseToCachedLease } from '../services/lease-service/adapters/tenfast/tenfast-lease-search-adapter'

const STALE_AFTER_MS = 60 * 60_000
// A reader waits this long for a running fetch before getting undefined (503)
const READ_WAIT_MS = 5_000
// After a failed fetch, readers don't start a new one until this has passed
const RETRY_COOLDOWN_MS = 30_000

type FetchArchivedLeases = () => Promise<CachedLease[]>

/**
 * Archived leases are not part of the lease cache, but a lease archived
 * before its end date is still in force until that date. They are kept here
 * so the rent row list can include them.
 *
 * Prefilled at startup and re-fetched in full when older than an hour, on a
 * user-requested refresh and on the nightly full sync. Leases the delta sync
 * sees getting archived are added right away with upsert. A failed fetch
 * keeps the data from the last successful one, and readers don't trigger
 * another fetch for RETRY_COOLDOWN_MS.
 */
export const createArchivedLeaseCache = (
  fetchArchivedLeases: FetchArchivedLeases,
  now: () => number = Date.now
) => {
  let leases: CachedLease[] | undefined
  let fetchedAt = 0
  let failedAt: number | null = null
  let ongoing: Promise<void> | null = null
  // Upserts made while a fetch runs; the fetch may have started before them
  let upsertedDuringFetch: CachedLease[] = []

  const merge = (base: CachedLease[], updates: CachedLease[]) => {
    const byId = new Map(base.map((l) => [l.leaseId, l]))
    for (const lease of updates) byId.set(lease.leaseId, lease)
    return Array.from(byId.values())
  }

  const inRetryCooldown = () =>
    failedAt !== null && now() - failedAt < RETRY_COOLDOWN_MS

  /** Starts a full fetch. Concurrent callers share one fetch. */
  const refresh = (): Promise<void> => {
    if (ongoing) return ongoing
    ongoing = (async () => {
      try {
        leases = merge(await fetchArchivedLeases(), upsertedDuringFetch)
        fetchedAt = now()
        failedAt = null
      } catch (err: unknown) {
        failedAt = now()
        logger.warn({ err }, 'archived-lease-cache: refresh failed')
      } finally {
        upsertedDuringFetch = []
        ongoing = null
      }
    })()
    return ongoing
  }

  const waitAtMost = async (
    fetch: Promise<void>,
    ms: number
  ): Promise<void> => {
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      fetch,
      new Promise<void>((resolve) => {
        timeoutHandle = setTimeout(resolve, ms)
      }),
    ])
    clearTimeout(timeoutHandle)
  }

  /**
   * Undefined until the first fetch has succeeded, or when the first fetch
   * takes longer than READ_WAIT_MS.
   */
  const read = async (): Promise<CachedLease[] | undefined> => {
    if (leases === undefined) {
      if (ongoing) {
        await waitAtMost(ongoing, READ_WAIT_MS)
      } else if (!inRetryCooldown()) {
        await waitAtMost(refresh(), READ_WAIT_MS)
      }
    } else if (
      now() - fetchedAt >= STALE_AFTER_MS &&
      !ongoing &&
      !inRetryCooldown()
    ) {
      // Serve what we have, refresh for the next reader
      void refresh()
    }
    return leases
  }

  /**
   * Adds or replaces leases that just got archived. Before the first
   * successful fetch there is nothing to add to: the next fetch includes them.
   */
  const upsert = (archived: CachedLease[]): void => {
    if (archived.length === 0) return
    if (ongoing) upsertedDuringFetch.push(...archived)
    if (leases !== undefined) leases = merge(leases, archived)
  }

  return { read, refresh, upsert }
}

export const archivedLeaseCache = createArchivedLeaseCache(async () => {
  const result = await tenfastAdapter.getArchivedLeases()
  if (!result.ok) throw new Error(`getArchivedLeases failed: ${result.err}`)
  return result.data.map(mapTenfastLeaseToCachedLease)
})
