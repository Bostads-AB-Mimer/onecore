import { describe, expect, it } from 'vitest'

import type { LeaseRentRow } from '@/services/api/core/leaseRentRowService'

import {
  groupRentRowsByLease,
  sortLeaseGroupsByCategory,
} from './groupRentRowsByLease'

// Only the fields groupRentRowsByLease reads; the cast keeps the fixture small
const row = (leaseId: string, rowId: string, amount: number, leaseStatus = 0) =>
  ({ leaseId, rowId, amount, leaseStatus }) as LeaseRentRow

describe('groupRentRowsByLease', () => {
  it('returns no groups for no rows', () => {
    expect(groupRentRowsByLease([])).toEqual([])
  })

  it('groups rows per lease in the order the leases first appear', () => {
    const groups = groupRentRowsByLease([
      row('B', '1', 100),
      row('A', '2', 50),
      row('B', '3', 25),
    ])

    expect(groups.map((g) => g.leaseId)).toEqual(['B', 'A'])
    expect(groups[0].rows.map((r) => r.rowId)).toEqual(['1', '3'])
    expect(groups[1].rows.map((r) => r.rowId)).toEqual(['2'])
  })

  it('sums the monthly amount and takes the status of the lease', () => {
    const [group] = groupRentRowsByLease([
      row('A', '1', 100.5, 2),
      row('A', '2', -20.25, 2),
    ])

    expect(group.monthlyTotal).toBe(80.25)
    expect(group.leaseStatus).toBe(2)
  })
})

describe('sortLeaseGroupsByCategory', () => {
  const lease = (
    leaseId: string,
    rentalObjectCategory: LeaseRentRow['rentalObjectCategory']
  ) =>
    // Only the fields the sort reads; the cast keeps the fixture small
    ({
      leaseId,
      rowId: leaseId,
      amount: 0,
      leaseStatus: 0,
      rentalObjectCategory,
    }) as LeaseRentRow

  it('puts residence, parking, commercial and other in that order', () => {
    const groups = groupRentRowsByLease([
      lease('other', 'other'),
      lease('commercial', 'commercial'),
      lease('parking', 'parking'),
      lease('residence', 'residence'),
    ])

    expect(sortLeaseGroupsByCategory(groups).map((g) => g.leaseId)).toEqual([
      'residence',
      'parking',
      'commercial',
      'other',
    ])
  })

  it('keeps the order of leases of the same kind', () => {
    const groups = groupRentRowsByLease([
      lease('P2', 'parking'),
      lease('B1', 'residence'),
      lease('P1', 'parking'),
    ])

    expect(sortLeaseGroupsByCategory(groups).map((g) => g.leaseId)).toEqual([
      'B1',
      'P2',
      'P1',
    ])
  })
})
