import type { CachedLease } from '../lease-cache'

const mockArchivedRefresh = jest.fn()
const mockArchivedUpsert = jest.fn()
jest.mock('../archived-lease-cache', () => ({
  archivedLeaseCache: {
    refresh: (...args: unknown[]) => mockArchivedRefresh(...args),
    read: jest.fn(),
    upsert: (...args: unknown[]) => mockArchivedUpsert(...args),
  },
}))

const flushPromises = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve()
  }
}

const MINUTE = 60_000
const T0 = new Date('2026-11-25T10:00:00Z')
const at = (minutes: number) => new Date(T0.getTime() + minutes * MINUTE)

describe('lease-cache refresh', () => {
  let cache: typeof import('../lease-cache')
  // Empty list is enough, the cache never looks inside the leases
  const leases: CachedLease[] = []

  beforeEach(() => {
    jest.resetModules()
    jest.useFakeTimers()
    mockArchivedRefresh.mockReset().mockResolvedValue(undefined)
    mockArchivedUpsert.mockReset()
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cache = require('../lease-cache')
  })

  afterEach(() => {
    jest.clearAllTimers()
    jest.useRealTimers()
  })

  it('requestFullRefresh starts a full sync once', async () => {
    const fullFetchFn = jest.fn().mockResolvedValue(leases)
    cache.startLeaseCache(fullFetchFn, jest.fn())
    await flushPromises()
    fullFetchFn.mockClear()

    const first = cache.requestFullRefresh(T0)
    const second = cache.requestFullRefresh(T0)
    await flushPromises()

    expect(first).toEqual({ started: true })
    expect(second).toEqual({ started: false })
    expect(fullFetchFn).toHaveBeenCalledTimes(1)
    expect(mockArchivedRefresh).toHaveBeenCalledTimes(1)
  })

  it('requestFullRefresh refuses while a sync is running', async () => {
    cache.startLeaseCache(
      jest.fn().mockReturnValue(new Promise(() => {})),
      jest.fn()
    )

    expect(cache.requestFullRefresh(T0)).toEqual({ started: false })
    expect(mockArchivedRefresh).not.toHaveBeenCalled()
  })

  it('requestFullRefresh refuses within the cooldown, measured from the previous start', async () => {
    const fullFetchFn = jest.fn().mockResolvedValue(leases)
    cache.startLeaseCache(fullFetchFn, jest.fn())
    await flushPromises()

    expect(cache.requestFullRefresh(T0)).toEqual({ started: true })
    await flushPromises()

    expect(cache.requestFullRefresh(at(4))).toEqual({ started: false })
    expect(cache.requestFullRefresh(at(6))).toEqual({ started: true })
  })

  it('does not leak an unhandled rejection when the archived refresh fails', async () => {
    const fullFetchFn = jest.fn().mockResolvedValue(leases)
    cache.startLeaseCache(fullFetchFn, jest.fn())
    await flushPromises()
    mockArchivedRefresh.mockRejectedValue(new Error('boom'))

    expect(cache.requestFullRefresh(T0)).toEqual({ started: true })
    await flushPromises()

    expect(cache.getCacheInfo().refreshing).toBe(false)
  })

  it('refreshIfStale does not wait for a running full refresh', async () => {
    const fullFetchFn = jest
      .fn()
      .mockResolvedValueOnce(leases)
      .mockReturnValueOnce(new Promise<CachedLease[]>(() => {}))
    const deltaFetchFn = jest.fn()
    cache.startLeaseCache(fullFetchFn, deltaFetchFn)
    await flushPromises()

    expect(cache.requestFullRefresh(T0)).toEqual({ started: true })
    await flushPromises()

    let settled = false
    void cache.refreshIfStale(0, 10_000).then(() => {
      settled = true
    })
    await flushPromises()

    expect(settled).toBe(true)
    expect(deltaFetchFn).not.toHaveBeenCalled()
  })

  it('a delta sync hands newly archived leases to the archived cache', async () => {
    // Only the id matters here
    const archived = [{ leaseId: 'a-1' } as CachedLease]
    const deltaFetchFn = jest
      .fn()
      .mockResolvedValue({ changed: [], removedLeaseIds: ['a-1'], archived })
    // A delta sync needs data in the cache, otherwise it syncs in full
    const active = [{ leaseId: 'x-1' } as CachedLease]
    cache.startLeaseCache(jest.fn().mockResolvedValue(active), deltaFetchFn)
    await flushPromises()

    await cache.refreshIfStale(0, 10_000)

    expect(deltaFetchFn).toHaveBeenCalledTimes(1)
    expect(mockArchivedUpsert).toHaveBeenCalledWith(archived)
  })

  it('the nightly full sync refetches the archived cache too', async () => {
    cache.startLeaseCache(jest.fn().mockResolvedValue(leases), jest.fn())
    await flushPromises()
    expect(mockArchivedRefresh).not.toHaveBeenCalled()

    jest.advanceTimersByTime(24 * 60 * MINUTE)
    await flushPromises()

    expect(mockArchivedRefresh).toHaveBeenCalledTimes(1)
  })

  it('progress is reported while fetching and cleared after', async () => {
    let finish: (l: CachedLease[]) => void = () => {}
    const fullFetchFn = jest
      .fn()
      .mockImplementationOnce(async () => leases)
      .mockImplementationOnce(
        (onProgress?: (done: number, total: number) => void) => {
          onProgress?.(100, 300)
          return new Promise<CachedLease[]>((resolve) => {
            finish = resolve
          })
        }
      )
    cache.startLeaseCache(fullFetchFn, jest.fn())
    await flushPromises()
    expect(cache.getCacheInfo().progress).toBeNull()
    expect(cache.getCacheInfo().refreshing).toBe(false)

    cache.requestFullRefresh(T0)
    await flushPromises()

    expect(cache.getCacheInfo().progress).toEqual({ done: 100, total: 300 })
    expect(cache.getCacheInfo().refreshing).toBe(true)

    finish(leases)
    await flushPromises()

    expect(cache.getCacheInfo().progress).toBeNull()
    expect(cache.getCacheInfo().refreshing).toBe(false)
  })
})
