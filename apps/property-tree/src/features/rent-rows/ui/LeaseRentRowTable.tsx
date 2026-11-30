import type { ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'

import type {
  LeaseRentRow,
  LeaseRentRowSort,
  LeaseRentRowSortDir,
} from '@/services/api/core/leaseRentRowService'

import { cn } from '@/shared/lib/utils'

import { formatVat } from '../lib/formatVat'
import { rentRowClassName } from '../lib/rentRowClassName'
import { HomeInsuranceEndDateCell } from './HomeInsuranceEndDateCell'

const amountFormat = new Intl.NumberFormat('sv-SE', {
  style: 'currency',
  currency: 'SEK',
  maximumFractionDigits: 2,
})

type Column = {
  label: string
  /** Leasing sorts on this column; null when it can't (names come from core) */
  sort: LeaseRentRowSort | null
  className?: string
}

// The Excel export's columns without the row id: the rent row first, then
// the lease's contacts, status and address. Body cells follow this order.
const COLUMNS: Column[] = [
  { label: 'Kontraktsnummer', sort: 'leaseId' },
  { label: 'Artikel', sort: 'articleCode' },
  { label: 'Avitext', sort: 'label' },
  { label: 'Belopp/mån', sort: 'amount', className: 'text-right' },
  { label: 'Moms', sort: 'vat', className: 'text-right' },
  { label: 'Fr.o.m.', sort: 'from' },
  { label: 'T.o.m.', sort: 'to' },
  { label: 'Kontaktnummer', sort: 'contactCode' },
  { label: 'Namn', sort: null },
  { label: 'Kontraktsstatus', sort: 'leaseStatus' },
  { label: 'Typ', sort: 'category' },
  { label: 'Adress', sort: 'address' },
]

// The row number and lease columns stay put while the table scrolls sideways.
// The lease column starts where the 3rem row number column ends.
const STICKY_NUMBER = 'sticky left-0 z-10 w-12 min-w-12'
const STICKY_LEASE = 'sticky left-12 z-10'

type LeaseRentRowTableProps = {
  rows: LeaseRentRow[]
  /** The number of the first row, so numbers run on across pages */
  firstRowNumber: number
  sort: LeaseRentRowSort | undefined
  dir: LeaseRentRowSortDir
  onSort: (column: LeaseRentRowSort) => void
  /** Opens a lease or contact on its own (the same as Enter in the search) */
  onOpen: (leaseIdOrContactCode: string) => void
  statusLabel: (status: LeaseRentRow['leaseStatus']) => string
  categoryLabel: (category: LeaseRentRow['rentalObjectCategory']) => string
  /** What to show after a row's T.o.m., such as the button that changes it */
  renderRowAction?: (row: LeaseRentRow) => ReactNode
}

const SortIcon = ({ active, dir }: { active: boolean; dir: string }) => {
  const Icon = !active ? ArrowUpDown : dir === 'desc' ? ArrowDown : ArrowUp
  return (
    <Icon
      className={cn('h-3 w-3', !active && 'text-muted-foreground/60')}
      aria-hidden="true"
    />
  )
}

/** Every rent row on its own line, like a spreadsheet. */
export function LeaseRentRowTable({
  rows,
  firstRowNumber,
  sort,
  dir,
  onSort,
  onOpen,
  statusLabel,
  categoryLabel,
  renderRowAction,
}: LeaseRentRowTableProps) {
  return (
    // Tall enough to fill the page, short enough that the header stays in
    // view while scrolling down the rows
    <div className="max-h-[70vh] overflow-auto rounded-lg border border-stone-300 bg-card">
      <table className="w-full border-separate border-spacing-0 whitespace-nowrap text-sm tabular-nums">
        <thead>
          <tr>
            <th
              scope="col"
              className={cn(
                STICKY_NUMBER,
                'top-0 z-30 border-b border-r border-stone-300 bg-stone-100 px-2 py-2 text-right text-xs font-semibold text-muted-foreground'
              )}
            >
              #
            </th>
            {COLUMNS.map((column, index) => {
              const active = column.sort !== null && column.sort === sort
              return (
                <th
                  key={column.label}
                  scope="col"
                  aria-sort={
                    active
                      ? dir === 'desc'
                        ? 'descending'
                        : 'ascending'
                      : undefined
                  }
                  className={cn(
                    'sticky top-0 z-20 border-b border-r border-stone-300 bg-stone-100 p-0 text-left text-xs font-semibold text-stone-700',
                    // The lease column also stays put sideways
                    index === 0 && 'left-12 z-30',
                    column.className
                  )}
                >
                  {column.sort === null ? (
                    <span className="block px-3 py-2">{column.label}</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => column.sort && onSort(column.sort)}
                      className={cn(
                        'flex w-full items-center gap-1.5 px-3 py-2 hover:bg-stone-200',
                        column.className === 'text-right' && 'justify-end'
                      )}
                    >
                      {column.label}
                      <SortIcon active={active} dir={dir} />
                    </button>
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            // Coloured rows keep their colour in the sticky cells too
            const rowColour = rentRowClassName(row) ?? 'bg-card'
            const cell = 'border-b border-r border-stone-200 px-3 py-1.5'
            return (
              <tr key={row.rowId} className="group">
                <td
                  className={cn(
                    STICKY_NUMBER,
                    'border-b border-r border-stone-200 bg-stone-50 px-2 py-1.5 text-right text-xs text-muted-foreground'
                  )}
                >
                  {firstRowNumber + index}
                </td>
                <td
                  className={cn(
                    cell,
                    STICKY_LEASE,
                    rowColour,
                    'border-r-stone-300 font-semibold'
                  )}
                >
                  <button
                    type="button"
                    className="hover:underline"
                    onClick={() => onOpen(row.leaseId)}
                    title="Visa bara det här kontraktet"
                  >
                    {row.leaseId}
                  </button>
                </td>
                <td className={cn(cell, rowColour, 'font-semibold')}>
                  {row.articleCode ?? ''}
                </td>
                <td className={cn(cell, rowColour)}>{row.label}</td>
                <td className={cn(cell, rowColour, 'text-right')}>
                  {amountFormat.format(row.amount)}
                </td>
                <td className={cn(cell, rowColour, 'text-right')}>
                  {formatVat(row.vat)}
                </td>
                <td className={cn(cell, rowColour)}>{row.from ?? ''}</td>
                <td className={cn(cell, rowColour)}>
                  <HomeInsuranceEndDateCell
                    row={row}
                    action={renderRowAction?.(row)}
                  />
                </td>
                <td className={cn(cell, rowColour)}>
                  {row.contactCodes.map((code, i) => (
                    <span key={code}>
                      {i > 0 && ', '}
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
                </td>
                <td className={cn(cell, rowColour)}>
                  {row.contactNames.join(', ')}
                </td>
                <td className={cn(cell, rowColour)}>
                  {statusLabel(row.leaseStatus)}
                </td>
                <td className={cn(cell, rowColour)}>
                  {categoryLabel(row.rentalObjectCategory)}
                </td>
                <td className={cn(cell, rowColour)}>{row.address ?? ''}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
