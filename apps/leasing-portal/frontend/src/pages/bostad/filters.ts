import type { VacantApartment } from './useVacantApartments'

/** The filter row on the Bostad page. Area is a market area code, district a
 * district name, and the Publicerad ends are Stockholm days (yyyy-MM-dd),
 * both inclusive and each optional. search is the free text of the search box
 * (UTH-384), trimmed. null means "all". */
export type BostadFilters = {
  search: string | null
  area: string | null
  district: string | null
  publishedFrom: string | null
  publishedTo: string | null
}

export const BOSTAD_FILTER_KEYS = [
  'search',
  'area',
  'district',
  'publishedFrom',
  'publishedTo',
] as const satisfies readonly (keyof BostadFilters)[]

export const isFiltered = (filters: BostadFilters): boolean =>
  BOSTAD_FILTER_KEYS.some((key) => filters[key] !== null)

// Publicera från is an instant; the filter compares the Stockholm calendar
// day it falls on, whatever the machine's own time zone.
const stockholmDayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Stockholm',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const stockholmDay = (instant: string): string => {
  const parts = stockholmDayFormat.formatToParts(new Date(instant))
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

const matchesPublished = (
  apartment: VacantApartment,
  from: string | null,
  to: string | null
): boolean => {
  if (from === null && to === null) return true
  // A row with no Publicera från cannot fall inside any period.
  const publishedFrom = apartment.listing?.publishedFrom
  if (!publishedFrom) return false
  // yyyy-MM-dd strings order the same as the days they name.
  const day = stockholmDay(publishedFrom)
  return (from === null || day >= from) && (to === null || day <= to)
}

/** Whether the text, as typed, is in the street, the objektsnummer or the area
 * name (UTH-384). Case-insensitive; a missing field never matches. */
export const matchesSearch = (
  apartment: VacantApartment,
  search: string | null
): boolean => {
  const needle = search?.trim().toLocaleLowerCase('sv')
  if (!needle) return true
  return [
    apartment.address?.street,
    apartment.rentalObjectCode,
    apartment.marketAreaName,
  ].some((text) => text?.toLocaleLowerCase('sv').includes(needle))
}

/** The rows matching every set filter (AND). Rows with no area or district
 * only match while that filter is unset. */
export const filterVacantApartments = (
  rows: VacantApartment[],
  filters: BostadFilters
): VacantApartment[] =>
  rows.filter(
    (row) =>
      matchesSearch(row, filters.search) &&
      (filters.area === null || row.marketAreaCode === filters.area) &&
      (filters.district === null || row.district === filters.district) &&
      matchesPublished(row, filters.publishedFrom, filters.publishedTo)
  )

const bySwedish = (a: string, b: string) => a.localeCompare(b, 'sv')

/** The areas and districts in the loaded rows, each once, in Swedish order.
 * Areas are picked by code and shown by name. */
export const vacantApartmentFilterOptions = (
  rows: VacantApartment[]
): { areas: { code: string; name: string }[]; districts: string[] } => {
  const areas = new Map<string, string>()
  const districts = new Set<string>()
  for (const row of rows) {
    if (row.marketAreaCode && !areas.has(row.marketAreaCode)) {
      areas.set(row.marketAreaCode, row.marketAreaName ?? row.marketAreaCode)
    }
    if (row.district) districts.add(row.district)
  }
  return {
    areas: Array.from(areas, ([code, name]) => ({ code, name })).sort((a, b) =>
      bySwedish(a.name, b.name)
    ),
    districts: Array.from(districts).sort(bySwedish),
  }
}
