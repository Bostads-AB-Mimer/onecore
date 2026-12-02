import { useMemo, useRef, useState } from 'react'
import { Download } from 'lucide-react'

import {
  leaseColumns,
  LeaseMobileCard,
  LeaseMobileSelectAll,
} from '@/features/leases'
import { usePropertySearch } from '@/features/properties'
import { useCostCenters } from '@/features/property-areas'

import {
  LEASE_TYPE_FILTER_OPTIONS,
  PAGE_SIZE_OPTIONS,
  useLeaseFilters,
} from '@/entities/lease'

import { ApiError } from '@/services/api/core/baseApi'
import type { LeaseSearchResult } from '@/services/api/core/leaseSearchService'
import { leaseSearchService } from '@/services/api/core/leaseSearchService'
import { tenantService } from '@/services/api/core/tenantService'

import { useBulkMessaging } from '@/shared/hooks/useBulkMessaging'
import { useIsMobile } from '@/shared/hooks/useMobile'
import { BulkActionBar } from '@/shared/ui/BulkActionBar'
import { Button } from '@/shared/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/Card'
import { Checkbox } from '@/shared/ui/Checkbox'
import { EmailModal } from '@/shared/ui/EmailModal'
import {
  DateRangeFilterDropdown,
  FilterBar,
  MultiSelectFilterDropdown,
  MultiSelectSearchFilterDropdown,
  SearchFilterDropdown,
} from '@/shared/ui/filters'
import { ObjectTypeFilter } from '@/shared/ui/filters/ObjectTypeFilter'
import { ViewLayout } from '@/shared/ui/layout'
import { Pagination } from '@/shared/ui/Pagination'
import { ResponsiveTable } from '@/shared/ui/ResponsiveTable'
import { SmsModal } from '@/shared/ui/SmsModal'

const objectTypeOptions = [
  { label: 'Bostad', value: 'bostad' },
  { label: 'Bilplats', value: 'parkering' },
  { label: 'Lokal', value: 'lokal' },
] as const

const statusOptions = [
  { label: 'Gällande', value: 'current' },
  { label: 'Kommande', value: 'upcoming' },
  { label: 'Uppsagd', value: 'abouttoend' },
  { label: 'Upphört', value: 'ended' },
  { label: 'Prel. uppsagt', value: 'preliminaryterminated' },
  { label: 'Inväntar signering', value: 'pendingsignature' },
  { label: 'Ej skickat', value: 'notsent' },
] as const

const RESULTS_KEY_IGNORED_PARAMS = new Set(['sortBy', 'sortOrder'])

const LeasesPage = () => {
  const cardRef = useRef<HTMLDivElement>(null)
  const [isExporting, setIsExporting] = useState(false)
  const filters = useLeaseFilters()
  const isMobile = useIsMobile()
  const searchProperties = usePropertySearch()
  const { data: costCenters } = useCostCenters()

  const handlePageChange = (newPage: number) => {
    filters.setPage(newPage)
    cardRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  const handlePageSizeChange = (newPageSize: number) => {
    filters.setPageSize(newPageSize)
    cardRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  const handleExport = async () => {
    if (!filters.meta?.totalRecords || filters.meta.totalRecords === 0) return

    setIsExporting(true)
    try {
      const blob = await filters.exportToExcel(filters.searchParams)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `hyreskontrakt-${new Date().toISOString().split('T')[0]}.xlsx`
      document.body.appendChild(a)
      a.click()
      setTimeout(() => {
        URL.revokeObjectURL(url)
        a.remove()
      }, 1000)
    } catch {
      // Export errors are visible to the user via the button state resetting
    } finally {
      setIsExporting(false)
    }
  }

  // Identifies the search. Sorting only changes the order of the rows, so it
  // is left out. searchParams is a new object on every URL change (page
  // changes included), so its identity can't be used.
  const resultsKey = useMemo(
    () =>
      JSON.stringify(
        Object.entries(filters.searchParams).filter(
          ([key]) => !RESULTS_KEY_IGNORED_PARAMS.has(key)
        )
      ),
    [filters.searchParams]
  )

  const {
    selectedIds: selectedLeaseIds,
    selectedItems,
    removeFromSelection,
    allResultsSelected,
    selectedCount,
    toggleSelection,
    selectRange,
    toggleSelectAll,
    selectAllResults,
    clearSelection,
    isSelected,
    showSmsModal,
    showEmailModal,
    setShowSmsModal,
    setShowEmailModal,
    smsRecipients,
    emailRecipients,
    handleOpenSmsModal,
    handleOpenEmailModal,
    handleSendSms,
    handleSendEmail,
    isLoadingContacts,
  } = useBulkMessaging({
    items: filters.leases,
    totalCount: filters.meta?.totalRecords ?? 0,
    getItemId: (lease) => lease.leaseId,
    getItemLabel: (lease) =>
      lease.address ? `${lease.leaseId}, ${lease.address}` : lease.leaseId,
    resultsKey,
    getContacts: (lease) =>
      (lease.contacts ?? []).map((c) => ({
        contactCode: c.contactCode,
        name: c.name,
        phone: c.phone,
        email: c.email,
      })),
    fetchAllContacts: () =>
      leaseSearchService.getContactsByFilters(filters.searchParams),
    sendBulkSms: tenantService.sendBulkSms,
    sendBulkEmail: tenantService.sendBulkEmail,
  })

  // Rows for the selection list; not available in all-results mode, where
  // only the rows of one page are known
  const selectedRows = useMemo(
    () =>
      allResultsSelected
        ? undefined
        : selectedItems.map((item) => ({
            id: item.id,
            label: item.label,
            detail:
              item.contacts.length > 0
                ? item.contacts
                    .map((c) => `${c.name} (${c.contactCode})`)
                    .join(', ')
                : 'Ingen hyresgäst',
          })),
    [allResultsSelected, selectedItems]
  )

  const selectionIncludesOtherPages = useMemo(() => {
    if (allResultsSelected) return false
    const idsOnPage = new Set(filters.leases.map((lease) => lease.leaseId))
    return selectedLeaseIds.some((id) => !idsOnPage.has(id))
  }, [allResultsSelected, filters.leases, selectedLeaseIds])

  const selectColumn = {
    key: 'select',
    label: (
      <Checkbox
        checked={
          allResultsSelected
            ? true
            : selectedLeaseIds.length > 0
              ? 'indeterminate'
              : false
        }
        onCheckedChange={toggleSelectAll}
        aria-label="Välj alla"
      />
    ),
    className: 'w-10 px-2',
    render: (lease: LeaseSearchResult) => (
      <Checkbox
        checked={isSelected(lease.leaseId)}
        onCheckedChange={() => toggleSelection(lease.leaseId)}
        onClick={(e: React.MouseEvent) => {
          e.stopPropagation()
          if (e.shiftKey) {
            // Radix skips its own toggle (and onCheckedChange) when the click
            // is default-prevented, so shift-click only runs the range select.
            e.preventDefault()
            selectRange(lease.leaseId)
          }
        }}
        aria-label={`Välj ${lease.leaseId}`}
      />
    ),
  }

  return (
    <ViewLayout>
      <h1 className="text-3xl font-bold">Hyreskontrakt</h1>
      <p className="text-muted-foreground">
        Sök och filtrera hyreskontrakt i systemet
      </p>

      <Card ref={cardRef}>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Hyreskontrakt</CardTitle>
          <div className="flex items-center gap-4">
            <span className="text-sm text-muted-foreground">
              {filters.leases.length} av {filters.meta?.totalRecords ?? 0}{' '}
              resultat
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={handleExport}
              disabled={isExporting || (filters.meta?.totalRecords ?? 0) === 0}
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
          </div>
        </CardHeader>
        <CardContent>
          <div className="mb-6">
            <FilterBar
              searchValue={filters.searchInput}
              onSearchChange={filters.setSearchInput}
              searchPlaceholder="Sök på kontraktsnummer, kundnummer, personnummer, adress..."
              hasActiveFilters={filters.hasActiveFilters}
              onClearFilters={filters.clearFilters}
              hint={
                /^\d+$/.test(filters.searchInput) &&
                filters.searchInput.length >= 4 &&
                filters.searchInput.length !== 10 &&
                filters.searchInput.length !== 12
                  ? 'Ange hela personnumret (10 eller 12 siffror) för att söka på personnummer.'
                  : undefined
              }
            >
              <ObjectTypeFilter
                objectTypeOptions={objectTypeOptions.map((o) => ({
                  label: o.label,
                  value: o.value,
                }))}
                selectedObjectTypes={filters.selectedObjectTypes}
                onObjectTypeChange={(vals) =>
                  filters.setFilterValues('objectType', vals)
                }
                parkingOptionValue="parkering"
                loadParkingSpaceTypes={filters.loadParkingSpaceTypes}
                selectedParkingSpaceTypes={filters.selectedParkingSpaceTypes}
                onParkingSpaceTypeChange={(vals) =>
                  filters.setFilterValues('parkingSpaceType', vals)
                }
                onObjectAndParkingSpaceTypeChange={
                  filters.setObjectAndParkingSpaceType
                }
                placeholder="Objekttyp"
              />

              <MultiSelectFilterDropdown
                options={statusOptions.map((o) => ({
                  label: o.label,
                  value: o.value,
                }))}
                selectedValues={filters.selectedStatuses}
                onSelectionChange={(vals) =>
                  filters.setFilterValues('status', vals)
                }
                placeholder="Status"
              />

              <SearchFilterDropdown
                searchFn={async (query) =>
                  query.trim()
                    ? [{ label: query.trim(), value: query.trim() }]
                    : []
                }
                minSearchLength={2}
                selectedValue={filters.selectedTenantName || null}
                onSelectionChange={(val) =>
                  filters.setFilterValue('tenantName', val)
                }
                placeholder="Hyresgäst"
                searchPlaceholder="Sök hyresgästnamn"
              />

              <MultiSelectFilterDropdown
                options={LEASE_TYPE_FILTER_OPTIONS.map((o) => ({
                  label: o.label,
                  value: o.value,
                }))}
                selectedValues={filters.selectedLeaseTypes}
                onSelectionChange={(vals) =>
                  filters.setFilterValues('leaseType', vals)
                }
                placeholder="Kontraktstyp"
              />

              <MultiSelectSearchFilterDropdown
                searchFn={searchProperties}
                selectedValues={filters.selectedProperties}
                onSelectionChange={(vals) =>
                  filters.setFilterValues('property', vals)
                }
                placeholder="Fastighet"
                searchPlaceholder="Sök fastighet"
              />

              <MultiSelectFilterDropdown
                options={(costCenters ?? []).map((cc) => ({
                  label: cc.name ?? cc.code,
                  value: cc.name ?? cc.code,
                }))}
                selectedValues={filters.selectedDistricts}
                onSelectionChange={(vals) =>
                  filters.setFilterValues('district', vals)
                }
                placeholder="Distrikt"
              />

              <MultiSelectSearchFilterDropdown
                searchFn={filters.searchBuildingManagers}
                resolveLabels={filters.resolveBuildingManagerLabels}
                minSearchLength={0}
                selectedValues={filters.selectedBuildingManagers}
                onSelectionChange={(vals) =>
                  filters.setFilterValues('buildingManager', vals)
                }
                placeholder="Kvartersvärd"
                searchPlaceholder="Sök kvartersvärd"
              />

              <DateRangeFilterDropdown
                startDate={filters.startDateFrom || null}
                endDate={filters.startDateTo || null}
                onDateChange={(start, end) =>
                  filters.setDateRange(
                    'startDateFrom',
                    'startDateTo',
                    start,
                    end
                  )
                }
                placeholder="Startdatum"
              />

              <DateRangeFilterDropdown
                startDate={filters.endDateFrom || null}
                endDate={filters.endDateTo || null}
                onDateChange={(start, end) =>
                  filters.setDateRange('endDateFrom', 'endDateTo', start, end)
                }
                placeholder="Slutdatum"
              />

              <DateRangeFilterDropdown
                startDate={filters.createdDateFrom || null}
                endDate={filters.createdDateTo || null}
                onDateChange={(start, end) =>
                  filters.setDateRange(
                    'createdDateFrom',
                    'createdDateTo',
                    start,
                    end
                  )
                }
                placeholder="Skapad"
              />
            </FilterBar>
          </div>

          {filters.failureCount > 0 &&
          filters.failureReason instanceof ApiError &&
          filters.failureReason.status === 503 &&
          !filters.error ? (
            <div className="text-center py-8 text-muted-foreground">
              Systemet startar upp, försöker igen automatiskt...
            </div>
          ) : filters.isLoading ? (
            <div className="text-center py-8 text-muted-foreground">
              Laddar hyreskontrakt...
            </div>
          ) : filters.error ? (
            <div className="text-center py-8 text-destructive">
              {filters.error instanceof ApiError && filters.error.status === 503
                ? 'Systemet tar längre tid än väntat att starta — försök igen om en stund'
                : 'Ett fel uppstod vid hämtning av hyreskontrakt'}
            </div>
          ) : filters.isFetching && filters.leases.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <div className="flex items-center justify-center gap-2">
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                <span>Söker...</span>
              </div>
            </div>
          ) : filters.leases.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              Inga hyreskontrakt hittades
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
              {isMobile && (
                <LeaseMobileSelectAll
                  checked={
                    allResultsSelected
                      ? true
                      : selectedLeaseIds.length > 0
                        ? 'indeterminate'
                        : false
                  }
                  onToggle={
                    // A partial selection is extended to every hit here; the
                    // header checkbox clears it instead.
                    allResultsSelected ? clearSelection : selectAllResults
                  }
                  totalCount={filters.meta?.totalRecords ?? 0}
                  pageCount={filters.leases.length}
                />
              )}
              <ResponsiveTable
                data={filters.leases}
                columns={[selectColumn, ...leaseColumns]}
                keyExtractor={(lease) => lease.leaseId}
                mobileCardRenderer={(lease: LeaseSearchResult) => (
                  <LeaseMobileCard
                    lease={lease}
                    checked={isSelected(lease.leaseId)}
                    onToggle={() => toggleSelection(lease.leaseId)}
                  />
                )}
                sortBy={filters.sortBy}
                sortOrder={filters.sortOrder}
                onSort={filters.handleSort}
              />
            </div>
          )}

          <Pagination
            currentPage={filters.page}
            totalPages={filters.totalPages}
            totalRecords={filters.meta?.totalRecords ?? 0}
            pageSize={filters.pageSize}
            onPageChange={handlePageChange}
            isFetching={filters.isFetching}
            pageSizeOptions={PAGE_SIZE_OPTIONS}
            onPageSizeChange={handlePageSizeChange}
          />
        </CardContent>
      </Card>

      <BulkActionBar
        selectedCount={selectedCount}
        includesItemsNotShown={selectionIncludesOtherPages}
        selectedItems={selectedRows}
        onRemove={removeFromSelection}
        onClear={clearSelection}
        onSendSms={handleOpenSmsModal}
        onSendEmail={handleOpenEmailModal}
        isLoading={isLoadingContacts}
      />

      <SmsModal
        open={showSmsModal}
        onOpenChange={setShowSmsModal}
        recipients={smsRecipients}
        totalSelectedItems={selectedCount}
        onSend={handleSendSms}
      />

      <EmailModal
        open={showEmailModal}
        onOpenChange={setShowEmailModal}
        recipients={emailRecipients}
        totalSelectedItems={selectedCount}
        onSend={handleSendEmail}
      />
    </ViewLayout>
  )
}

export default LeasesPage
