import { createArchivedLeaseCache } from '../../../common/archived-lease-cache'
import type { CachedLease } from '../../../common/lease-cache'

// Only the id matters to the cache; the rest of a cached lease is irrelevant here
const lease = (leaseId: string) => ({ leaseId }) as CachedLease

describe(createArchivedLeaseCache, () => {
  let clock: number
  const now = () => clock

  beforeEach(() => {
    clock = 1_000_000
  })

  it('does not fetch again within 60 seconds', async () => {
    // Arrange
    const fetchFn = jest.fn().mockResolvedValue([lease('a')])
    const cache = createArchivedLeaseCache(fetchFn, now)

    // Act
    await cache.read()
    clock += 59_000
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

  it('returns old data and refreshes in the background when stale', async () => {
    // Arrange
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce([lease('old')])
      .mockResolvedValueOnce([lease('new')])
    const cache = createArchivedLeaseCache(fetchFn, now)
    await cache.read()
    clock += 61_000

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
    clock += 61_000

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
})
