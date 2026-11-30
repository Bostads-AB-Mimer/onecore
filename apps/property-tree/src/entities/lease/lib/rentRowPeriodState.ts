import type { LeaseRentRow } from '@/services/api/core/leaseRentRowService'

import { isSameDateRentRow } from './sameDateRentRow'

/** Where a rent row's period stands on a given day. */
export type RentRowPeriodState = 'sameDate' | 'ended' | 'upcoming' | 'ongoing'

/**
 * Same date wins, as it is a fault to fix whenever it falls. A row without
 * T.o.m. never ends; one without Fr.o.m. has always started. Dates are
 * yyyy-mm-dd, so they compare correctly as text.
 */
export const rentRowPeriodState = (
  row: Pick<LeaseRentRow, 'from' | 'to'>,
  today: string
): RentRowPeriodState => {
  if (isSameDateRentRow(row)) return 'sameDate'
  if (row.to !== null && row.to < today) return 'ended'
  if (row.from !== null && row.from > today) return 'upcoming'
  return 'ongoing'
}

/** Today as yyyy-mm-dd in Swedish time, whatever the browser's time zone. */
export const todayInStockholm = (now = new Date()) =>
  now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
