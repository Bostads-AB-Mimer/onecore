import type { ReactNode } from 'react'
import { ChevronRight, MapPin, TriangleAlert, User } from 'lucide-react'

import type { RentRowLeaseGroup } from '@/entities/lease/lib/groupRentRowsByLease'
import {
  type RentRowPeriodState,
  rentRowPeriodState,
  todayInStockholm,
} from '@/entities/lease/lib/rentRowPeriodState'
import { isSameDateRentRow } from '@/entities/lease/lib/sameDateRentRow'
import { LeaseStatus } from '@/entities/lease/lib/status'

import type { LeaseRentRow } from '@/services/api/core/leaseRentRowService'

import { cn } from '@/shared/lib/utils'
import { Badge } from '@/shared/ui/Badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/ui/Table'

import { formatVat } from '../lib/formatVat'
import { rentRowClassName } from '../lib/rentRowClassName'
import { HomeInsuranceEndDateCell } from './HomeInsuranceEndDateCell'
import { RentalObjectCategoryIcon } from './RentalObjectCategoryIcon'

const amountFormat = new Intl.NumberFormat('sv-SE', {
  style: 'currency',
  currency: 'SEK',
  maximumFractionDigits: 2,
})

// Where each row stands today. Text and background differ in lightness, so
// the state reads without colour too.
const PERIOD_STATE: Record<
  RentRowPeriodState,
  { label: string; className: string }
> = {
  ongoing: {
    label: 'Pågår',
    className: 'border-green-200 bg-green-50 text-green-700',
  },
  ended: {
    label: 'Avslutad',
    className: 'border-stone-200 bg-stone-100 text-stone-600',
  },
  upcoming: {
    label: 'Kommande',
    className: 'border-teal-200 bg-teal-50 text-teal-800',
  },
  sameDate: {
    label: 'Fr.o.m. = T.o.m.',
    className: 'border-amber-200 bg-amber-100 text-amber-800',
  },
}

// The same colours as the lease status badges elsewhere in the app
const STATUS_BADGE_CLASS: Record<number, string> = {
  [LeaseStatus.Current]: 'bg-green-50 text-green-700 border-green-200',
  // Teal, not blue, so it is not mistaken for the home insurance badge
  [LeaseStatus.Upcoming]: 'bg-teal-50 text-teal-700 border-teal-200',
  [LeaseStatus.AboutToEnd]: 'bg-yellow-50 text-yellow-700 border-yellow-200',
  [LeaseStatus.Ended]: 'bg-red-50 text-red-700 border-red-200',
  [LeaseStatus.PreliminaryTerminated]:
    'bg-orange-50 text-orange-700 border-orange-200',
  [LeaseStatus.PendingSignature]:
    'bg-purple-50 text-purple-700 border-purple-200',
  [LeaseStatus.NotSent]: 'bg-gray-50 text-gray-700 border-gray-200',
}

type LeaseRentRowCardProps = {
  group: RentRowLeaseGroup
  statusLabel: string
  expanded: boolean
  onToggle: () => void
  /** Opens a lease or contact on its own (the same as Enter in the search) */
  onOpen: (leaseIdOrContactCode: string) => void
  /** What to show after a row's T.o.m., such as the button that changes it */
  renderRowAction?: (row: LeaseRentRow) => ReactNode
}

/** One lease: a heading with its contacts and monthly total, then its rows. */
export function LeaseRentRowCard({
  group,
  statusLabel,
  expanded,
  onToggle,
  onOpen,
  renderRowAction,
}: LeaseRentRowCardProps) {
  // Every row of a lease carries the same lease and contact fields
  const [first] = group.rows
  const tableId = `rows-${group.leaseId}`
  const today = todayInStockholm()
  const hasHomeInsurance = group.rows.some((row) => row.isHomeInsurance)
  const hasSameDate = group.rows.some(isSameDateRentRow)

  return (
    // A clear border, and a dark one with a light tone under the pointer, so
    // each card stands out from the page and from its neighbours
    <section className="group overflow-hidden rounded-xl border border-stone-300 bg-card transition-colors hover:border-stone-600 hover:ring-1 hover:ring-stone-600">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 transition-colors group-hover:bg-stone-50">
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
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              className="text-base font-bold tabular-nums hover:underline"
              onClick={() => onOpen(group.leaseId)}
              title="Visa bara det här kontraktet"
            >
              {group.leaseId}
            </button>
            <Badge
              variant="outline"
              className={cn(
                'whitespace-nowrap',
                STATUS_BADGE_CLASS[group.leaseStatus]
              )}
            >
              {statusLabel}
            </Badge>
            {hasHomeInsurance && (
              <Badge
                variant="outline"
                // Länsförsäkringar blue (#005AA0), the insurer's own colour
                className="whitespace-nowrap border-[#005AA0] bg-[#005AA0] font-medium text-white"
              >
                Hemförsäkring
              </Badge>
            )}
            {hasSameDate && (
              <Badge
                variant="outline"
                className="gap-1 whitespace-nowrap border-amber-200 bg-amber-50 font-medium text-amber-800"
              >
                <TriangleAlert className="h-3 w-3" aria-hidden="true" />
                Fr.o.m. = T.o.m.
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-foreground/80">
            <span className="inline-flex flex-wrap items-center gap-1.5">
              <User
                className="h-4 w-4 flex-none text-muted-foreground"
                aria-hidden="true"
              />
              {first.contactNames.length > 0 && (
                <span>{first.contactNames.join(', ')}</span>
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
              {first.nationalIds.length > 0 && (
                <span className="rounded-md border px-2 py-0.5 font-mono text-xs">
                  {first.nationalIds.join(', ')}
                </span>
              )}
            </span>
            {first.address && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin
                  className="h-4 w-4 flex-none text-muted-foreground"
                  aria-hidden="true"
                />
                {first.address}
              </span>
            )}
          </div>
        </div>
        <span className="ml-auto whitespace-nowrap text-base font-bold tabular-nums">
          {amountFormat.format(group.monthlyTotal)}/mån
        </span>
      </header>

      {expanded && (
        <div id={tableId} className="overflow-x-auto border-t">
          <Table>
            <TableHeader className="bg-muted/40">
              <TableRow>
                <TableHead className="w-28 pl-[4.5rem] text-xs">
                  Artikel
                </TableHead>
                <TableHead className="text-xs">Avitext</TableHead>
                <TableHead className="w-[26rem] text-xs">Period</TableHead>
                <TableHead className="w-20 text-right text-xs">Moms</TableHead>
                <TableHead className="w-36 pr-5 text-right text-xs">
                  Belopp/mån
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {group.rows.map((row) => {
                const state = PERIOD_STATE[rentRowPeriodState(row, today)]
                return (
                  <TableRow key={row.rowId} className={rentRowClassName(row)}>
                    <TableCell className="whitespace-nowrap pl-[4.5rem] font-semibold text-foreground/80">
                      {row.articleCode ?? '-'}
                    </TableCell>
                    <TableCell>{row.label}</TableCell>
                    <TableCell className="whitespace-nowrap tabular-nums">
                      <span className="inline-flex items-center gap-2">
                        <span>{row.from ?? '-'}</span>
                        <span
                          className="text-muted-foreground"
                          aria-label="till"
                        >
                          →
                        </span>
                        <HomeInsuranceEndDateCell
                          row={row}
                          badge={
                            <Badge
                              variant="outline"
                              className={cn(
                                'whitespace-nowrap rounded-full font-medium',
                                state.className
                              )}
                            >
                              {state.label}
                            </Badge>
                          }
                          action={renderRowAction?.(row)}
                        />
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {formatVat(row.vat)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap pr-5 text-right tabular-nums">
                      {amountFormat.format(row.amount)}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  )
}
