import { useMemo } from 'react'
import { SegmentedTabs, useRouteTab } from '@onecore/ui'

import { ScheduledListingsTable } from './bostad/ScheduledListingsTable'
import { BOSTAD_TABS } from './poangsatt/stages'
import { splitVacantApartments } from './bostad/scheduled'
import { useVacantApartments } from './bostad/useVacantApartments'
import { VacantApartmentsTable } from './bostad/VacantApartmentsTable'

/**
 * The Bostad landing page, one tab per stage. Publicera: apartments without a
 * listing or with a draft. Schemalagda: listings published with a Publicera
 * från still ahead (UTH-402). The later stages are not built yet.
 */
export function BostadPage() {
  const { value, basePath } = useRouteTab(BOSTAD_TABS, 'publicera')
  // Same query as the tables (React Query dedupes); only for the counts,
  // which stay hidden until the list has loaded.
  const { data } = useVacantApartments()

  const tabs = useMemo(() => {
    const split = data ? splitVacantApartments(data) : undefined
    // Only the two tabs this list feeds have a count.
    const counts: Partial<Record<string, number>> = split
      ? {
          publicera: split.toPublish.length,
          schemalagda: split.scheduled.length,
        }
      : {}
    return BOSTAD_TABS.map((tab) => ({ ...tab, count: counts[tab.value] }))
  }, [data])

  return (
    <div className="space-y-6 p-6">
      <h1 className="text-3xl font-bold">Bostad</h1>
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
