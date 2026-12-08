// Direct path: the entity barrel pulls in UI that reads runtime env, which breaks unit tests
import { LeaseStatus } from '@/entities/lease/lib/status'

import type { components } from '@/services/api/core/generated/api-types'
import type { Lease } from '@/services/api/core/leaseService'

export type KeyLoanWithDetails = components['schemas']['KeyLoanWithDetails']

export type KeyLoanTableRow =
  | { kind: 'loan'; loan: KeyLoanWithDetails; lease?: Lease }
  | { kind: 'no-loan'; lease: Lease }

export interface KeyLoanTargets {
  /** Leases still in force; all their loans are shown, returned ones too. */
  activeLeases: Lease[]
  /** Ended leases on other objects; only their unreturned loans are shown. */
  endedLeases: Lease[]
  activeCodes: string[]
  endedCodes: string[]
}

// The API returns lease status as a number or as a string enum depending on the endpoint
export function isEndedLease(lease: Lease): boolean {
  return Number(lease.status) === LeaseStatus.Ended || lease.status === 'Ended'
}

// A subtenant must not see the key loans of the first-hand lease they sublet
function isSubletForContact(lease: Lease, contactCode: string): boolean {
  return (
    lease.subletContactId === contactCode &&
    !lease.tenantContactIds?.includes(contactCode)
  )
}

const uniqueCodes = (leases: Lease[]) => [
  ...new Set(leases.map((l) => l.rentalPropertyId)),
]

/**
 * Split the contact's leases into the rental objects to fetch key loans for.
 * Keys are often kept after a lease ends, so ended leases are included too.
 * An object that also has an active lease is only fetched once, as active.
 */
export function getKeyLoanTargets(
  leases: Lease[] | undefined,
  contactCode: string
): KeyLoanTargets {
  const own = (leases ?? []).filter((l) => !isSubletForContact(l, contactCode))
  const activeLeases = own.filter((l) => !isEndedLease(l))
  const activeCodes = uniqueCodes(activeLeases)
  const activeCodeSet = new Set(activeCodes)
  const endedLeases = own.filter(
    (l) => isEndedLease(l) && !activeCodeSet.has(l.rentalPropertyId)
  )

  return {
    activeLeases,
    endedLeases,
    activeCodes,
    endedCodes: uniqueCodes(endedLeases),
  }
}

export function getLoanRentalObjects(loan: KeyLoanWithDetails): string[] {
  const codes = new Set<string>()
  for (const key of loan.keysArray) {
    if (key.rentalObjectCode) codes.add(key.rentalObjectCode)
  }
  return [...codes]
}

/**
 * The rental objects to show for a loan row. A loan with only tags (key cards)
 * has no key objects, so it falls back to the object it was fetched for.
 */
export function getLoanRowRentalObjects(
  loan: KeyLoanWithDetails,
  lease: Lease | undefined
): string[] {
  const codes = getLoanRentalObjects(loan)
  if (codes.length > 0) return codes
  return lease ? [lease.rentalPropertyId] : []
}

/**
 * Group loans from the by-contact lookup under every rental object of their keys,
 * so each can be paired with a lease. buildKeyLoanRows shows each loan once.
 */
export function groupLoansByRentalObject(
  loans: KeyLoanWithDetails[]
): Map<string, KeyLoanWithDetails[]> {
  const byRentalObject = new Map<string, KeyLoanWithDetails[]>()
  for (const loan of loans) {
    const codes = getLoanRentalObjects(loan)
    // 'unknown' groups loans without keys (e.g. tags only) that have no object
    for (const code of codes.length > 0 ? codes : ['unknown']) {
      const existing = byRentalObject.get(code) ?? []
      existing.push(loan)
      byRentalObject.set(code, existing)
    }
  }
  return byRentalObject
}

// Picked up and not returned. A loan that was never picked up is not keys in
// the tenant's hands.
function isHeldLoan(loan: KeyLoanWithDetails): boolean {
  return !!loan.pickedUpAt && !loan.returnedAt
}

/**
 * The tenant's lease has ended but they picked up these keys and still have them.
 */
export function isUnreturnedLoanOnEndedLease(
  loan: KeyLoanWithDetails,
  lease: Lease | undefined
): boolean {
  return !!lease && isEndedLease(lease) && isHeldLoan(loan)
}

// Which lease a loan row is paired with when it has keys for several objects
const leaseRank = (lease: Lease | undefined) =>
  !lease ? 0 : isEndedLease(lease) ? 1 : 2

/**
 * One row per loan, plus an empty row for each active lease without loans.
 * On an ended lease, or on an object without a lease, only keys the tenant
 * picked up and still holds are listed, so a returned-and-done lease stays
 * hidden. Objects in `failedCodes` could not
 * be fetched and get no "no loans" row, since their loans are unknown.
 */
export function buildKeyLoanRows(
  loansByRentalObject: Map<string, KeyLoanWithDetails[]>,
  targets: Pick<KeyLoanTargets, 'activeLeases' | 'endedLeases'>,
  failedCodes: string[] = []
): KeyLoanTableRow[] {
  const leaseByRentalObject = new Map<string, Lease>()
  // Active leases are set last so they win over an ended lease on the same object
  for (const l of [...targets.endedLeases, ...targets.activeLeases]) {
    leaseByRentalObject.set(l.rentalPropertyId, l)
  }

  // A loan with keys for several objects comes back once per object: keep one
  // row, paired with an active lease over an ended one over none
  const loanRows = new Map<string, KeyLoanTableRow & { kind: 'loan' }>()
  for (const [rentalObjectCode, loans] of loansByRentalObject) {
    const lease = leaseByRentalObject.get(rentalObjectCode)
    for (const loan of loans) {
      const existing = loanRows.get(loan.id)
      if (!existing || leaseRank(lease) > leaseRank(existing.lease)) {
        loanRows.set(loan.id, { kind: 'loan', loan, lease })
      }
    }
  }

  // returned=false still includes never-collected loans, which are not keys the tenant holds
  const rows: KeyLoanTableRow[] = [...loanRows.values()].filter(
    ({ loan, lease }) => (lease && !isEndedLease(lease)) || isHeldLoan(loan)
  )

  const skipCodes = new Set(failedCodes)
  for (const lease of targets.activeLeases) {
    const code = lease.rentalPropertyId
    if (!loansByRentalObject.get(code)?.length && !skipCodes.has(code)) {
      rows.push({ kind: 'no-loan', lease })
    }
    skipCodes.add(code)
  }

  return rows
}
