import { isSameDateRentRow } from '@/entities/lease/lib/sameDateRentRow'

import type { LeaseRentRow } from '@/services/api/core/leaseRentRowService'

// Same Fr.o.m. and T.o.m.: amber, also on home insurance. Other home
// insurance rows: light blue.
export const rentRowClassName = (row: LeaseRentRow) =>
  isSameDateRentRow(row)
    ? 'bg-amber-50 hover:bg-amber-100'
    : row.isHomeInsurance
      ? 'bg-blue-50 hover:bg-blue-100'
      : undefined
