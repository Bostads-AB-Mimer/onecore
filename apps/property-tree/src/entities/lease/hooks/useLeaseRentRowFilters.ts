import { useMemo } from 'react'

import type {
  LeaseRentRowCategoryFilter,
  LeaseRentRowKindFilter,
  LeaseRentRowSort,
  LeaseRentRowSortDir,
  LeaseRentRowStatusFilter,
} from '@/services/api/core/leaseRentRowService'

import { useUrlFilters } from '@/shared/hooks/useUrlFilters'
import { isPersonnummerShaped } from '@/shared/lib/isPersonnummerShaped'

import { nextRentRowSort } from '../lib/rentRowSort'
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

const SORT_VALUES: readonly LeaseRentRowSort[] = [
  'leaseId',
  'contactCode',
  'leaseStatus',
  'category',
  'address',
  'articleCode',
  'label',
  'amount',
  'vat',
  'from',
  // rowId is left out: the table has no row id column
  'to',
]
const isSort = (v: string): v is LeaseRentRowSort =>
  SORT_VALUES.some((s) => s === v)

// Lease and contact numbers are at least 3 characters (P12, 705-...), so a
// shorter search is not sent
export const MIN_RENT_ROW_SEARCH_LENGTH = 3

/** Cards group the rows by lease; the table lists every row on its own. */
export type LeaseRentRowView = 'cards' | 'table'

// URL values: ?vy=tabell, ?sortera=<column>, ?ordning=fallande. Leaving them
// out means cards, lease order and ascending. They are not filters, so
// "Rensa alla filter" keeps them.
const TABLE_VIEW = 'tabell'
const DESCENDING = 'fallande'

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
  const view: LeaseRentRowView =
    urlSearchParams.get('vy') === TABLE_VIEW ? 'table' : 'cards'
  const rawSort = urlSearchParams.get('sortera') ?? ''
  // Sorting splits a lease's rows apart, so only the table sorts
  const sort = view === 'table' && isSort(rawSort) ? rawSort : undefined
  const dir: LeaseRentRowSortDir =
    sort && urlSearchParams.get('ordning') === DESCENDING ? 'desc' : 'asc'

  const params = useMemo<LeaseRentRowsFilterParams>(
    () => ({
      q:
        filters.debouncedSearch &&
        filters.debouncedSearch.length >= MIN_RENT_ROW_SEARCH_LENGTH
          ? filters.debouncedSearch
          : undefined,
      status: selectedStatuses.length > 0 ? selectedStatuses : undefined,
      category: selectedCategories.length > 0 ? selectedCategories : undefined,
      filter: selectedKind,
      sort,
      dir: sort ? dir : undefined,
    }),
    [
      filters.debouncedSearch,
      selectedStatuses,
      selectedCategories,
      selectedKind,
      sort,
      dir,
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
    view,
    setView: (value: LeaseRentRowView) =>
      filters.updateUrlParams({
        vy: value === 'table' ? TABLE_VIEW : undefined,
        page: undefined,
      }),
    sort,
    dir,
    /** Sorts on the column; the sorted column again turns the order around. */
    toggleSort: (column: LeaseRentRowSort) => {
      const next = nextRentRowSort({ sort, dir }, column)
      filters.updateUrlParams({
        sortera: next.sort,
        ordning: next.dir === 'desc' ? DESCENDING : undefined,
        page: undefined,
      })
    },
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
