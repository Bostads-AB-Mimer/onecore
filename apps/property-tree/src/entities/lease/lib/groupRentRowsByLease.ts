import type { LeaseRentRow } from '@/services/api/core/leaseRentRowService'

export type RentRowLeaseGroup = {
  leaseId: string
  leaseStatus: LeaseRentRow['leaseStatus']
  rows: LeaseRentRow[]
  // Sum of the rows' monthly amounts
  monthlyTotal: number
}

/**
 * Splits rent rows into one group per lease, in the order the leases first
 * appear, so a contact's rows can be shown lease by lease.
 */
export const groupRentRowsByLease = (
  rows: LeaseRentRow[]
): RentRowLeaseGroup[] => {
  const groups = new Map<string, RentRowLeaseGroup>()
  for (const row of rows) {
    const group = groups.get(row.leaseId)
    if (group) {
      group.rows.push(row)
      group.monthlyTotal += row.amount
    } else {
      groups.set(row.leaseId, {
        leaseId: row.leaseId,
        leaseStatus: row.leaseStatus,
        rows: [row],
        monthlyTotal: row.amount,
      })
    }
  }
  return [...groups.values()]
}

// Bostad, Bilplats, Lokal, Övrigt: the order a contact's leases are shown in
const CATEGORY_ORDER: Record<LeaseRentRow['rentalObjectCategory'], number> = {
  residence: 0,
  parking: 1,
  commercial: 2,
  other: 3,
}

/**
 * Orders lease groups by the kind of rental object, residence first. Leases
 * of the same kind keep their order.
 */
export const sortLeaseGroupsByCategory = (
  groups: RentRowLeaseGroup[]
): RentRowLeaseGroup[] =>
  [...groups].sort(
    (a, b) =>
      CATEGORY_ORDER[a.rows[0].rentalObjectCategory] -
      CATEGORY_ORDER[b.rows[0].rentalObjectCategory]
  )
