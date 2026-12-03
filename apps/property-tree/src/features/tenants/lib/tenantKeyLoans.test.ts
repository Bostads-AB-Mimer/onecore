import { describe, expect, it } from 'vitest'

import type { Lease } from '@/services/api/core/leaseService'

import {
  buildKeyLoanRows,
  getKeyLoanTargets,
  groupLoansByRentalObject,
  type KeyLoanWithDetails,
} from './tenantKeyLoans'

const CONTACT = 'P123456'

// Only the fields the helpers read; the cast keeps the fixtures small
const lease = (
  leaseId: string,
  rentalPropertyId: string,
  status: Lease['status'],
  extra: Partial<Lease> = {}
) =>
  ({
    leaseId,
    rentalPropertyId,
    status,
    tenantContactIds: [CONTACT],
    ...extra,
  }) as Lease

// Only id and keysArray are read; the cast keeps the fixtures small
const loan = (id: string, rentalObjectCodes: string[]) =>
  ({
    id,
    keysArray: rentalObjectCodes.map((code, i) => ({
      id: `${id}-key-${i}`,
      rentalObjectCode: code,
    })),
  }) as KeyLoanWithDetails

describe('getKeyLoanTargets', () => {
  it('returns no targets when there are no leases', () => {
    expect(getKeyLoanTargets(undefined, CONTACT)).toEqual({
      activeLeases: [],
      endedLeases: [],
      activeCodes: [],
      endedCodes: [],
    })
  })

  it('includes the object of an ended lease next to an active lease', () => {
    const targets = getKeyLoanTargets(
      [lease('1', 'OLD-APT', 'Ended'), lease('2', 'NEW-APT', 'Current')],
      CONTACT
    )

    expect(targets.activeCodes).toEqual(['NEW-APT'])
    expect(targets.endedCodes).toEqual(['OLD-APT'])
  })

  it('treats the numeric Ended status as ended', () => {
    // Some endpoints return the status as a number; 3 = Ended
    const targets = getKeyLoanTargets(
      [lease('1', 'OLD-APT', 3 as unknown as Lease['status'])],
      CONTACT
    )

    expect(targets.endedCodes).toEqual(['OLD-APT'])
    expect(targets.activeCodes).toEqual([])
  })

  it('fetches an object with both an active and an ended lease only once, as active', () => {
    const targets = getKeyLoanTargets(
      [lease('1', 'APT', 'Ended'), lease('2', 'APT', 'Current')],
      CONTACT
    )

    expect(targets.activeCodes).toEqual(['APT'])
    expect(targets.endedCodes).toEqual([])
    expect(targets.endedLeases).toEqual([])
  })

  it('deduplicates objects with several ended leases', () => {
    const targets = getKeyLoanTargets(
      [lease('1', 'APT', 'Ended'), lease('2', 'APT', 'Ended')],
      CONTACT
    )

    expect(targets.endedCodes).toEqual(['APT'])
  })

  it('skips leases the contact only sublets', () => {
    const sublet = lease('1', 'APT', 'Ended', {
      subletContactId: CONTACT,
      tenantContactIds: ['P999999'],
    })

    expect(getKeyLoanTargets([sublet], CONTACT).endedCodes).toEqual([])
  })
})

describe('buildKeyLoanRows', () => {
  it('shows a loan on an ended lease together with that lease', () => {
    const ended = lease('1', 'OLD-APT', 'Ended')
    const rows = buildKeyLoanRows(
      new Map([['OLD-APT', [loan('L1', ['OLD-APT'])]]]),
      { activeLeases: [], endedLeases: [ended] }
    )

    expect(rows).toEqual([
      { kind: 'loan', loan: loan('L1', ['OLD-APT']), lease: ended },
    ])
  })

  it('adds no row for an ended lease without unreturned loans', () => {
    const rows = buildKeyLoanRows(new Map([['OLD-APT', []]]), {
      activeLeases: [],
      endedLeases: [lease('1', 'OLD-APT', 'Ended')],
    })

    expect(rows).toEqual([])
  })

  it('adds an empty row for an active lease without loans', () => {
    const active = lease('2', 'NEW-APT', 'Current')
    const rows = buildKeyLoanRows(new Map([['NEW-APT', []]]), {
      activeLeases: [active],
      endedLeases: [],
    })

    expect(rows).toEqual([{ kind: 'no-loan', lease: active }])
  })

  it('pairs a loan with the active lease when the object also has an ended one', () => {
    const active = lease('2', 'APT', 'Current')
    const rows = buildKeyLoanRows(new Map([['APT', [loan('L1', ['APT'])]]]), {
      activeLeases: [active],
      endedLeases: [lease('1', 'APT', 'Ended')],
    })

    expect(rows).toEqual([
      { kind: 'loan', loan: loan('L1', ['APT']), lease: active },
    ])
  })
})

describe('groupLoansByRentalObject', () => {
  it('groups by the first key and puts loans without keys under unknown', () => {
    const grouped = groupLoansByRentalObject([
      loan('L1', ['APT']),
      loan('L2', ['APT', 'GARAGE']),
      loan('L3', []),
    ])

    expect([...grouped.keys()]).toEqual(['APT', 'unknown'])
    expect(grouped.get('APT')?.map((l) => l.id)).toEqual(['L1', 'L2'])
  })
})
