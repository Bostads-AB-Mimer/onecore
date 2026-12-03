import { useQuery } from '@tanstack/react-query'

import { GET } from '@/services/api/core/baseApi'

import {
  groupLoansByRentalObject,
  type KeyLoanTargets,
  type KeyLoanWithDetails,
} from '../lib/tenantKeyLoans'

export interface TenantKeyLoansResult {
  loansByRentalObject: Map<string, KeyLoanWithDetails[]>
  /** Rental objects whose loans could not be fetched; the rest are still shown. */
  failedCodes: string[]
}

async function fetchLoansForObject(
  rentalObjectCode: string,
  contactCode: string,
  onlyUnreturned: boolean
): Promise<KeyLoanWithDetails[]> {
  const { data, error, response } = await GET(
    '/key-loans/by-rental-object/{rentalObjectCode}',
    {
      params: {
        path: { rentalObjectCode },
        query: {
          contact: contactCode,
          ...(onlyUnreturned ? { returned: false } : {}),
        },
      },
    }
  )
  if (error) {
    throw new Error(
      `key-loans by-rental-object ${rentalObjectCode} failed: ${response.status}`
    )
  }
  return data?.content ?? []
}

async function fetchTenantKeyLoans(
  contactCode: string,
  {
    activeCodes,
    endedCodes,
  }: Pick<KeyLoanTargets, 'activeCodes' | 'endedCodes'>
): Promise<TenantKeyLoansResult> {
  if (activeCodes.length === 0) {
    // No active lease: list every loan registered on the contact in one call.
    // Rows are paired with ended leases by the loans' key objects.
    const { data, error, response } = await GET(
      '/key-loans/by-contact/{contact}/with-keys',
      { params: { path: { contact: contactCode } } }
    )
    if (error) {
      throw new Error(`key-loans by-contact failed: ${response.status}`)
    }
    return {
      loansByRentalObject: groupLoansByRentalObject(data?.content ?? []),
      failedCodes: [],
    }
  }

  const requests = [
    ...activeCodes.map((code) => ({ code, onlyUnreturned: false })),
    // After a lease ends, only keys the tenant still has are relevant
    ...endedCodes.map((code) => ({ code, onlyUnreturned: true })),
  ]
  // allSettled: one failing object must not hide the loans of the others
  const results = await Promise.allSettled(
    requests.map(({ code, onlyUnreturned }) =>
      fetchLoansForObject(code, contactCode, onlyUnreturned)
    )
  )

  const loansByRentalObject = new Map<string, KeyLoanWithDetails[]>()
  const failedCodes: string[] = []
  results.forEach((result, i) => {
    const { code } = requests[i]
    if (result.status === 'fulfilled')
      loansByRentalObject.set(code, result.value)
    else failedCodes.push(code)
  })

  if (failedCodes.length === requests.length) {
    throw new Error(
      `key-loans lookup failed for all ${requests.length} rental objects`
    )
  }
  return { loansByRentalObject, failedCodes }
}

export function useTenantKeyLoans(
  contactCode: string,
  targets: Pick<KeyLoanTargets, 'activeCodes' | 'endedCodes'>
) {
  return useQuery({
    queryKey: [
      'tenant-key-loans',
      contactCode,
      targets.activeCodes,
      targets.endedCodes,
    ],
    queryFn: () => fetchTenantKeyLoans(contactCode, targets),
    enabled: !!contactCode,
  })
}
