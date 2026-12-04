import { describe, expect, it } from 'vitest'

import type { Lease } from '@/services/api/core/leaseService'

import {
  buildKeyLoanRows,
  getKeyLoanTargets,
  getLoanRowRentalObjects,
  groupLoansByRentalObject,
  isUnreturnedLoanOnEndedLease,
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

// Only the fields the helpers read; the cast keeps the fixtures small
const loan = (
  id: string,
  rentalObjectCodes: string[],
  dates: Partial<Pick<KeyLoanWithDetails, 'pickedUpAt' | 'returnedAt'>> = {}
) =>
  ({
    id,
    keysArray: rentalObjectCodes.map((code, i) => ({
      id: `${id}-key-${i}`,
      rentalObjectCode: code,
    })),
    ...dates,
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

const PICKED_UP = { pickedUpAt: '2024-01-01T00:00:00Z' }
const RETURNED = { ...PICKED_UP, returnedAt: '2024-06-01T00:00:00Z' }

describe('buildKeyLoanRows', () => {
  const ended = lease('1', 'OLD-APT', 'Ended')

  it('shows keys still held on an ended lease together with that lease', () => {
    const held = loan('L1', ['OLD-APT'], PICKED_UP)
    const rows = buildKeyLoanRows(new Map([['OLD-APT', [held]]]), {
      activeLeases: [],
      endedLeases: [ended],
    })

    expect(rows).toEqual([{ kind: 'loan', loan: held, lease: ended }])
  })

  it('hides never-collected and returned loans on an ended lease', () => {
    // returned=false still returns the first; the filter guards against both
    const rows = buildKeyLoanRows(
      new Map([
        [
          'OLD-APT',
          [loan('L1', ['OLD-APT']), loan('L2', ['OLD-APT'], RETURNED)],
        ],
      ]),
      { activeLeases: [], endedLeases: [ended] }
    )

    expect(rows).toEqual([])
  })

  it('keeps returned loans on an active lease', () => {
    const active = lease('2', 'APT', 'Current')
    const returned = loan('L1', ['APT'], RETURNED)
    const rows = buildKeyLoanRows(new Map([['APT', [returned]]]), {
      activeLeases: [active],
      endedLeases: [],
    })

    expect(rows).toEqual([{ kind: 'loan', loan: returned, lease: active }])
  })

  it('adds no "no loans" row for an active object that failed to load', () => {
    const rows = buildKeyLoanRows(
      new Map(),
      { activeLeases: [lease('2', 'APT', 'Current')], endedLeases: [] },
      ['APT']
    )

    expect(rows).toEqual([])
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

describe('buildKeyLoanRows with a loan on several objects', () => {
  const shared = loan('L1', ['OLD-APT', 'STORAGE'])

  it('shows the loan once, paired with the active lease', () => {
    const active = lease('2', 'STORAGE', 'Current')
    const rows = buildKeyLoanRows(
      new Map([
        ['OLD-APT', [shared]],
        ['STORAGE', [shared]],
      ]),
      { activeLeases: [active], endedLeases: [lease('1', 'OLD-APT', 'Ended')] }
    )

    expect(rows).toEqual([{ kind: 'loan', loan: shared, lease: active }])
  })

  it('pairs a by-contact loan with the ended lease of its second key object', () => {
    // The loan's first key is on an object without a lease
    const held = loan('L1', ['GARAGE', 'OLD-APT'], PICKED_UP)
    const ended = lease('1', 'OLD-APT', 'Ended')
    const rows = buildKeyLoanRows(groupLoansByRentalObject([held]), {
      activeLeases: [],
      endedLeases: [ended],
    })

    expect(rows).toEqual([{ kind: 'loan', loan: held, lease: ended }])
  })
})

describe('buildKeyLoanRows with loans on objects without a lease', () => {
  const targets = { activeLeases: [], endedLeases: [] }

  it('shows keys the tenant picked up and still holds', () => {
    const held = loan('L1', ['GARAGE'], PICKED_UP)
    const rows = buildKeyLoanRows(groupLoansByRentalObject([held]), targets)

    expect(rows).toEqual([{ kind: 'loan', loan: held, lease: undefined }])
  })

  it('hides never-collected and returned loans', () => {
    const rows = buildKeyLoanRows(
      groupLoansByRentalObject([
        loan('L1', ['GARAGE']),
        loan('L2', ['GARAGE'], RETURNED),
      ]),
      targets
    )

    expect(rows).toEqual([])
  })
})

describe('getLoanRowRentalObjects', () => {
  it('uses the key objects of the loan', () => {
    expect(
      getLoanRowRentalObjects(
        loan('L1', ['APT', 'STORAGE']),
        lease('1', 'APT', 'Ended')
      )
    ).toEqual(['APT', 'STORAGE'])
  })

  it('falls back to the lease object for a loan with only tags', () => {
    expect(
      getLoanRowRentalObjects(loan('L1', []), lease('1', 'OLD-APT', 'Ended'))
    ).toEqual(['OLD-APT'])
  })

  it('returns nothing for a loan with only tags and no lease', () => {
    expect(getLoanRowRentalObjects(loan('L1', []), undefined)).toEqual([])
  })
})

describe('isUnreturnedLoanOnEndedLease', () => {
  const ended = lease('1', 'OLD-APT', 'Ended')
  const pickedUp = { pickedUpAt: '2024-01-01T00:00:00Z' }

  it('is true for picked-up keys not returned after the lease ended', () => {
    expect(
      isUnreturnedLoanOnEndedLease(loan('L1', ['OLD-APT'], pickedUp), ended)
    ).toBe(true)
  })

  it('is false for a loan that was never picked up', () => {
    expect(isUnreturnedLoanOnEndedLease(loan('L1', ['OLD-APT']), ended)).toBe(
      false
    )
  })

  it('is false for a returned loan', () => {
    const returned = loan('L1', ['OLD-APT'], {
      ...pickedUp,
      returnedAt: '2024-06-01T00:00:00Z',
    })
    expect(isUnreturnedLoanOnEndedLease(returned, ended)).toBe(false)
  })

  it('is false on an active lease or without a lease', () => {
    const l = loan('L1', ['APT'], pickedUp)
    expect(isUnreturnedLoanOnEndedLease(l, lease('2', 'APT', 'Current'))).toBe(
      false
    )
    expect(isUnreturnedLoanOnEndedLease(l, undefined)).toBe(false)
  })
})

describe('groupLoansByRentalObject', () => {
  it('groups under every key object and puts loans without keys under unknown', () => {
    const grouped = groupLoansByRentalObject([
      loan('L1', ['APT']),
      loan('L2', ['APT', 'GARAGE']),
      loan('L3', []),
    ])

    expect([...grouped.keys()]).toEqual(['APT', 'GARAGE', 'unknown'])
    expect(grouped.get('APT')?.map((l) => l.id)).toEqual(['L1', 'L2'])
    expect(grouped.get('GARAGE')?.map((l) => l.id)).toEqual(['L2'])
  })
})
