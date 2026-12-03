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

/** Group loans from the by-contact lookup by the rental object of their first key. */
export function groupLoansByRentalObject(
  loans: KeyLoanWithDetails[]
): Map<string, KeyLoanWithDetails[]> {
  const byRentalObject = new Map<string, KeyLoanWithDetails[]>()
  for (const loan of loans) {
    const code = getLoanRentalObjects(loan)[0] ?? 'unknown'
    const existing = byRentalObject.get(code) ?? []
    existing.push(loan)
    byRentalObject.set(code, existing)
  }
  return byRentalObject
}

/**
 * The tenant's lease has ended but they picked up these keys and still have them.
 * A loan that was never picked up is not keys in the tenant's hands.
 */
export function isUnreturnedLoanOnEndedLease(
  loan: KeyLoanWithDetails,
  lease: Lease | undefined
): boolean {
  return !!lease && isEndedLease(lease) && !!loan.pickedUpAt && !loan.returnedAt
}

/**
 * One row per loan, plus an empty row for each active lease without loans.
 * Ended leases only get rows for loans, so a returned-and-done lease stays hidden.
 */
export function buildKeyLoanRows(
  loansByRentalObject: Map<string, KeyLoanWithDetails[]>,
  targets: Pick<KeyLoanTargets, 'activeLeases' | 'endedLeases'>
): KeyLoanTableRow[] {
  const leaseByRentalObject = new Map<string, Lease>()
  // Active leases are set last so they win over an ended lease on the same object
  for (const l of [...targets.endedLeases, ...targets.activeLeases]) {
    leaseByRentalObject.set(l.rentalPropertyId, l)
  }

  // A loan with keys for several fetched objects comes back once per object:
  // keep one row, paired with an active lease when one of its objects has one
  const loanRows = new Map<string, KeyLoanTableRow & { kind: 'loan' }>()
  for (const [rentalObjectCode, loans] of loansByRentalObject) {
    const lease = leaseByRentalObject.get(rentalObjectCode)
    for (const loan of loans) {
      const existing = loanRows.get(loan.id)
      const existingIsActive =
        !!existing?.lease && !isEndedLease(existing.lease)
      if (!existing || (!existingIsActive && lease && !isEndedLease(lease))) {
        loanRows.set(loan.id, { kind: 'loan', loan, lease })
      }
    }
  }

  const rows: KeyLoanTableRow[] = [...loanRows.values()]

  const seenActiveCodes = new Set<string>()
  for (const lease of targets.activeLeases) {
    const code = lease.rentalPropertyId
    if (!loansByRentalObject.get(code)?.length && !seenActiveCodes.has(code)) {
      rows.push({ kind: 'no-loan', lease })
    }
    seenActiveCodes.add(code)
  }

  return rows
}
