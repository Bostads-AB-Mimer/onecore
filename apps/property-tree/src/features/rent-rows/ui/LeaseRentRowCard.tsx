import { ChevronRight } from 'lucide-react'

import type { RentRowLeaseGroup } from '@/entities/lease/lib/groupRentRowsByLease'
import { isSameDateRentRow } from '@/entities/lease/lib/sameDateRentRow'

import type { LeaseRentRow } from '@/services/api/core/leaseRentRowService'

import { cn } from '@/shared/lib/utils'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/ui/Table'

import { HomeInsuranceEndDateCell } from './HomeInsuranceEndDateCell'
import { RentalObjectCategoryIcon } from './RentalObjectCategoryIcon'

const amountFormat = new Intl.NumberFormat('sv-SE', {
  style: 'currency',
  currency: 'SEK',
  maximumFractionDigits: 2,
})

/** The HF tag that marks a home insurance row. */
export const HomeInsuranceTag = () => (
  <span className="rounded bg-blue-100 px-1.5 py-0.5 text-xs font-semibold text-blue-800">
    HF
  </span>
)

// Same Fr.o.m. and T.o.m.: amber, also on home insurance. Other home
// insurance rows: light blue.
const rowClassName = (row: LeaseRentRow) =>
  isSameDateRentRow(row)
    ? 'bg-amber-50 hover:bg-amber-100'
    : row.isHomeInsurance
      ? 'bg-blue-50 hover:bg-blue-100'
      : undefined

type LeaseRentRowCardProps = {
  group: RentRowLeaseGroup
  statusLabel: string
  expanded: boolean
  onToggle: () => void
  /** Opens a lease or contact on its own (the same as Enter in the search) */
  onOpen: (leaseIdOrContactCode: string) => void
}

/** One lease: a heading with its contacts and monthly total, then its rows. */
export function LeaseRentRowCard({
  group,
  statusLabel,
  expanded,
  onToggle,
  onOpen,
}: LeaseRentRowCardProps) {
  // Every row of a lease carries the same lease and contact fields
  const [first] = group.rows
  const tableId = `rows-${group.leaseId}`

  return (
    <section className="overflow-hidden rounded-xl border bg-card">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-controls={tableId}
          aria-label={`${expanded ? 'Dölj' : 'Visa'} raderna för ${group.leaseId}`}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
        >
          <ChevronRight
            className={cn(
              'h-4 w-4 transition-transform',
              expanded && 'rotate-90'
            )}
            aria-hidden="true"
          />
        </button>
        <RentalObjectCategoryIcon category={first.rentalObjectCategory} />
        <button
          type="button"
          className="text-base font-semibold text-primary hover:underline"
          onClick={() => onOpen(group.leaseId)}
          title="Visa bara det här kontraktet"
        >
          {group.leaseId}
        </button>
        <span className="text-sm text-muted-foreground">{statusLabel}</span>
        <span className="text-sm text-muted-foreground">
          {first.contactNames.length > 0 && (
            <>{first.contactNames.join(', ')} · </>
          )}
          {first.contactCodes.map((code, index) => (
            <span key={code}>
              {index > 0 && ', '}
              <button
                type="button"
                className="text-primary hover:underline"
                onClick={() => onOpen(code)}
                title="Visa alla kontaktens avtalsrader"
              >
                {code}
              </button>
            </span>
          ))}
          {first.address && <> · {first.address}</>}
        </span>
        {first.nationalIds.length > 0 && (
          <span className="rounded-md border px-2 py-0.5 font-mono text-xs">
            {first.nationalIds.join(', ')}
          </span>
        )}
        <span className="ml-auto text-base font-bold tabular-nums">
          {amountFormat.format(group.monthlyTotal)}/mån
        </span>
      </header>

      {expanded && (
        <div id={tableId} className="overflow-x-auto border-t">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-28">Artikel</TableHead>
                <TableHead>Avitext</TableHead>
                <TableHead className="w-32 text-right">Belopp</TableHead>
                <TableHead className="w-36">Fr.o.m.</TableHead>
                <TableHead className="w-56">T.o.m.</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {group.rows.map((row) => (
                <TableRow key={row.rowId} className={rowClassName(row)}>
                  <TableCell className="whitespace-nowrap">
                    {row.articleCode ?? '-'}
                  </TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-2">
                      {row.isHomeInsurance && <HomeInsuranceTag />}
                      {row.label}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">
                    {amountFormat.format(row.amount)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    {row.from ?? '-'}
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    <HomeInsuranceEndDateCell row={row} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  )
}
