import { useMemo, useRef, useState } from 'react'
import {
  Check,
  Clock,
  Download,
  LayoutList,
  RefreshCw,
  Table2,
  TriangleAlert,
} from 'lucide-react'

import { RentRowHomeInsuranceAction } from '@/features/home-insurance'
import {
  FilterMenu,
  LeaseRentRowCard,
  LeaseRentRowTable,
} from '@/features/rent-rows'

import { LeaseStatus } from '@/entities/lease'
import { useLeaseRentRowFilters } from '@/entities/lease/hooks/useLeaseRentRowFilters'
import {
  useLeaseRentRowLookup,
  useRefreshLeaseRentRows,
} from '@/entities/lease/hooks/useLeaseRentRows'
import {
  groupRentRowsByLease,
  type RentRowLeaseGroup,
  sortLeaseGroupsByCategory,
} from '@/entities/lease/lib/groupRentRowsByLease'

import { ApiError } from '@/services/api/core/baseApi'
import {
  type LeaseRentRow,
  leaseRentRowService,
} from '@/services/api/core/leaseRentRowService'

import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/Button'
import { FilterBar } from '@/shared/ui/filters'
import { ViewLayout } from '@/shared/ui/layout'
import { Pagination } from '@/shared/ui/Pagination'

// One mapping for both the status chips and each lease's status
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

// Same order as a contact's leases are shown in
const rentalObjectCategories = [
  { label: 'Bostad', value: 'residence' },
  { label: 'Bilplats', value: 'parking' },
  { label: 'Lokal', value: 'commercial' },
  { label: 'Övrigt', value: 'other' },
] as const

const statusLabel = (code: number) =>
  leaseStatuses.find((s) => s.code === code)?.label ?? '-'

const categoryLabel = (value: string) =>
  rentalObjectCategories.find((c) => c.value === value)?.label ?? 'Övrigt'

// Cancel or change a home insurance row, the same way as on the lease
const renderRowAction = (row: LeaseRentRow) => (
  <RentRowHomeInsuranceAction row={row} />
)

const views = [
  { value: 'cards', label: 'Kort per kontrakt', Icon: LayoutList },
  { value: 'table', label: 'Tabell', Icon: Table2 },
] as const

// One kind of row at a time; neither chosen shows every row. Light when
// off, filled when on, so the choice reads without colour too.
const kinds = [
  {
    label: 'Hemförsäkring',
    value: 'homeInsurance',
    // Länsförsäkringar blue (#005AA0), the insurer's own colour
    className:
      'border-[#005AA0]/30 bg-[#005AA0]/10 text-[#005AA0] hover:bg-[#005AA0]/20',
    selectedClassName: 'border-[#005AA0] bg-[#005AA0] text-white',
  },
  {
    label: 'Fr.o.m. = T.o.m.',
    value: 'sameDate',
    className: 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100',
    selectedClassName: 'border-amber-700 bg-amber-700 text-white',
  },
] as const

const formatSyncedAt = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString('sv-SE', {
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : null

type LeaseCardsProps = {
  groups: RentRowLeaseGroup[]
  onOpen: (leaseIdOrContactCode: string) => void
  /** Whether the cards start open. The user can still fold each one. */
  startOpen?: boolean
}

/** One card per lease, open or closed from the start until the user toggles it. */
const LeaseCards = ({ groups, onOpen, startOpen = false }: LeaseCardsProps) => {
  // The leases the user has toggled away from how they started
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set())
  const toggle = (leaseId: string) =>
    setToggled((current) => {
      const next = new Set(current)
      if (next.has(leaseId)) next.delete(leaseId)
      else next.add(leaseId)
      return next
    })

  return (
    <div className="space-y-3">
      {groups.map((group) => (
        <LeaseRentRowCard
          key={group.leaseId}
          group={group}
          statusLabel={statusLabel(group.leaseStatus)}
          expanded={startOpen !== toggled.has(group.leaseId)}
          onToggle={() => toggle(group.leaseId)}
          onOpen={onOpen}
          renderRowAction={renderRowAction}
        />
      ))}
    </div>
  )
}

type LookupResultProps = {
  query: string
  lookup: ReturnType<typeof useLeaseRentRowLookup>
  onBack: () => void
  onOpen: (leaseIdOrContactCode: string) => void
}

const LookupResult = ({ query, lookup, onBack, onOpen }: LookupResultProps) => {
  const data = lookup.data
  const groups = useMemo(
    // A contact's leases: residence first, then parking, commercial, other
    () => sortLeaseGroupsByCategory(groupRentRowsByLease(data?.content ?? [])),
    [data]
  )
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
        <div className="py-8 text-center text-muted-foreground">
          Slår upp...
        </div>
      ) : lookup.error ? (
        <div className="py-8 text-center text-destructive">
          {lookup.error instanceof ApiError && lookup.error.status === 404
            ? `Hittade inget kontrakt eller någon kontakt med numret ${query}`
            : 'Uppslaget misslyckades – försök igen'}
        </div>
      ) : data ? (
        <>
          <h2 className="mb-4 text-lg font-semibold">{title}</h2>
          <LeaseCards
            // A looked-up lease or contact opens with every lease's rows
            // shown. A new lookup starts over.
            key={data.query}
            groups={groups}
            onOpen={onOpen}
            startOpen
          />
        </>
      ) : null}
    </div>
  )
}

const LeaseRentRowsPage = () => {
  const listRef = useRef<HTMLDivElement>(null)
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
  const totalRecords = filters.meta?.totalRecords ?? 0
  const syncedAt = formatSyncedAt(filters.meta?.syncedAt)
  const searching = Boolean(filters.params.q)
  const groups = useMemo(() => {
    const byLease = groupRentRowsByLease(filters.rows)
    // A search, e.g. on a contact number, shows its leases in the same order
    // as a looked-up contact: residence, parking, commercial, other. Sorted
    // within the page; a search rarely fills more than one.
    return searching ? sortLeaseGroupsByCategory(byLease) : byLease
  }, [filters.rows, searching])
  const contactsUnavailable = isLookup
    ? lookup.data?.contactsUnavailable
    : filters.meta?.contactsUnavailable

  const handlePageChange = (newPage: number) => {
    filters.setPage(newPage)
    listRef.current?.scrollIntoView({ behavior: 'smooth' })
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

  return (
    <ViewLayout>
      <div className="flex flex-col gap-4">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="mr-auto text-3xl font-bold">Avtalsrader</h1>
          {syncedAt && (
            <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <Clock className="h-4 w-4" aria-hidden="true" />
              Data från Tenfast, hämtad {syncedAt}
            </span>
          )}
          <Button
            variant="outline"
            onClick={() => refresh.mutate()}
            disabled={isRefreshing || refresh.isPending}
          >
            <RefreshCw
              className={cn(
                'mr-2 h-4 w-4',
                (isRefreshing || refresh.isPending) && 'animate-spin'
              )}
            />
            Hämta om
          </Button>
          {/* Export covers the filtered list, not a lookup, so it is hidden there */}
          {!isLookup && (
            <Button
              variant="outline"
              onClick={handleExport}
              disabled={isExporting || totalRecords === 0}
            >
              {isExporting ? (
                <>
                  <div className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                  Exporterar...
                </>
              ) : (
                <>
                  <Download className="mr-2 h-4 w-4" />
                  Exportera {totalRecords} rader
                </>
              )}
            </Button>
          )}
        </header>

        {isRefreshing && progress && (
          <p className="text-sm text-muted-foreground">
            Uppdaterar från Tenfast: hämtat {progress.done} av {progress.total}{' '}
            kontrakt (
            {progress.total > 0
              ? Math.round((progress.done / progress.total) * 100)
              : 0}{' '}
            %)
          </p>
        )}
        {exportFailed && (
          <p className="text-sm text-destructive">
            Exporten misslyckades. Försök igen.
          </p>
        )}
        {refresh.isError && (
          <p className="text-sm text-destructive">
            Uppdateringen misslyckades. Försök igen.
          </p>
        )}
        {refreshedRecently && (
          <p className="text-sm text-muted-foreground">
            Listan uppdaterades nyss – försök igen om en stund
          </p>
        )}
        {/* Names and personnummer come only from the contacts service */}
        {contactsUnavailable && (
          <p className="text-sm text-destructive">
            Kontaktuppgifterna kunde inte hämtas, så namn och personnummer visas
            inte. Försök igen om en stund.
          </p>
        )}

        <div>
          <FilterBar
            searchValue={filters.searchInput}
            onSearchChange={handleSearchChange}
            onSearchSubmit={handleSearchSubmit}
            searchPlaceholder="Kontraktsnummer, kontaktnummer, personnummer, artikel eller avitext"
            hint={
              !isLookup && filters.searchInput.trim().length >= 3
                ? 'Tryck Enter för att visa hela kontraktet eller kontakten, även avslutade kontrakt'
                : undefined
            }
          >
            {null}
          </FilterBar>
          {lookupRefused && (
            <p className="mt-1 text-sm text-destructive">
              Ange ett kontraktsnummer eller kontaktnummer
            </p>
          )}
        </div>

        {isLookup ? (
          <LookupResult
            query={filters.lookupQuery ?? ''}
            lookup={lookup}
            onBack={() => filters.closeLookup('')}
            onOpen={openLookup}
          />
        ) : (
          <>
            {/* The menus and the kind of row filter the list; a lookup shows everything */}
            <div className="flex flex-wrap items-center gap-3">
              <FilterMenu
                label="Status"
                emptyLabel="Standard"
                options={leaseStatuses}
                selected={filters.selectedStatuses}
                onChange={filters.setStatuses}
              />

              <FilterMenu
                label="Kategori"
                emptyLabel="Alla"
                options={rentalObjectCategories}
                selected={filters.selectedCategories}
                onChange={filters.setCategories}
              />

              {filters.hasActiveFilters && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={filters.clearFilters}
                >
                  Rensa alla filter
                </Button>
              )}

              <div
                role="group"
                aria-label="Visa som"
                className="ml-auto inline-flex rounded-lg bg-muted p-0.5"
              >
                {views.map(({ value, label, Icon }) => {
                  const selected = filters.view === value
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => filters.setView(value)}
                      className={cn(
                        'inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm',
                        selected
                          ? 'bg-background font-semibold shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      {label}
                    </button>
                  )
                })}
              </div>
            </div>
            <div
              role="group"
              aria-label="Favoriter"
              className="flex flex-wrap items-center gap-2"
            >
              <span className="text-sm text-muted-foreground">Favoriter:</span>
              {kinds.map((kind) => {
                const selected = filters.selectedKind === kind.value
                return (
                  <button
                    key={kind.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() =>
                      filters.setKind(selected ? null : kind.value)
                    }
                    className={cn(
                      'inline-flex h-7 items-center gap-1 rounded-full border px-3 text-xs font-medium',
                      selected ? kind.selectedClassName : kind.className
                    )}
                  >
                    {selected ? (
                      <Check className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      kind.value === 'sameDate' && (
                        <TriangleAlert className="h-3 w-3" aria-hidden="true" />
                      )
                    )}
                    {kind.label}
                    {/* Only the shown kind is counted */}
                    {selected && (
                      <span className="tabular-nums">· {totalRecords}</span>
                    )}
                  </button>
                )
              })}
            </div>
            {filters.selectedStatuses.length === 0 && (
              <p className="-mt-2 text-xs text-muted-foreground">
                Utan statusval visas signerade kontrakt som inte har upphört
              </p>
            )}

            <div ref={listRef} className="relative">
              {filters.failureCount > 0 &&
              filters.failureReason instanceof ApiError &&
              filters.failureReason.status === 503 &&
              !filters.error ? (
                <div className="py-8 text-center text-muted-foreground">
                  Avtalsraderna laddas in, försöker igen automatiskt...
                </div>
              ) : filters.isLoading ? (
                <div className="py-8 text-center text-muted-foreground">
                  Laddar avtalsrader...
                </div>
              ) : filters.error ? (
                <div className="py-8 text-center text-destructive">
                  {filters.error instanceof ApiError &&
                  filters.error.status === 503
                    ? 'Avtalsraderna tar längre tid än väntat att ladda — försök igen om en stund'
                    : filters.error instanceof ApiError &&
                        filters.error.status === 502
                      ? // A personnummer search, and the contacts service failed
                        'Personnumret kunde inte slås upp just nu — försök igen om en stund'
                      : 'Ett fel uppstod vid hämtning av avtalsrader'}
                </div>
              ) : groups.length === 0 ? (
                <div className="rounded-xl border border-dashed py-8 text-center text-muted-foreground">
                  Inga avtalsrader hittades
                </div>
              ) : (
                <>
                  {filters.isFetching && (
                    <div className="absolute inset-0 z-10 flex items-start justify-center rounded-md bg-background/60 pt-8">
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                        <span>Söker...</span>
                      </div>
                    </div>
                  )}
                  {filters.view === 'table' ? (
                    <LeaseRentRowTable
                      rows={filters.rows}
                      firstRowNumber={(filters.page - 1) * filters.pageSize + 1}
                      sort={filters.sort}
                      dir={filters.dir}
                      onSort={filters.toggleSort}
                      onOpen={openLookup}
                      statusLabel={statusLabel}
                      categoryLabel={categoryLabel}
                      renderRowAction={renderRowAction}
                    />
                  ) : (
                    <LeaseCards
                      // A new page starts with every lease closed
                      key={filters.page}
                      groups={groups}
                      onOpen={openLookup}
                    />
                  )}
                </>
              )}
            </div>

            <p className="text-sm text-muted-foreground">
              Visar {groups.length} kontrakt ({filters.rows.length} av{' '}
              {totalRecords} avtalsrader)
            </p>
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
      </div>
    </ViewLayout>
  )
}

export default LeaseRentRowsPage
