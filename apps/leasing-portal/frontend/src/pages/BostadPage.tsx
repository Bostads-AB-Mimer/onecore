import { useMemo } from 'react'
import { SegmentedTabs, useRouteTab } from '@onecore/ui'

import { ScheduledListingsTable } from './bostad/ScheduledListingsTable'
import { splitVacantApartments } from './bostad/scheduled'
import { useVacantApartments } from './bostad/useVacantApartments'
import { VacantApartmentsTable } from './bostad/VacantApartmentsTable'

// Publicera: apartments without a listing or with a draft. Schemalagda:
// listings published with a Publicera från still ahead (UTH-402).
export const BOSTAD_TABS = [
  { value: 'publicera', label: 'Publicera' },
  { value: 'schemalagda', label: 'Schemalagda' },
] as const

/** The Bostad landing page: apartments to publish and scheduled listings. */
export function BostadPage() {
  const { value, basePath } = useRouteTab(BOSTAD_TABS, 'publicera')
  // Same query as the tables (React Query dedupes); only for the counts,
  // which stay hidden until the list has loaded.
  const { data } = useVacantApartments()

  const tabs = useMemo(() => {
    const split = data ? splitVacantApartments(data) : undefined
    return BOSTAD_TABS.map((tab) => ({
      ...tab,
      count:
        split &&
        (tab.value === 'publicera'
          ? split.toPublish.length
          : split.scheduled.length),
    }))
  }, [data])

  return (
    <div className="space-y-6 p-6">
      <h1 className="text-3xl font-bold">Bostad</h1>
      <SegmentedTabs tabs={tabs} value={value} basePath={basePath} />
      {value === 'schemalagda' ? (
        <ScheduledListingsTable />
      ) : (
        <VacantApartmentsTable />
      )}
    </div>
  )
}
