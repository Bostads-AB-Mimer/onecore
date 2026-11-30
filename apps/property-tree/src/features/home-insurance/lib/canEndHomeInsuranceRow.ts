import { LeaseStatus } from '@/entities/lease/lib/status'

import type { LeaseRentRow } from '@/services/api/core/leaseRentRowService'

/**
 * Whether staff may end or change a rent row as home insurance: a home
 * insurance row that bills (a negative amount pays money back and is never the
 * insurance) on a lease that has not ended. The server checks the row again.
 */
export const canEndHomeInsuranceRow = (
  row: Pick<LeaseRentRow, 'isHomeInsurance' | 'amount' | 'leaseStatus'>
) =>
  row.isHomeInsurance &&
  row.amount >= 0 &&
  row.leaseStatus !== LeaseStatus.Ended
