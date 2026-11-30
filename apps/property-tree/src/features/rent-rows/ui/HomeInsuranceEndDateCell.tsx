import type { ReactNode } from 'react'

import type { LeaseRentRow } from '@/services/api/core/leaseRentRowService'

interface HomeInsuranceEndDateCellProps {
  row: LeaseRentRow
  /** Shown after the date */
  badge?: ReactNode
  /** Shown last, such as the page's button that changes T.o.m. */
  action?: ReactNode
}

/** T.o.m. as text, "Tillsvidare" when open-ended, then the badge and action. */
export function HomeInsuranceEndDateCell({
  row,
  badge,
  action,
}: HomeInsuranceEndDateCellProps) {
  return (
    <span className="inline-flex items-center gap-2">
      {row.to === null ? (
        <span className="italic text-muted-foreground">Tillsvidare</span>
      ) : (
        <span>{row.to}</span>
      )}
      {badge}
      {action}
    </span>
  )
}
