import { useQuery } from '@tanstack/react-query'

import { GET } from '@/services/api/core/baseApi'

import {
  groupLoansByRentalObject,
  type KeyLoanTargets,
  type KeyLoanWithDetails,
} from '../lib/tenantKeyLoans'

async function fetchLoansForObject(
  rentalObjectCode: string,
  contactCode: string,
  onlyUnreturned: boolean
): Promise<KeyLoanWithDetails[]> {
  const { data, error } = await GET(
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
  if (error) throw new Error('Kunde inte hämta nyckellån')
  return data?.content ?? []
}

async function fetchTenantKeyLoans(
  contactCode: string,
  {
    activeCodes,
    endedCodes,
  }: Pick<KeyLoanTargets, 'activeCodes' | 'endedCodes'>
): Promise<Map<string, KeyLoanWithDetails[]>> {
  if (activeCodes.length === 0 && endedCodes.length === 0) {
    // No leases to go by: fall back to every loan registered on the contact
    const { data, error } = await GET(
      '/key-loans/by-contact/{contact}/with-keys',
      { params: { path: { contact: contactCode } } }
    )
    if (error) throw new Error('Kunde inte hämta nyckellån')
    return groupLoansByRentalObject(data?.content ?? [])
  }

  const requests = [
    ...activeCodes.map((code) => ({ code, onlyUnreturned: false })),
    // After a lease ends, only keys the tenant still has are relevant
    ...endedCodes.map((code) => ({ code, onlyUnreturned: true })),
  ]
  const results = await Promise.all(
    requests.map(async ({ code, onlyUnreturned }) => {
      const loans = await fetchLoansForObject(code, contactCode, onlyUnreturned)
      return [code, loans] as const
    })
  )
  return new Map(results)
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
