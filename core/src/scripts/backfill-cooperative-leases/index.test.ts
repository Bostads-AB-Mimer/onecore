import { LeaseChange } from '@onecore/types'

import { backfillCooperativeLeases, planBackfill } from './index'
import * as factory from '../../../test/factories'
import * as leasingAdapter from '../../adapters/leasing-adapter'
import * as propertyManagementAdapter from '../../adapters/property-management-adapter'
import * as syncLeasesScript from '../sync-leases'

const since = new Date('2026-11-10')

const change = (leaseId: string, action: LeaseChange['action']): LeaseChange =>
  factory.leaseChange.build({ leaseId, action })

describe(planBackfill, () => {
  it('replays a signed lease with its later termination, in order', () => {
    // Arrange
    const create = change('1/01', 'create')
    const terminate = change('1/01', 'terminate')

    // Act
    const plan = planBackfill([create, change('2/01', 'create'), terminate])

    // Assert
    expect(plan.leases.get('1/01')).toEqual([create, terminate])
    expect(plan.leases.size).toBe(2)
  })

  it('leaves out a lease that was signed and then voided', () => {
    // Act
    const plan = planBackfill([
      change('1/01', 'create'),
      change('1/01', 'void'),
    ])

    // Assert
    expect(plan.leases.size).toBe(0)
    expect(plan.voided).toEqual(['1/01'])
  })

  it('replays only the new lease when a voided number is reused', () => {
    // Arrange
    const reused = change('1/01', 'create')

    // Act
    const plan = planBackfill([
      change('1/01', 'create'),
      change('1/01', 'void'),
      reused,
    ])

    // Assert
    expect(plan.leases.get('1/01')).toEqual([reused])
    expect(plan.voided).toEqual([])
  })

  it.each([
    ['terminated', ['terminate']],
    ['voided', ['void']],
    ['voided and its number signed again', ['void', 'create']],
    ['terminated and its number signed again', ['terminate', 'create']],
    ['voided and the reused number voided too', ['void', 'create', 'void']],
  ] as const)(
    'reports a lease signed before the window and then %s, without replaying it',
    (_case, actions) => {
      // Arrange
      const history = actions.map((action) => change('1/01', action))

      // Act
      const plan = planBackfill(history)

      // Assert
      expect(plan.leases.size).toBe(0)
      expect(plan.voided).toEqual([])
      expect(plan.needsCheck).toEqual([history])
    }
  )
})

describe(backfillCooperativeLeases, () => {
  let getUpdatedLeases: jest.SpyInstance
  let getPropertyInfo: jest.SpyInstance
  let syncLease: jest.SpyInstance

  beforeEach(() => {
    getUpdatedLeases = jest.spyOn(leasingAdapter, 'getUpdatedLeases')
    getPropertyInfo = jest
      .spyOn(propertyManagementAdapter, 'getRentalPropertyInfoFromXpand')
      .mockResolvedValue({
        status: 200,
        data: factory.rentalPropertyInfo.build({ type: 'Lägenhet' }),
      })
    syncLease = jest
      .spyOn(syncLeasesScript, 'syncLease')
      .mockResolvedValue(undefined)
  })

  afterEach(() => jest.restoreAllMocks())

  it('asks only for cooperative tenancy leases since the date', async () => {
    // Arrange
    getUpdatedLeases.mockResolvedValue({ ok: true, data: [] })

    // Act
    await backfillCooperativeLeases({ since, apply: true })

    // Assert
    expect(getUpdatedLeases).toHaveBeenCalledWith(since, 'Kooperativ hyresrätt')
  })

  it('writes nothing in a dry run but lists the lease', async () => {
    // Arrange
    getUpdatedLeases.mockResolvedValue({
      ok: true,
      data: [change('1/01', 'create')],
    })

    // Act
    const result = await backfillCooperativeLeases({ since, apply: false })

    // Assert
    expect(syncLease).not.toHaveBeenCalled()
    expect(result.candidates).toEqual(['1/01'])
    expect(result.synced).toEqual([])
  })

  it('syncs every change of a lease in order when applied', async () => {
    // Arrange
    const create = change('1/01', 'create')
    const terminate = change('1/01', 'terminate')
    getUpdatedLeases.mockResolvedValue({ ok: true, data: [create, terminate] })

    // Act
    await backfillCooperativeLeases({ since, apply: true })

    // Assert
    expect(syncLease.mock.calls).toEqual([[create], [terminate]])
  })

  it('leaves out a parking space', async () => {
    // Arrange
    getUpdatedLeases.mockResolvedValue({
      ok: true,
      data: [change('1/01', 'create')],
    })
    getPropertyInfo.mockResolvedValue({
      status: 200,
      data: factory.rentalPropertyInfo.build({ type: 'Bilplats' }),
    })

    // Act
    const result = await backfillCooperativeLeases({ since, apply: true })

    // Assert
    expect(syncLease).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      synced: [],
      outOfScope: ['1/01'],
      failed: [],
    })
  })

  it('stops at the failed change of a lease and carries on with the next lease', async () => {
    // Arrange
    const failing = change('1/01', 'create')
    const next = change('2/01', 'create')
    getUpdatedLeases.mockResolvedValue({
      ok: true,
      data: [failing, change('1/01', 'terminate'), next],
    })
    syncLease.mockRejectedValueOnce(new Error('tenfast down'))

    // Act
    const result = await backfillCooperativeLeases({ since, apply: true })

    // Assert
    expect(syncLease.mock.calls).toEqual([[failing], [next]])
    expect(result).toMatchObject({
      synced: ['2/01'],
      outOfScope: [],
      failed: ['1/01'],
    })
  })

  it('lists a lease ended since but signed earlier, and writes nothing', async () => {
    // Arrange
    getUpdatedLeases.mockResolvedValue({
      ok: true,
      data: [change('1/01', 'void'), change('1/01', 'create')],
    })

    // Act
    const result = await backfillCooperativeLeases({ since, apply: true })

    // Assert
    expect(syncLease).not.toHaveBeenCalled()
    expect(result.needsCheck).toEqual(['1/01 (void, create)'])
  })

  it('does not list an ended parking space lease', async () => {
    // Arrange
    getUpdatedLeases.mockResolvedValue({
      ok: true,
      data: [change('1/01', 'terminate')],
    })
    getPropertyInfo.mockResolvedValue({
      status: 200,
      data: factory.rentalPropertyInfo.build({ type: 'Bilplats' }),
    })

    // Act
    const result = await backfillCooperativeLeases({ since, apply: true })

    // Assert
    expect(result.needsCheck).toEqual([])
  })

  it('still lists an ended lease when its object cannot be looked up', async () => {
    // Arrange
    getUpdatedLeases.mockResolvedValue({
      ok: true,
      data: [change('1/01', 'terminate')],
    })
    getPropertyInfo.mockResolvedValue({ status: 500, data: undefined })

    // Act
    const result = await backfillCooperativeLeases({ since, apply: true })

    // Assert
    expect(result.needsCheck).toEqual(['1/01 (terminate)'])
  })

  it('throws when the changes cannot be fetched', async () => {
    // Arrange
    getUpdatedLeases.mockResolvedValue({ ok: false, err: 'unknown' })

    // Act & Assert
    await expect(
      backfillCooperativeLeases({ since, apply: true })
    ).rejects.toThrow('Failed to fetch lease changes: unknown')
  })
})
