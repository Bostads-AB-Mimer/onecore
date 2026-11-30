import { MIN_RENT_ROW_SEARCH_LENGTH } from '@/entities/lease/hooks/useLeaseRentRowFilters'

/**
 * The hint under the search box: why a short search shows every row, and
 * what Enter does once the search is long enough. None during a lookup.
 */
export const rentRowSearchHint = (isLookup: boolean, searchInput: string) => {
  if (isLookup) return undefined
  const length = searchInput.trim().length
  if (length === 0) return undefined
  if (length < MIN_RENT_ROW_SEARCH_LENGTH)
    return `Skriv minst ${MIN_RENT_ROW_SEARCH_LENGTH} tecken för att söka`
  return 'Tryck Enter för att visa hela kontraktet eller kontakten, även avslutade kontrakt'
}
