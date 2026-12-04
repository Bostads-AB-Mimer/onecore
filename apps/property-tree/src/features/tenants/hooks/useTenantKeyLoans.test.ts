import { beforeEach, describe, expect, it, vi } from 'vitest'

import { GET } from '@/services/api/core/baseApi'

import type { KeyLoanWithDetails } from '../lib/tenantKeyLoans'
import { fetchTenantKeyLoans } from './useTenantKeyLoans'

vi.mock('@/services/api/core/baseApi', () => ({ GET: vi.fn() }))

const CONTACT = 'P123456'

// Only the fields the fetch reads; the cast keeps the fixtures small
const loan = (id: string, rentalObjectCode: string) =>
  ({
    id,
    keysArray: [{ id: `${id}-key`, rentalObjectCode }],
  }) as KeyLoanWithDetails

interface FakeRequest {
  params: {
    path: { rentalObjectCode?: string; contact?: string }
    query?: Record<string, unknown>
  }
}

// Loans per rental object code, plus 'by-contact' for the contact lookup.
// A code mapped to null answers with a server error.
let responses: Record<string, KeyLoanWithDetails[] | null>
const calls: Array<{ url: string; init: FakeRequest }> = []

async function fakeGet(url: string, init: FakeRequest) {
  calls.push({ url, init })
  const key = url.includes('by-contact')
    ? 'by-contact'
    : (init.params.path.rentalObjectCode ?? '')
  const content = responses[key] ?? []
  return responses[key] === null
    ? { data: undefined, error: {}, response: { status: 500 } }
    : { data: { content }, error: undefined, response: { status: 200 } }
}

beforeEach(() => {
  responses = {}
  calls.length = 0
  // GET is generic over every core path; the fake only answers the two key-loan paths
  vi.mocked(GET).mockImplementation(fakeGet as unknown as typeof GET)
})

const queryOf = (code: string) =>
  calls.find((c) => c.init.params.path.rentalObjectCode === code)?.init.params
    .query

describe('fetchTenantKeyLoans', () => {
  it('asks only for unreturned loans on ended objects', async () => {
    await fetchTenantKeyLoans(CONTACT, {
      activeCodes: ['NEW-APT'],
      endedCodes: ['OLD-APT'],
    })

    expect(queryOf('NEW-APT')).toEqual({ contact: CONTACT })
    expect(queryOf('OLD-APT')).toEqual({ contact: CONTACT, returned: false })
  })

  it('skips the contact lookup when there is an active lease', async () => {
    await fetchTenantKeyLoans(CONTACT, {
      activeCodes: ['NEW-APT'],
      endedCodes: [],
    })

    expect(calls.some((c) => c.url.includes('by-contact'))).toBe(false)
  })

  it('without an active lease, also adds unreturned loans found by contact', async () => {
    responses = {
      'OLD-APT': [loan('L1', 'OLD-APT')],
      // L1 again (found by both lookups) and a garage loan without a lease
      'by-contact': [loan('L1', 'OLD-APT'), loan('L2', 'GARAGE')],
    }

    const result = await fetchTenantKeyLoans(CONTACT, {
      activeCodes: [],
      endedCodes: ['OLD-APT'],
    })

    const contactCall = calls.find((c) => c.url.includes('by-contact'))
    expect(contactCall?.init.params.query).toEqual({ returned: false })
    expect(result.loansByRentalObject.get('GARAGE')?.map((l) => l.id)).toEqual([
      'L2',
    ])
    expect(result.contactLookupFailed).toBe(false)
  })

  it('looks up by contact alone when the contact has no leases', async () => {
    responses = { 'by-contact': [loan('L1', 'GARAGE')] }

    const result = await fetchTenantKeyLoans(CONTACT, {
      activeCodes: [],
      endedCodes: [],
    })

    expect(calls).toHaveLength(1)
    expect([...result.loansByRentalObject.keys()]).toEqual(['GARAGE'])
  })

  it('reports failed objects and still returns the others', async () => {
    responses = { 'NEW-APT': [loan('L1', 'NEW-APT')], 'OLD-APT': null }

    const result = await fetchTenantKeyLoans(CONTACT, {
      activeCodes: ['NEW-APT'],
      endedCodes: ['OLD-APT'],
    })

    expect(result.failedCodes).toEqual(['OLD-APT'])
    expect(result.loansByRentalObject.get('NEW-APT')).toHaveLength(1)
  })

  it('reports a failed contact lookup and still returns the objects', async () => {
    responses = { 'OLD-APT': [loan('L1', 'OLD-APT')], 'by-contact': null }

    const result = await fetchTenantKeyLoans(CONTACT, {
      activeCodes: [],
      endedCodes: ['OLD-APT'],
    })

    expect(result.contactLookupFailed).toBe(true)
    expect(result.loansByRentalObject.get('OLD-APT')).toHaveLength(1)
  })

  it('throws when every lookup fails', async () => {
    responses = { 'OLD-APT': null, 'by-contact': null }

    await expect(
      fetchTenantKeyLoans(CONTACT, { activeCodes: [], endedCodes: ['OLD-APT'] })
    ).rejects.toThrow('failed for all 2 lookups')
  })
})
