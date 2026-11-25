import {
  type ComponentProps,
  type ReactNode,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Download, RefreshCw } from 'lucide-react'

import { HomeInsuranceEndDateCell } from '@/features/rent-rows'

import { LeaseStatus } from '@/entities/lease'
import { useLeaseRentRowFilters } from '@/entities/lease/hooks/useLeaseRentRowFilters'
import {
  useLeaseRentRowLookup,
  useRefreshLeaseRentRows,
} from '@/entities/lease/hooks/useLeaseRentRows'
import {
  groupRentRowsByLease,
  type RentRowLeaseGroup,
} from '@/entities/lease/lib/groupRentRowsByLease'

import { ApiError } from '@/services/api/core/baseApi'
import {
  type LeaseRentRow,
  leaseRentRowService,
} from '@/services/api/core/leaseRentRowService'

import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/Card'
import {
  FilterBar,
  FilterDropdown,
  MultiSelectFilterDropdown,
} from '@/shared/ui/filters'
import { ViewLayout } from '@/shared/ui/layout'
import { Pagination } from '@/shared/ui/Pagination'
import { ResponsiveTable } from '@/shared/ui/ResponsiveTable'

// One mapping for both the status filter and the Kontraktsstatus column
const leaseStatuses = [
  { code: LeaseStatus.Current, label: 'Gällande', value: 'current' },
  { code: LeaseStatus.Upcoming, label: 'Kommande', value: 'upcoming' },
  { code: LeaseStatus.AboutToEnd, label: 'Uppsagd', value: 'about-to-end' },
  { code: LeaseStatus.Ended, label: 'Upphört', value: 'ended' },
  {
    code: LeaseStatus.PreliminaryTerminated,
    label: 'Prel. uppsagt',
    value: 'preliminary-terminated',
  },
  {
    code: LeaseStatus.PendingSignature,
    label: 'Inväntar signering',
    value: 'pending-signature',
  },
  { code: LeaseStatus.NotSent, label: 'Ej skickat', value: 'not-sent' },
] as const

const statusOptions = leaseStatuses.map(({ label, value }) => ({
  label,
  value,
}))

const statusLabel = (code: number) =>
  leaseStatuses.find((s) => s.code === code)?.label ?? '-'

const kindOptions = [
  { label: 'Hemförsäkring', value: 'homeInsurance' },
  { label: 'Samma Fr.o.m./T.o.m.', value: 'sameDate' },
]

const amountFormat = new Intl.NumberFormat('sv-SE', {
  style: 'currency',
  currency: 'SEK',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

// Article timestamps are UTC; show the date in the viewer's time zone.
const formatTimestampDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('sv-SE') : '-'

const formatSyncedAt = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString('sv-SE', {
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : null

// Shown once in each lease heading of a contact's view, not on every row
const LEASE_HEADING_KEYS = new Set([
  'leaseId',
  'contactCodes',
  'contactNames',
  'nationalIds',
  'leaseStatus',
])

type ContactLeaseGroupsProps = {
  groups: RentRowLeaseGroup[]
  columns: ComponentProps<typeof ResponsiveTable>['columns']
  rowClassName: (row: LeaseRentRow) => string
  onOpenLease: (leaseId: string) => void
}

/** A contact's rent rows, one box per lease. */
const ContactLeaseGroups = ({
  groups,
  columns,
  rowClassName,
  onOpenLease,
}: ContactLeaseGroupsProps) => (
  <div className="space-y-6">
    {groups.map((group) => (
      <section key={group.leaseId} className="rounded-lg border">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b bg-muted/40 px-4 py-2">
          <button
            type="button"
            className="font-semibold text-primary hover:underline"
            onClick={() => onOpenLease(group.leaseId)}
            title="Visa bara det här kontraktet"
          >
            {group.leaseId}
          </button>
          <span className="text-sm text-muted-foreground">
            {statusLabel(group.leaseStatus)}
          </span>
          <span className="text-sm text-muted-foreground">
            {group.rows.length} avtalsrader
          </span>
          <span className="ml-auto text-sm font-medium">
            {amountFormat.format(group.monthlyTotal)} / mån
          </span>
        </header>
        <ResponsiveTable
          data={group.rows}
          columns={columns}
          keyExtractor={(row: LeaseRentRow) => row.rowId}
          rowClassName={rowClassName}
        />
      </section>
    ))}
  </div>
)

type LookupResultProps = {
  query: string
  lookup: ReturnType<typeof useLeaseRentRowLookup>
  onBack: () => void
  renderTable: () => ReactNode
}

const LookupResult = ({
  query,
  lookup,
  onBack,
  renderTable,
}: LookupResultProps) => {
  const data = lookup.data
  const title = data
    ? [
        data.query,
        data.contactName,
        `${data.leaseCount} kontrakt`,
        `${data.content.length} avtalsrader`,
      ]
        .filter(Boolean)
        .join(' · ')
    : null

  return (
    <div>
      <button
        type="button"
        className="mb-4 text-sm font-medium text-primary hover:underline"
        onClick={onBack}
      >
        Tillbaka till alla avtalsrader
      </button>
      {lookup.isLoading ? (
        <div className="text-center py-8 text-muted-foreground">
          Slår upp...
        </div>
      ) : lookup.error ? (
        <div className="text-center py-8 text-destructive">
          {lookup.error instanceof ApiError && lookup.error.status === 404
            ? `Hittade inget kontrakt eller någon kontakt med numret ${query}`
            : 'Uppslaget misslyckades – försök igen'}
        </div>
      ) : data ? (
        <>
          <h2 className="mb-4 text-lg font-semibold">{title}</h2>
          {renderTable()}
        </>
      ) : null}
    </div>
  )
}

const LeaseRentRowsPage = () => {
  const cardRef = useRef<HTMLDivElement>(null)
  const [isExporting, setIsExporting] = useState(false)
  const [exportFailed, setExportFailed] = useState(false)
  const filters = useLeaseRentRowFilters()
  const [lookupRefused, setLookupRefused] = useState(false)
  const lookup = useLeaseRentRowLookup(filters.lookupQuery)
  const refresh = useRefreshLeaseRentRows()
  const isRefreshing = filters.meta?.refreshing === true
  const progress = filters.meta?.progress
  const isLookup = filters.lookupQuery !== null
  // The service started nothing: a refresh ran less than five minutes ago
  const refreshedRecently =
    refresh.data?.started === false && refresh.data.refreshing === false
  const rows = useMemo(
    () => (isLookup ? (lookup.data?.content ?? []) : filters.rows),
    [isLookup, lookup.data, filters.rows]
  )
  const totalRecords = filters.meta?.totalRecords ?? 0
  const syncedAt = formatSyncedAt(filters.meta?.syncedAt)

  const handlePageChange = (newPage: number) => {
    filters.setPage(newPage)
    cardRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  const handleExport = async () => {
    if (totalRecords === 0) return
    setIsExporting(true)
    setExportFailed(false)
    try {
      const blob = await leaseRentRowService.exportToExcel(filters.params)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `avtalsrader-${new Date().toISOString().split('T')[0]}.xlsx`
      document.body.appendChild(a)
      a.click()
      setTimeout(() => {
        URL.revokeObjectURL(url)
        a.remove()
      }, 1000)
    } catch {
      setExportFailed(true)
    } finally {
      setIsExporting(false)
    }
  }

  // Rows come sorted by lease, so a lease's rows are next to each other.
  // Show lease and contact only on its first row, and draw a line above it.
  const firstRowIds = useMemo(() => {
    const seen = new Set<string>()
    const ids = new Set<string>()
    for (const row of rows) {
      if (!seen.has(row.leaseId)) ids.add(row.rowId)
      seen.add(row.leaseId)
    }
    return ids
  }, [rows])
  const startsLease = (row: LeaseRentRow) => firstRowIds.has(row.rowId)

  // The one search box filters the list as you type and looks up the lease
  // or contact on Enter. The looked-up value stays in the box, so the URL
  // (?search and ?uppslag) restores both on reload. Lease ids and contact
  // codes from the list are never personnummer, so clicks are never refused.
  const openLookup = (value: string) => {
    setLookupRefused(!filters.openLookup(value))
  }

  const handleSearchChange = (value: string) => {
    setLookupRefused(false)
    // Editing the box after a lookup goes back to filtering the list
    if (isLookup) filters.closeLookup(value)
    else filters.setSearchInput(value)
  }

  const handleSearchSubmit = (value: string) => {
    const q = value.trim()
    if (q) openLookup(q)
  }

  const columns = [
    {
      key: 'leaseId',
      className: 'whitespace-nowrap',
      label: 'Kontraktsnummer',
      render: (row: LeaseRentRow) =>
        startsLease(row) ? (
          <button
            type="button"
            className="text-left font-medium text-primary hover:underline"
            onClick={() => openLookup(row.leaseId)}
            title="Visa bara det här kontraktet"
          >
            {row.leaseId}
          </button>
        ) : null,
    },
    {
      key: 'contactCodes',
      className: 'whitespace-nowrap',
      label: 'Kontakt',
      render: (row: LeaseRentRow) =>
        startsLease(row) ? (
          <span className="font-medium">
            {row.contactCodes.map((code, index) => (
              <span key={code}>
                {index > 0 && ', '}
                <button
                  type="button"
                  className="text-primary hover:underline"
                  onClick={() => openLookup(code)}
                  title="Visa alla kontaktens avtalsrader"
                >
                  {code}
                </button>
              </span>
            ))}
          </span>
        ) : null,
    },
    {
      key: 'contactNames',
      label: 'Namn',
      render: (row: LeaseRentRow) =>
        startsLease(row) ? row.contactNames.join(', ') : null,
    },
    {
      key: 'nationalIds',
      className: 'whitespace-nowrap',
      label: 'Personnummer',
      render: (row: LeaseRentRow) =>
        startsLease(row)
          ? row.nationalIds.length > 0
            ? row.nationalIds.join(', ')
            : '–'
          : null,
    },
    {
      key: 'leaseStatus',
      className: 'whitespace-nowrap',
      label: 'Kontraktsstatus',
      render: (row: LeaseRentRow) =>
        startsLease(row) ? statusLabel(row.leaseStatus) : null,
    },
    {
      key: 'articleCode',
      className: 'whitespace-nowrap',
      label: 'Artikel',
      render: (row: LeaseRentRow) => row.articleCode ?? '-',
    },
    {
      key: 'label',
      label: 'Avitext',
      render: (row: LeaseRentRow) => row.label,
    },
    {
      key: 'amount',
      label: 'Belopp',
      className: 'text-right whitespace-nowrap',
      render: (row: LeaseRentRow) => amountFormat.format(row.amount),
    },
    {
      key: 'from',
      className: 'whitespace-nowrap',
      label: 'Fr.o.m.',
      render: (row: LeaseRentRow) => row.from ?? '-',
    },
    {
      key: 'to',
      className: 'whitespace-nowrap',
      label: 'T.o.m.',
      render: (row: LeaseRentRow) => <HomeInsuranceEndDateCell row={row} />,
    },
    {
      key: 'articleCreatedAt',
      className: 'whitespace-nowrap',
      label: 'Skapad',
      hideOnMobile: true,
      render: (row: LeaseRentRow) => (
        <span title={row.articleCreatedAt ?? undefined}>
          {formatTimestampDate(row.articleCreatedAt)}
        </span>
      ),
    },
    {
      key: 'articleUpdatedAt',
      className: 'whitespace-nowrap',
      label: 'Uppdaterad',
      hideOnMobile: true,
      render: (row: LeaseRentRow) => (
        <span title={row.articleUpdatedAt ?? undefined}>
          {formatTimestampDate(row.articleUpdatedAt)}
        </span>
      ),
    },
  ]

  // Home insurance rows: light blue with a blue left edge.
  // A thicker line above the first row of each lease separates the leases.
  // In a contact's view each lease gets its own heading with these fields
  const leaseGroupColumns = columns.filter(
    (column) => !LEASE_HEADING_KEYS.has(column.key)
  )

  const rowClassName = (row: LeaseRentRow) =>
    cn(
      row.isHomeInsurance &&
        'bg-blue-50 hover:bg-blue-100 [&>td:first-child]:border-l-4 [&>td:first-child]:border-l-blue-500',
      startsLease(row) && 'border-t-2 border-t-muted-foreground/30'
    )

  return (
    <ViewLayout>
      <h1 className="text-3xl font-bold">Avtalsrader</h1>

      <Card ref={cardRef}>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Avtalsrader</CardTitle>
            {!isLookup && filters.selectedStatuses.length === 0 && (
              <p className="text-sm text-muted-foreground mt-1">
                Signerade kontrakt som inte har upphört
              </p>
            )}
            {syncedAt && (
              <p className="text-sm text-muted-foreground mt-1">
                Hämtad {syncedAt}
              </p>
            )}
            {isRefreshing && progress && (
              <p className="text-sm text-muted-foreground mt-1">
                Uppdaterar från Tenfast: hämtat {progress.done} av{' '}
                {progress.total} kontrakt (
                {progress.total > 0
                  ? Math.round((progress.done / progress.total) * 100)
                  : 0}{' '}
                %)
              </p>
            )}
          </div>
          <div className="flex items-center gap-4">
            <span className="text-sm text-muted-foreground">
              {isLookup ? rows.length : filters.rows.length} av{' '}
              {isLookup ? rows.length : totalRecords} rader
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => refresh.mutate()}
              disabled={isRefreshing || refresh.isPending}
            >
              <RefreshCw
                className={cn(
                  'h-4 w-4 mr-2',
                  (isRefreshing || refresh.isPending) && 'animate-spin'
                )}
              />
              Uppdatera
            </Button>
            {/* Export covers the filtered list, not a lookup, so it is hidden there */}
            {!isLookup && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleExport}
                disabled={isExporting || totalRecords === 0}
              >
                {isExporting ? (
                  <>
                    <div className="h-4 w-4 mr-2 animate-spin rounded-full border-2 border-current border-t-transparent" />
                    Exporterar...
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4 mr-2" />
                    Exportera Excel
                  </>
                )}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {exportFailed && (
            <div className="mb-4 text-sm text-destructive">
              Exporten misslyckades. Försök igen.
            </div>
          )}
          {refresh.isError && (
            <div className="mb-4 text-sm text-destructive">
              Uppdateringen misslyckades. Försök igen.
            </div>
          )}
          {refreshedRecently && (
            <div className="mb-4 text-sm text-muted-foreground">
              Listan uppdaterades nyss – försök igen om en stund
            </div>
          )}
          {/* Names and personnummer come only from the contacts service */}
          {(isLookup
            ? lookup.data?.contactsUnavailable
            : filters.meta?.contactsUnavailable) && (
            <div className="mb-4 text-sm text-destructive">
              Kontaktuppgifterna kunde inte hämtas, så namn och personnummer
              visas inte. Försök igen om en stund.
            </div>
          )}
          <div className="mb-6">
            <FilterBar
              searchValue={filters.searchInput}
              onSearchChange={handleSearchChange}
              onSearchSubmit={handleSearchSubmit}
              searchPlaceholder="Sök på kontraktsnummer, kontaktnummer, personnummer, artikel, avitext..."
              hint={
                !isLookup && filters.searchInput.trim().length >= 3
                  ? 'Tryck Enter för att visa hela kontraktet eller kontakten, även avslutade kontrakt'
                  : undefined
              }
              hasActiveFilters={!isLookup && filters.hasActiveFilters}
              onClearFilters={filters.clearFilters}
            >
              {/* Status and Visa filter the list; a lookup shows everything */}
              {!isLookup && (
                <>
                  <MultiSelectFilterDropdown
                    options={statusOptions}
                    selectedValues={filters.selectedStatuses}
                    onSelectionChange={filters.setStatuses}
                    placeholder="Status"
                  />
                  <FilterDropdown
                    options={kindOptions}
                    selectedValue={filters.selectedKind ?? null}
                    onSelectionChange={filters.setKind}
                    placeholder="Visa"
                  />
                </>
              )}
            </FilterBar>
            {lookupRefused && (
              <div className="mt-1 text-sm text-destructive">
                Ange ett kontraktsnummer eller kontaktnummer
              </div>
            )}
          </div>
          {isLookup ? (
            <LookupResult
              query={filters.lookupQuery ?? ''}
              lookup={lookup}
              onBack={() => filters.closeLookup('')}
              renderTable={() =>
                lookup.data?.kind === 'contact' ? (
                  <ContactLeaseGroups
                    groups={groupRentRowsByLease(rows)}
                    columns={leaseGroupColumns}
                    rowClassName={rowClassName}
                    onOpenLease={openLookup}
                  />
                ) : (
                  <ResponsiveTable
                    data={rows}
                    columns={columns}
                    keyExtractor={(row: LeaseRentRow) => row.rowId}
                    rowClassName={rowClassName}
                  />
                )
              }
            />
          ) : (
            <>
              {filters.failureCount > 0 &&
              filters.failureReason instanceof ApiError &&
              filters.failureReason.status === 503 &&
              !filters.error ? (
                <div className="text-center py-8 text-muted-foreground">
                  Avtalsraderna laddas in, försöker igen automatiskt...
                </div>
              ) : filters.isLoading ? (
                <div className="text-center py-8 text-muted-foreground">
                  Laddar avtalsrader...
                </div>
              ) : filters.error ? (
                <div className="text-center py-8 text-destructive">
                  {filters.error instanceof ApiError &&
                  filters.error.status === 503
                    ? 'Avtalsraderna tar längre tid än väntat att ladda — försök igen om en stund'
                    : filters.error instanceof ApiError &&
                        filters.error.status === 502
                      ? // A personnummer search, and the contacts service failed
                        'Personnumret kunde inte slås upp just nu — försök igen om en stund'
                      : 'Ett fel uppstod vid hämtning av avtalsrader'}
                </div>
              ) : filters.rows.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  Inga avtalsrader hittades
                </div>
              ) : (
                <div className="relative">
                  {filters.isFetching && (
                    <div className="absolute inset-0 bg-background/60 flex items-center justify-center z-10 rounded-md">
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                        <span>Söker...</span>
                      </div>
                    </div>
                  )}
                  <ResponsiveTable
                    data={filters.rows}
                    columns={columns}
                    keyExtractor={(row: LeaseRentRow) => row.rowId}
                    rowClassName={rowClassName}
                  />
                </div>
              )}

              <Pagination
                currentPage={filters.page}
                totalPages={filters.totalPages}
                totalRecords={totalRecords}
                pageSize={filters.pageSize}
                onPageChange={handlePageChange}
                isFetching={filters.isFetching}
              />
            </>
          )}
        </CardContent>
      </Card>
    </ViewLayout>
  )
}

export default LeaseRentRowsPage
