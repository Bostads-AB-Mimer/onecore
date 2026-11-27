import { useMemo } from 'react'

import type {
  LeaseRentRowCategoryFilter,
  LeaseRentRowKindFilter,
  LeaseRentRowStatusFilter,
} from '@/services/api/core/leaseRentRowService'

import { useUrlFilters } from '@/shared/hooks/useUrlFilters'
import { isPersonnummerShaped } from '@/shared/lib/isPersonnummerShaped'

import {
  type LeaseRentRowsFilterParams,
  useLeaseRentRows,
} from './useLeaseRentRows'

const PAGE_SIZE = 100

const FILTER_KEYS = ['status', 'category', 'filter', 'uppslag'] as const

const STATUS_VALUES: readonly LeaseRentRowStatusFilter[] = [
  'current',
  'upcoming',
  'about-to-end',
  'ended',
  'pending-signature',
  'preliminary-terminated',
  'not-sent',
]
const isStatus = (v: string): v is LeaseRentRowStatusFilter =>
  STATUS_VALUES.some((s) => s === v)

const CATEGORY_VALUES: readonly LeaseRentRowCategoryFilter[] = [
  'residence',
  'parking',
  'commercial',
  'other',
]
const isCategory = (v: string): v is LeaseRentRowCategoryFilter =>
  CATEGORY_VALUES.some((c) => c === v)

const KIND_VALUES: readonly LeaseRentRowKindFilter[] = [
  'homeInsurance',
  'sameDate',
]
const isKind = (v: string): v is LeaseRentRowKindFilter =>
  KIND_VALUES.some((k) => k === v)

/** URL-backed filters, search and pagination for the Avtalsrader page. */
export function useLeaseRentRowFilters() {
  const filters = useUrlFilters({
    filterKeys: FILTER_KEYS,
    pageSize: PAGE_SIZE,
  })
  const { searchParams: urlSearchParams } = filters

  const selectedStatuses = useMemo(
    () => urlSearchParams.getAll('status').filter(isStatus),
    [urlSearchParams]
  )
  const selectedCategories = useMemo(
    () => urlSearchParams.getAll('category').filter(isCategory),
    [urlSearchParams]
  )
  // Set when the user looks up one lease or contact instead of the list.
  // A personnummer is never looked up: the query string reaches request logs.
  const rawLookupQuery = urlSearchParams.get('uppslag')
  const lookupQuery =
    rawLookupQuery && !isPersonnummerShaped(rawLookupQuery)
      ? rawLookupQuery
      : null
  const rawKind = urlSearchParams.get('filter') ?? ''
  const selectedKind = isKind(rawKind) ? rawKind : undefined

  const params = useMemo<LeaseRentRowsFilterParams>(
    () => ({
      // Lease and contact numbers are at least 3 characters (P12, 705-...)
      q:
        filters.debouncedSearch && filters.debouncedSearch.length >= 3
          ? filters.debouncedSearch
          : undefined,
      status: selectedStatuses.length > 0 ? selectedStatuses : undefined,
      category: selectedCategories.length > 0 ? selectedCategories : undefined,
      filter: selectedKind,
    }),
    [
      filters.debouncedSearch,
      selectedStatuses,
      selectedCategories,
      selectedKind,
    ]
  )

  const result = useLeaseRentRows(params, filters.page, PAGE_SIZE)

  const totalPages = result.meta?.totalRecords
    ? Math.ceil(result.meta.totalRecords / PAGE_SIZE)
    : 1

  return {
    ...result,
    params,
    page: filters.page,
    setPage: filters.setPage,
    pageSize: PAGE_SIZE,
    totalPages,
    searchInput: filters.searchInput,
    setSearchInput: filters.setSearchInput,
    selectedStatuses,
    setStatuses: (values: string[]) =>
      filters.setFilterValues('status', values),
    selectedCategories,
    setCategories: (values: string[]) =>
      filters.setFilterValues('category', values),
    selectedKind,
    setKind: (value: string | null) => filters.setFilterValue('filter', value),
    lookupQuery,
    // The search box shows the looked-up value, so ?uppslag and ?search are
    // written in one URL update: two updates would each start from the same
    // old URL, and the URL → input sync would put the old search back.
    /** Returns false, without touching the URL, for a personnummer. */
    openLookup: (value: string): boolean => {
      if (isPersonnummerShaped(value)) return false
      filters.setSearchInput(value)
      filters.updateUrlParams({
        uppslag: value,
        search: value,
        page: undefined,
      })
      return true
    },
    /** Back to the list, filtered on search. */
    closeLookup: (search: string) => {
      filters.setSearchInput(search)
      filters.updateUrlParams({
        uppslag: undefined,
        search: search || undefined,
        page: undefined,
      })
    },
    hasActiveFilters: filters.hasActiveFilters,
    clearFilters: filters.clearFilters,
  }
}
