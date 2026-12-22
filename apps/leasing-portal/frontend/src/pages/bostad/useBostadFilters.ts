import { useCallback, useMemo, useRef } from 'react'
import { isValid, parseISO } from 'date-fns'
import { useLocation, useSearchParams } from 'react-router-dom'

import { BOSTAD_FILTER_KEYS, type BostadFilters } from './filters'

// A link can carry any text for a day. Only a real yyyy-MM-dd day is kept:
// the filter bar formats these values and throws on an invalid one.
const asDay = (value: string | null) =>
  value && /^\d{4}-\d{2}-\d{2}$/.test(value) && isValid(parseISO(value))
    ? value
    : null

/** The Bostad filters, kept in the URL (search, area, district, publishedFrom,
 * publishedTo) so they survive a tab switch and can be linked to. */
export function useBostadFilters() {
  const [searchParams, setSearchParams] = useSearchParams()
  // Kept like SegmentedTabs keeps it: a filter change stays on the same page.
  const { state } = useLocation()

  // react-router hands a functional setSearchParams the params of the last
  // render, so two setFilter calls in one event (the Publicerad period sets
  // both ends) would drop the first. Each call builds on this instead; the
  // next render resets it to the URL.
  const latest = useRef(searchParams)
  latest.current = searchParams

  const filters = useMemo<BostadFilters>(() => {
    const read = (key: keyof BostadFilters) =>
      searchParams.get(key)?.trim() || null
    return {
      search: read('search'),
      area: read('area'),
      district: read('district'),
      publishedFrom: asDay(read('publishedFrom')),
      publishedTo: asDay(read('publishedTo')),
    }
  }, [searchParams])

  const setFilter = useCallback(
    (
      key: (typeof BOSTAD_FILTER_KEYS)[number],
      value: string | null,
      options?: { replace?: boolean }
    ) => {
      const next = new URLSearchParams(latest.current)
      if (value === null || value === '') next.delete(key)
      else next.set(key, value)
      // A narrower list starts on its first page.
      next.delete('page')
      latest.current = next
      setSearchParams(next, { state, replace: options?.replace })
    },
    [setSearchParams, state]
  )

  const clearFilters = useCallback(() => {
    const next = new URLSearchParams(latest.current)
    for (const key of BOSTAD_FILTER_KEYS) next.delete(key)
    next.delete('page')
    latest.current = next
    setSearchParams(next, { state })
  }, [setSearchParams, state])

  return { filters, setFilter, clearFilters }
}
