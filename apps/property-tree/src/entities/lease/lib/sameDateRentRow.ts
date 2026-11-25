import type { LeaseRentRow } from '@/services/api/core/leaseRentRowService'

/**
 * True when a rent row starts and ends on the same day. Same rule as the
 * list's sameDate filter in leasing: a row without T.o.m. never matches.
 */
export const isSameDateRentRow = (row: Pick<LeaseRentRow, 'from' | 'to'>) =>
  row.to !== null && row.from === row.to
