import { Pencil } from 'lucide-react'

import { LeaseStatus } from '@/entities/lease'
import { HOME_INSURANCE_WRITE_ROLE, RequireRole } from '@/entities/user'

import type { LeaseRentRow } from '@/services/api/core/leaseRentRowService'

import { Button } from '@/shared/ui/Button'

import { canEndHomeInsuranceRow } from '../lib/canEndHomeInsuranceRow'
import { EndHomeInsuranceDialog } from './EndHomeInsuranceDialog'

/**
 * The button on an Avtalsrader row that cancels the home insurance or changes
 * its T.o.m., with the same dialog and checks as on the lease. Only for staff
 * with the home-insurance:write role.
 */
export function RentRowHomeInsuranceAction({ row }: { row: LeaseRentRow }) {
  if (!canEndHomeInsuranceRow(row)) return null

  return (
    <RequireRole roles={[HOME_INSURANCE_WRITE_ROLE]}>
      <EndHomeInsuranceDialog
        leaseId={row.leaseId}
        row={{
          rowId: row.rowId,
          monthlyAmount: row.amount,
          from: row.from ?? undefined,
          to: row.to ?? undefined,
        }}
        isUpcomingLease={row.leaseStatus === LeaseStatus.Upcoming}
        trigger={
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2"
            aria-label={`Säg upp eller ändra hemförsäkringen på ${row.leaseId}`}
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        }
      />
    </RequireRole>
  )
}
