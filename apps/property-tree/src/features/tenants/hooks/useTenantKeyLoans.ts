import { useQuery } from '@tanstack/react-query'

import { GET } from '@/services/api/core/baseApi'

import type { KeyLoanTargets, KeyLoanWithDetails } from '../lib/tenantKeyLoans'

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
  // Always look up per rental object, also without an active lease: that lookup
  // matches the contact as contact or contact2 (co-tenant), by-contact does not
  const requests = [
    ...activeCodes.map((code) => ({ code, onlyUnreturned: false })),
    // After a lease ends, only keys the tenant still has are relevant
    ...endedCodes.map((code) => ({ code, onlyUnreturned: true })),
  ]
  if (requests.length === 0) {
    return { loansByRentalObject: new Map(), failedCodes: [] }
  }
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
  targets: Pick<KeyLoanTargets, 'activeCodes' | 'endedCodes'>,
  isLoadingLeases: boolean
) {
  return useQuery({
    queryKey: [
      'tenant-key-loans',
      contactCode,
      targets.activeCodes,
      targets.endedCodes,
    ],
    queryFn: () => fetchTenantKeyLoans(contactCode, targets),
    // The targets come from the leases: fetching before they load would ask for nothing
    enabled: !!contactCode && !isLoadingLeases,
    // Returns are registered in the keys portal, so refetch whenever the tab is shown
    // instead of using the app's 5-minute staleTime. Also retries failed objects.
    staleTime: 0,
  })
}
