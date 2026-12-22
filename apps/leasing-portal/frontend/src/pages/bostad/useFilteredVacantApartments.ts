import { useMemo } from 'react'

import {
  filterVacantApartments,
  isFiltered,
  vacantApartmentFilterOptions,
} from './filters'
import { splitVacantApartments } from './scheduled'
import { useBostadFilters } from './useBostadFilters'
import {
  useVacantApartments,
  type VacantApartment,
} from './useVacantApartments'

const NO_ROWS: VacantApartment[] = []

/**
 * The vacant-apartments list split into the Publicera and Schemalagda tabs
 * and narrowed by the Bostad filters and search in the URL (UTH-384). Filtered in the browser: the
 * whole list is already loaded for both tabs, and the options come from it.
 * totals are the unfiltered tab sizes, undefined until the list has loaded.
 */
export function useFilteredVacantApartments() {
  const { data, isPending, isError, error } = useVacantApartments()
  const { filters } = useBostadFilters()
  const filtered = isFiltered(filters)
  const searched = filters.search !== null

  const lists = useMemo(() => {
    if (!data) {
      return {
        toPublish: NO_ROWS,
        scheduled: NO_ROWS,
        totals: undefined,
        options: vacantApartmentFilterOptions(NO_ROWS),
      }
    }
    const split = splitVacantApartments(data)
    return {
      toPublish: filterVacantApartments(split.toPublish, filters),
      scheduled: filterVacantApartments(split.scheduled, filters),
      totals: {
        toPublish: split.toPublish.length,
        scheduled: split.scheduled.length,
      },
      options: vacantApartmentFilterOptions(data),
    }
  }, [data, filters])

  return { ...lists, filtered, searched, isPending, isError, error }
}
