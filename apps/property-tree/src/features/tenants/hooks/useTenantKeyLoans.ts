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
  /** The by-contact lookup for loans outside the leases failed; the rest are still shown. */
  contactLookupFailed: boolean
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

async function fetchUnreturnedLoansForContact(
  contactCode: string
): Promise<KeyLoanWithDetails[]> {
  const { data, error, response } = await GET(
    '/key-loans/by-contact/{contact}/with-keys',
    { params: { path: { contact: contactCode }, query: { returned: false } } }
  )
  if (error) {
    throw new Error(`key-loans by-contact failed: ${response.status}`)
  }
  return data?.content ?? []
}

export async function fetchTenantKeyLoans(
  contactCode: string,
  {
    activeCodes,
    endedCodes,
  }: Pick<KeyLoanTargets, 'activeCodes' | 'endedCodes'>
): Promise<TenantKeyLoansResult> {
  // Per rental object, because that lookup matches the contact as contact or
  // contact2 (co-tenant); by-contact only matches contact
  const requests = [
    ...activeCodes.map((code) => ({ code, onlyUnreturned: false })),
    // After a lease ends, only keys the tenant still has are relevant
    ...endedCodes.map((code) => ({ code, onlyUnreturned: true })),
  ]
  // Without an active lease, also list the contact's unreturned loans on objects
  // they have no lease for (e.g. a garage key handed out without a contract)
  const includeContactLookup = activeCodes.length === 0

  // allSettled: one failing lookup must not hide the loans of the others
  const [objectResults, contactResult] = await Promise.all([
    Promise.allSettled(
      requests.map(({ code, onlyUnreturned }) =>
        fetchLoansForObject(code, contactCode, onlyUnreturned)
      )
    ),
    includeContactLookup
      ? Promise.allSettled([fetchUnreturnedLoansForContact(contactCode)])
      : Promise.resolve([]),
  ])

  const loansByRentalObject = new Map<string, KeyLoanWithDetails[]>()
  const failedCodes: string[] = []
  objectResults.forEach((result, i) => {
    const { code } = requests[i]
    if (result.status === 'fulfilled')
      loansByRentalObject.set(code, result.value)
    else failedCodes.push(code)
  })

  const [contactLookup] = contactResult
  const contactLookupFailed = contactLookup?.status === 'rejected'
  if (contactLookup?.status === 'fulfilled') {
    // A loan found by both lookups is shown once: buildKeyLoanRows dedupes by id
    for (const [code, loans] of groupLoansByRentalObject(contactLookup.value)) {
      loansByRentalObject.set(code, [
        ...(loansByRentalObject.get(code) ?? []),
        ...loans,
      ])
    }
  }

  const lookupCount = requests.length + contactResult.length
  if (
    lookupCount > 0 &&
    failedCodes.length + Number(contactLookupFailed) === lookupCount
  ) {
    throw new Error(`key-loans lookup failed for all ${lookupCount} lookups`)
  }
  return { loansByRentalObject, failedCodes, contactLookupFailed }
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
    // or the window regains focus, instead of using the app's 5-minute staleTime.
    // Also retries failed lookups. Batching the lookups is MIM-2349.
    staleTime: 0,
  })
}
