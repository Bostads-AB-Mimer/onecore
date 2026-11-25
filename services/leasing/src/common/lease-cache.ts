import { leasing, LeaseRentRow } from '@onecore/types'
import { logger } from '@onecore/utilities'

import { archivedLeaseCache } from './archived-lease-cache'

type CacheStatus = 'uninitialized' | 'syncing' | 'ready' | 'error'

const DELTA_BUFFER_MS = 30_000
const FULL_RESYNC_INTERVAL_MS = 24 * 60 * 60 * 1000
const INITIAL_SYNC_RETRY_COOLDOWN_MS = 30_000
export const REFRESH_COOLDOWN_MS = 300_000

/**
 * A lease as kept in the cache: the search result plus its rent rows, so the
 * rent row list can be served from the cache too. Search responses strip
 * rentRows and tenantNationalIds again (see tenfast-lease-search-adapter).
 */
export type CachedLease = leasing.v1.LeaseSearchResult & {
  rentRows: LeaseRentRow[]
  /**
   * National ids (Tenfast idbeteckning) of the tenants that have one. Not
   * aligned by index with contacts. Stripped from search responses.
   */
  tenantNationalIds: string[]
}

export type FetchProgress = { done: number; total: number }
type FetchFn = (
  onProgress?: (done: number, total: number) => void
) => Promise<CachedLease[]>
export type DeltaSyncResult = {
  changed: CachedLease[]
  removedLeaseIds: string[]
  /** Leases that got archived since the last sync, for the archived cache */
  archived: CachedLease[]
}
type DeltaFetchFn = (since: Date) => Promise<DeltaSyncResult>

const state: {
  leases: CachedLease[]
  lastSyncedAt: Date | null
  status: CacheStatus
  fullFetchFn: FetchFn | null
  deltaFetchFn: DeltaFetchFn | null
  ongoingSync: Promise<void> | null
  lastInitialSyncAttemptAt: Date | null
  lastRefreshStartedAt: Date | null
  refreshing: boolean
  progress: FetchProgress | null
} = {
  leases: [],
  lastSyncedAt: null,
  status: 'uninitialized',
  fullFetchFn: null,
  deltaFetchFn: null,
  ongoingSync: null,
  lastInitialSyncAttemptAt: null,
  lastRefreshStartedAt: null,
  refreshing: false,
  progress: null,
}

export function isReady(): boolean {
  return state.status === 'ready'
}

export function getAll(): CachedLease[] {
  return state.leases
}

/**
 * Replaces (or adds) one lease right away, e.g. after this service changed it
 * in Tenfast, so readers don't have to wait for the next delta sync.
 */
export function upsert(lease: CachedLease): void {
  const index = state.leases.findIndex((l) => l.leaseId === lease.leaseId)
  state.leases =
    index === -1
      ? [...state.leases, lease]
      : state.leases.map((l, i) => (i === index ? lease : l))
}

export function getCacheInfo() {
  return {
    status: state.status,
    count: state.leases.length,
    lastSyncedAt: state.lastSyncedAt,
    refreshing: state.refreshing,
    progress: state.progress,
  }
}

/**
 * Starts a full refetch of the lease cache and the archived lease cache in the
 * background. Refused while a sync is running, or when the previous refresh was
 * started less than REFRESH_COOLDOWN_MS ago (measured from its start).
 */
export function requestFullRefresh(now: Date = new Date()): {
  started: boolean
} {
  const { fullFetchFn, deltaFetchFn } = state
  if (!fullFetchFn || !deltaFetchFn) return { started: false }
  if (state.ongoingSync || state.refreshing) return { started: false }
  if (
    state.lastRefreshStartedAt &&
    now.getTime() - state.lastRefreshStartedAt.getTime() < REFRESH_COOLDOWN_MS
  ) {
    return { started: false }
  }

  state.lastRefreshStartedAt = now
  state.refreshing = true
  logger.info('lease-cache: full refresh requested')

  const leaseSync = doSync(fullFetchFn, deltaFetchFn, true).finally(() => {
    state.ongoingSync = null
  })
  state.ongoingSync = leaseSync

  Promise.all([
    leaseSync,
    archivedLeaseCache.refresh().catch((err: unknown) => {
      logger.warn({ err }, 'lease-cache: archived lease refresh failed')
    }),
  ])
    .catch((err: unknown) => {
      logger.error({ err }, 'lease-cache: full refresh failed')
    })
    .finally(() => {
      state.refreshing = false
    })

  return { started: true }
}

/**
 * If the cache is stale (older than thresholdMs), awaits a sync before returning.
 * Concurrent callers share the same sync promise — only one sync runs at a time.
 * Falls back to existing data if the sync exceeds timeoutMs. While a
 * user-requested full refresh runs, returns at once and serves the existing
 * data, so readers don't wait for a fetch that takes minutes.
 */
export async function refreshIfStale(
  thresholdMs: number,
  timeoutMs: number
): Promise<void> {
  if (!state.lastSyncedAt || !state.fullFetchFn || !state.deltaFetchFn) return
  if (state.refreshing) return

  const ageMs = Date.now() - state.lastSyncedAt.getTime()
  if (ageMs < thresholdMs) return

  logger.info(
    { ageMs, thresholdMs },
    'lease-cache: cache is stale, awaiting sync'
  )

  const start = Date.now()

  let timeoutHandle: ReturnType<typeof setTimeout>
  try {
    await Promise.race([
      sync(state.fullFetchFn, state.deltaFetchFn),
      new Promise<void>((_, reject) => {
        timeoutHandle = setTimeout(
          () => reject(new Error('refreshIfStale timed out')),
          timeoutMs
        )
      }),
    ])
    logger.info(
      { durationMs: Date.now() - start },
      'lease-cache: stale refresh complete'
    )
  } catch (err) {
    logger.warn(
      { err, durationMs: Date.now() - start },
      'lease-cache: stale refresh timed out or failed, using existing data'
    )
  } finally {
    clearTimeout(timeoutHandle!)
  }
}

export async function ensureReady(timeoutMs: number): Promise<boolean> {
  if (state.leases.length > 0) return true
  if (!state.fullFetchFn || !state.deltaFetchFn) return false

  const alreadyRetrying = state.ongoingSync !== null
  const cooldownActive =
    !!state.lastInitialSyncAttemptAt &&
    Date.now() - state.lastInitialSyncAttemptAt.getTime() <
      INITIAL_SYNC_RETRY_COOLDOWN_MS

  if (!alreadyRetrying) {
    if (cooldownActive) return false
    state.lastInitialSyncAttemptAt = new Date()
    logger.info('lease-cache: no data available, retrying initial sync')
  }

  let timeoutHandle: ReturnType<typeof setTimeout>
  try {
    await Promise.race([
      sync(state.fullFetchFn, state.deltaFetchFn),
      new Promise<void>((_, reject) => {
        timeoutHandle = setTimeout(
          () => reject(new Error('ensureReady timed out')),
          timeoutMs
        )
      }),
    ])
  } catch (err) {
    logger.warn({ err }, 'lease-cache: retry sync timed out or failed')
  } finally {
    clearTimeout(timeoutHandle!)
  }

  return state.leases.length > 0
}

async function sync(
  fullFetchFn: FetchFn,
  deltaFetchFn: DeltaFetchFn
): Promise<void> {
  // Share ongoing sync promise across concurrent callers
  if (state.ongoingSync) return state.ongoingSync

  state.ongoingSync = doSync(fullFetchFn, deltaFetchFn).finally(() => {
    state.ongoingSync = null
  })

  return state.ongoingSync
}

async function doSync(
  fullFetchFn: FetchFn,
  deltaFetchFn: DeltaFetchFn,
  forceFull = false
): Promise<void> {
  if (state.status === 'syncing') return

  const hasData = state.leases.length > 0
  const lastSync = state.lastSyncedAt
  state.status = 'syncing'

  try {
    if (!forceFull && hasData && lastSync) {
      const syncStartedAt = new Date()
      const since = new Date(lastSync.getTime() - DELTA_BUFFER_MS)
      const { changed, removedLeaseIds, archived } = await deltaFetchFn(since)
      const idMap = new Map(state.leases.map((l) => [l.leaseId, l]))
      for (const lease of changed) {
        idMap.set(lease.leaseId, lease)
      }
      for (const leaseId of removedLeaseIds) {
        idMap.delete(leaseId)
      }
      state.leases = Array.from(idMap.values())
      archivedLeaseCache.upsert(archived)
      state.lastSyncedAt = syncStartedAt
      state.status = 'ready'
      logger.info(
        {
          changed: changed.length,
          removed: removedLeaseIds.length,
          total: state.leases.length,
        },
        'lease-cache: delta sync complete'
      )
    } else {
      const syncStartedAt = new Date()
      const leases = await fullFetchFn((done, total) => {
        state.progress = { done, total }
      })
      state.leases = leases
      state.lastSyncedAt = syncStartedAt
      state.status = 'ready'
      logger.info({ count: leases.length }, 'lease-cache: full sync complete')
    }
  } catch (err) {
    if (hasData) {
      state.status = 'ready'
      logger.error({ err }, 'lease-cache: sync failed, keeping previous data')
    } else {
      state.status = 'error'
      logger.error({ err }, 'lease-cache: sync failed, no data available')
    }
  } finally {
    state.progress = null
  }
}

async function scheduledFullSync(
  fullFetchFn: FetchFn,
  deltaFetchFn: DeltaFetchFn
): Promise<void> {
  if (state.ongoingSync) await state.ongoingSync.catch(() => {})
  logger.info('lease-cache: starting scheduled nightly full resync')
  archivedLeaseCache.refresh().catch((err: unknown) => {
    logger.warn({ err }, 'lease-cache: nightly archived lease refresh failed')
  })
  state.ongoingSync = doSync(fullFetchFn, deltaFetchFn, true).finally(() => {
    state.ongoingSync = null
  })
  await state.ongoingSync.catch(() => {})
}

export function startLeaseCache(
  fullFetchFn: FetchFn,
  deltaFetchFn: DeltaFetchFn
): void {
  state.fullFetchFn = fullFetchFn
  state.deltaFetchFn = deltaFetchFn
  sync(fullFetchFn, deltaFetchFn).catch(() => {})
  setInterval(
    () => scheduledFullSync(fullFetchFn, deltaFetchFn).catch(() => {}),
    FULL_RESYNC_INTERVAL_MS
  )
}
