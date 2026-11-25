import { createArchivedLeaseCache } from '../../../common/archived-lease-cache'
import type { CachedLease } from '../../../common/lease-cache'

// Only the id matters to the cache; the rest of a cached lease is irrelevant here
const lease = (leaseId: string) => ({ leaseId }) as CachedLease

const MINUTE = 60_000

const flushPromises = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve()
  }
}

describe(createArchivedLeaseCache, () => {
  let clock: number
  const now = () => clock

  beforeEach(() => {
    clock = 1_000_000
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('does not fetch again within 60 minutes', async () => {
    // Arrange
    const fetchFn = jest.fn().mockResolvedValue([lease('a')])
    const cache = createArchivedLeaseCache(fetchFn, now)

    // Act
    await cache.read()
    clock += 59 * MINUTE
    const second = await cache.read()

    // Assert
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(second).toEqual([lease('a')])
  })

  it('shares one fetch between concurrent readers', async () => {
    // Arrange
    const fetchFn = jest.fn().mockResolvedValue([lease('a')])
    const cache = createArchivedLeaseCache(fetchFn, now)

    // Act
    const results = await Promise.all([cache.read(), cache.read()])

    // Assert
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(results[0]).toEqual(results[1])
  })

  it('returns old data and refreshes in the background after 60 minutes', async () => {
    // Arrange
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce([lease('old')])
      .mockResolvedValueOnce([lease('new')])
    const cache = createArchivedLeaseCache(fetchFn, now)
    await cache.read()
    clock += 60 * MINUTE

    // Act
    const stale = await cache.read()
    // Let the background refresh finish
    await new Promise((resolve) => setImmediate(resolve))
    const fresh = await cache.read()

    // Assert
    expect(stale).toEqual([lease('old')])
    expect(fresh).toEqual([lease('new')])
    expect(fetchFn).toHaveBeenCalledTimes(2)
  })

  it('keeps the previous data when a refresh fails', async () => {
    // Arrange
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce([lease('a')])
      .mockRejectedValueOnce(new Error('down'))
    const cache = createArchivedLeaseCache(fetchFn, now)
    await cache.read()
    clock += 61 * MINUTE

    // Act
    await cache.refresh()
    const result = await cache.read()

    // Assert
    expect(result).toEqual([lease('a')])
  })

  it('returns undefined when the first fetch fails', async () => {
    // Arrange
    const fetchFn = jest.fn().mockRejectedValue(new Error('down'))
    const cache = createArchivedLeaseCache(fetchFn, now)

    // Act
    const result = await cache.read()

    // Assert
    expect(result).toBeUndefined()
  })

  it('returns undefined when the first fetch takes longer than 5 seconds', async () => {
    // Arrange
    jest.useFakeTimers()
    let finish: (l: CachedLease[]) => void = () => {}
    const fetchFn = jest.fn().mockReturnValue(
      new Promise<CachedLease[]>((resolve) => {
        finish = resolve
      })
    )
    const cache = createArchivedLeaseCache(fetchFn, now)
    void cache.refresh()

    // Act
    let result: CachedLease[] | undefined | 'pending' = 'pending'
    void cache.read().then((r) => {
      result = r
    })
    await flushPromises()
    const beforeTimeout = result
    jest.advanceTimersByTime(5_000)
    await flushPromises()

    // Assert
    expect(beforeTimeout).toBe('pending')
    expect(result).toBeUndefined()
    expect(fetchFn).toHaveBeenCalledTimes(1)

    // The fetch still fills the cache for later readers
    finish([lease('a')])
    await flushPromises()
    expect(await cache.read()).toEqual([lease('a')])
  })

  it('does not fetch again for 30 seconds after a failed fetch', async () => {
    // Arrange
    const fetchFn = jest
      .fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce([lease('a')])
    const cache = createArchivedLeaseCache(fetchFn, now)
    await cache.read()

    // Act
    clock += 29_000
    const inCooldown = await cache.read()
    clock += 1_000
    const afterCooldown = await cache.read()

    // Assert
    expect(inCooldown).toBeUndefined()
    expect(afterCooldown).toEqual([lease('a')])
    expect(fetchFn).toHaveBeenCalledTimes(2)
  })

  it('does not retry a stale refresh for 30 seconds after it failed', async () => {
    // Arrange
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce([lease('a')])
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce([lease('b')])
    const cache = createArchivedLeaseCache(fetchFn, now)
    await cache.read()
    clock += 60 * MINUTE
    await cache.read()
    await new Promise((resolve) => setImmediate(resolve))

    // Act
    clock += 29_000
    const inCooldown = await cache.read()
    await new Promise((resolve) => setImmediate(resolve))
    clock += 1_000
    await cache.read()
    await new Promise((resolve) => setImmediate(resolve))
    const afterCooldown = await cache.read()

    // Assert
    expect(inCooldown).toEqual([lease('a')])
    expect(afterCooldown).toEqual([lease('b')])
    expect(fetchFn).toHaveBeenCalledTimes(3)
  })

  it('upsert adds newly archived leases', async () => {
    // Arrange
    const fetchFn = jest.fn().mockResolvedValue([lease('a')])
    const cache = createArchivedLeaseCache(fetchFn, now)
    await cache.read()

    // Act
    cache.upsert([lease('b'), lease('a')])

    // Assert
    expect(await cache.read()).toEqual([lease('a'), lease('b')])
  })

  it('upsert during a running fetch survives that fetch', async () => {
    // Arrange
    let finish: (l: CachedLease[]) => void = () => {}
    const fetchFn = jest.fn().mockReturnValue(
      new Promise<CachedLease[]>((resolve) => {
        finish = resolve
      })
    )
    const cache = createArchivedLeaseCache(fetchFn, now)
    const fetching = cache.refresh()

    // Act
    cache.upsert([lease('b')])
    finish([lease('a')])
    await fetching

    // Assert
    expect(await cache.read()).toEqual([lease('a'), lease('b')])
  })
})
