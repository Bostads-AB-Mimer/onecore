import { logger } from '@onecore/utilities'

import type { CachedLease } from './lease-cache'
import * as tenfastAdapter from '../services/lease-service/adapters/tenfast/tenfast-adapter'
import { mapTenfastLeaseToCachedLease } from '../services/lease-service/adapters/tenfast/tenfast-lease-search-adapter'

const STALE_AFTER_MS = 60_000

type FetchArchivedLeases = () => Promise<CachedLease[]>

/**
 * Archived leases are not part of the lease cache, but a lease archived
 * before its end date is still in force until that date. They are kept here
 * so the rent row list can include them. Fetched on first use and re-fetched
 * in the background once older than a minute; a failed fetch keeps the data
 * from the last successful one.
 */
export const createArchivedLeaseCache = (
  fetchArchivedLeases: FetchArchivedLeases,
  now: () => number = Date.now
) => {
  let leases: CachedLease[] | undefined
  let fetchedAt = 0
  let ongoing: Promise<void> | null = null

  /** Concurrent callers share one fetch. */
  const refresh = (): Promise<void> => {
    if (ongoing) return ongoing
    ongoing = (async () => {
      try {
        leases = await fetchArchivedLeases()
        fetchedAt = now()
      } catch (err: unknown) {
        logger.warn({ err }, 'archived-lease-cache: refresh failed')
      } finally {
        ongoing = null
      }
    })()
    return ongoing
  }

  /** Undefined until the first fetch has succeeded. */
  const read = async (): Promise<CachedLease[] | undefined> => {
    if (leases === undefined) {
      await refresh()
    } else if (now() - fetchedAt >= STALE_AFTER_MS) {
      // Serve what we have, refresh for the next reader
      void refresh()
    }
    return leases
  }

  return { read, refresh }
}

export const archivedLeaseCache = createArchivedLeaseCache(async () => {
  const result = await tenfastAdapter.getArchivedLeases()
  if (!result.ok) throw new Error(`getArchivedLeases failed: ${result.err}`)
  return result.data.map(mapTenfastLeaseToCachedLease)
})
