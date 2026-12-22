import { useMemo } from 'react'
import { SegmentedTabs, useRouteTab } from '@onecore/ui'

import { BostadFilterBar } from './bostad/BostadFilterBar'
import { ScheduledListingsTable } from './bostad/ScheduledListingsTable'
import { BOSTAD_TABS } from './poangsatt/stages'
import { useBostadFilters } from './bostad/useBostadFilters'
import { useFilteredVacantApartments } from './bostad/useFilteredVacantApartments'
import { VacantApartmentsTable } from './bostad/VacantApartmentsTable'

/**
 * The Bostad landing page, one tab per stage. Publicera: apartments without a
 * listing or with a draft. Schemalagda: listings published with a Publicera
 * från still ahead (UTH-402). The later stages are not built yet. The filter
 * row above the tabs applies to every tab and stays set across them (UTH-405).
 */
export function BostadPage() {
  const { value, basePath } = useRouteTab(BOSTAD_TABS, 'publicera')
  const { filters, setFilter, clearFilters } = useBostadFilters()
  // Same query as the tables (React Query dedupes); here for the counts,
  // which stay hidden until the list has loaded, and the filter options.
  const { toPublish, scheduled, totals, options, filtered } =
    useFilteredVacantApartments()

  const tabs = useMemo(() => {
    // Only the two tabs this list feeds have a count; filtered, it reads
    // "shown av total".
    const badge = (shown: number, total: number) => ({
      count: shown,
      countLabel: filtered ? `${shown} av ${total}` : undefined,
    })
    const badges: Partial<
      Record<string, { count: number; countLabel?: string }>
    > = totals
      ? {
          publicera: badge(toPublish.length, totals.toPublish),
          schemalagda: badge(scheduled.length, totals.scheduled),
        }
      : {}
    return BOSTAD_TABS.map((tab) => ({ ...tab, ...badges[tab.value] }))
  }, [toPublish, scheduled, totals, filtered])

  return (
    <div className="space-y-6 p-6">
      <h1 className="text-3xl font-bold">Bostad</h1>
      <BostadFilterBar
        filters={filters}
        options={options}
        onChange={setFilter}
        onClear={clearFilters}
      />
      <SegmentedTabs tabs={tabs} value={value} basePath={basePath} />
      {value === 'publicera' ? (
        <VacantApartmentsTable />
      ) : value === 'schemalagda' ? (
        <ScheduledListingsTable />
      ) : (
        <p className="py-8 text-center text-muted-foreground">
          Inget innehåll ännu
        </p>
      )}
    </div>
  )
}
