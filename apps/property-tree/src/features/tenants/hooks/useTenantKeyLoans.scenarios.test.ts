import { beforeEach, describe, expect, it, vi } from 'vitest'

import { GET } from '@/services/api/core/baseApi'
import type { Lease } from '@/services/api/core/leaseService'

import {
  buildKeyLoanRows,
  getKeyLoanTargets,
  isUnreturnedLoanOnEndedLease,
  type KeyLoanWithDetails,
} from '../lib/tenantKeyLoans'
import { fetchTenantKeyLoans } from './useTenantKeyLoans'

// End-to-end scenarios for the Nyckellån tab, short of rendering: leases ->
// lookups -> rows. The fake keys service filters like key-loans-adapter.ts:
// by-rental-object matches contact OR contact2, by-contact only contact.
vi.mock('@/services/api/core/baseApi', () => ({ GET: vi.fn() }))

const ME = 'P100001'
const OTHER = 'P200002'

interface StoredLoan {
  id: string
  contact: string
  contact2?: string
  objects: string[]
  pickedUpAt?: string
  returnedAt?: string
}

let db: StoredLoan[]

const toApiLoan = (l: StoredLoan) =>
  // Only the fields the tab reads; the cast keeps the fixtures small
  ({
    id: l.id,
    pickedUpAt: l.pickedUpAt ?? null,
    returnedAt: l.returnedAt ?? null,
    keysArray: l.objects.map((o, i) => ({
      id: `${l.id}-${i}`,
      rentalObjectCode: o,
    })),
  }) as unknown as KeyLoanWithDetails

const matchesReturned = (l: StoredLoan, returned: unknown) =>
  returned === undefined || (returned === false) === !l.returnedAt

interface FakeRequest {
  params: {
    path: { rentalObjectCode?: string; contact?: string }
    query?: { contact?: string; returned?: boolean }
  }
}

const requestedUrls: string[] = []

async function fakeKeysService(url: string, { params }: FakeRequest) {
  requestedUrls.push(url)
  const { path, query } = params
  const content = url.includes('by-contact')
    ? db.filter(
        (l) => l.contact === path.contact && matchesReturned(l, query?.returned)
      )
    : db.filter(
        (l) =>
          l.objects.includes(path.rentalObjectCode ?? '') &&
          (l.contact === query?.contact || l.contact2 === query?.contact) &&
          matchesReturned(l, query?.returned)
      )
  return {
    data: { content: content.map(toApiLoan) },
    error: undefined,
    response: { status: 200 },
  }
}

const lease = (
  id: string,
  object: string,
  status: 'Current' | 'Ended',
  extra: Partial<Lease> = {}
) =>
  // Only the fields the tab reads; the cast keeps the fixtures small
  ({
    leaseId: id,
    rentalPropertyId: object,
    status,
    type: 'Bostadskontrakt',
    tenantContactIds: [ME],
    ...extra,
  }) as Lease

const PICKED = '2024-01-01T00:00:00Z'
const RETURNED = '2024-06-01T00:00:00Z'

/** What the tab would show: one entry per row. */
async function openKeyLoansTab(leases: Lease[]) {
  const targets = getKeyLoanTargets(leases, ME)
  const result = await fetchTenantKeyLoans(ME, targets)
  const rows = buildKeyLoanRows(
    result.loansByRentalObject,
    targets,
    result.failedCodes
  )
  return rows.map((row) =>
    row.kind === 'no-loan'
      ? `no-loan ${row.lease.rentalPropertyId}`
      : `${row.loan.id}${isUnreturnedLoanOnEndedLease(row.loan, row.lease) ? ' Upphört' : ''}`
  )
}

beforeEach(() => {
  db = []
  requestedUrls.length = 0
  // GET is generic over every core path; the fake only answers the key-loan paths
  vi.mocked(GET).mockImplementation(fakeKeysService as unknown as typeof GET)
})

describe('Nyckellån tab scenarios', () => {
  it('only active leases: all loans as before, returned ones too, and 0-key rows', async () => {
    db = [
      { id: 'L1', contact: ME, objects: ['APT'], pickedUpAt: PICKED },
      {
        id: 'L2',
        contact: ME,
        objects: ['APT'],
        pickedUpAt: PICKED,
        returnedAt: RETURNED,
      },
    ]

    expect(
      await openKeyLoansTab([
        lease('1', 'APT', 'Current'),
        lease('2', 'PARKING', 'Current'),
      ])
    ).toEqual(['L1', 'L2', 'no-loan PARKING'])
  })

  it('MIM-2328: kept keys on an ended lease show next to a new active lease', async () => {
    db = [
      { id: 'HELD', contact: ME, objects: ['OLD'], pickedUpAt: PICKED },
      {
        id: 'BACK',
        contact: ME,
        objects: ['OLD'],
        pickedUpAt: PICKED,
        returnedAt: RETURNED,
      },
      { id: 'NEVER', contact: ME, objects: ['OLD'] },
      { id: 'NEW', contact: ME, objects: ['NEW'], pickedUpAt: PICKED },
    ]

    expect(
      await openKeyLoansTab([
        lease('1', 'OLD', 'Ended'),
        lease('2', 'NEW', 'Current'),
      ])
    ).toEqual(['NEW', 'HELD Upphört'])
  })

  it('only ended leases: kept keys show as Upphört, returned and never-collected stay hidden', async () => {
    db = [
      { id: 'HELD', contact: ME, objects: ['OLD'], pickedUpAt: PICKED },
      {
        id: 'BACK',
        contact: ME,
        objects: ['OLD'],
        pickedUpAt: PICKED,
        returnedAt: RETURNED,
      },
      { id: 'NEVER', contact: ME, objects: ['OLD'] },
    ]

    expect(await openKeyLoansTab([lease('1', 'OLD', 'Ended')])).toEqual([
      'HELD Upphört',
    ])
  })

  it('review comment 1: a co-tenant (contact2) who moved out sees their kept keys', async () => {
    db = [
      {
        id: 'SHARED',
        contact: OTHER,
        contact2: ME,
        objects: ['OLD'],
        pickedUpAt: PICKED,
      },
    ]

    expect(await openKeyLoansTab([lease('1', 'OLD', 'Ended')])).toEqual([
      'SHARED Upphört',
    ])
  })

  it('only ended leases: kept keys on an object without a lease show again', async () => {
    db = [
      { id: 'GARAGE', contact: ME, objects: ['G-12'], pickedUpAt: PICKED },
      {
        id: 'GARAGE-BACK',
        contact: ME,
        objects: ['G-12'],
        pickedUpAt: PICKED,
        returnedAt: RETURNED,
      },
    ]

    expect(await openKeyLoansTab([lease('1', 'OLD', 'Ended')])).toEqual([
      'GARAGE',
    ])
  })

  it('no leases at all: kept keys are still listed', async () => {
    db = [{ id: 'GARAGE', contact: ME, objects: ['G-12'], pickedUpAt: PICKED }]

    expect(await openKeyLoansTab([])).toEqual(['GARAGE'])
  })

  it('a loan found by both lookups is shown once', async () => {
    db = [{ id: 'HELD', contact: ME, objects: ['OLD'], pickedUpAt: PICKED }]

    expect(await openKeyLoansTab([lease('1', 'OLD', 'Ended')])).toEqual([
      'HELD Upphört',
    ])
  })

  it('with an active lease, loans on objects without a lease stay hidden, as before the PR', async () => {
    db = [{ id: 'GARAGE', contact: ME, objects: ['G-12'], pickedUpAt: PICKED }]

    expect(await openKeyLoansTab([lease('1', 'APT', 'Current')])).toEqual([
      'no-loan APT',
    ])
  })

  it('another tenant’s loans on the same object are never shown', async () => {
    db = [
      { id: 'NOT-MINE', contact: OTHER, objects: ['OLD'], pickedUpAt: PICKED },
    ]

    expect(await openKeyLoansTab([lease('1', 'OLD', 'Ended')])).toEqual([])
  })

  it('a lease the customer only sublets is not looked up', async () => {
    db = [
      {
        id: 'FIRST-HAND',
        contact: OTHER,
        objects: ['APT'],
        pickedUpAt: PICKED,
      },
    ]
    const sublet = lease('1', 'APT', 'Current', {
      subletContactId: ME,
      tenantContactIds: [OTHER],
    })

    expect(await openKeyLoansTab([sublet])).toEqual([])
    expect(requestedUrls.filter((u) => u.includes('by-rental-object'))).toEqual(
      []
    )
  })
})
