import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import { ApiError } from '@/services/api/core/baseApi'
import {
  leaseRentRowService,
  type LeaseRentRowsQueryParams,
  SetHomeInsuranceEndDateFailed,
} from '@/services/api/core/leaseRentRowService'

export type LeaseRentRowsFilterParams = Omit<
  LeaseRentRowsQueryParams,
  'page' | 'limit'
>

const LEASE_RENT_ROWS_KEY = 'leaseRentRows'
const REFRESH_POLL_MS = 2000

export function useLeaseRentRows(
  params: LeaseRentRowsFilterParams,
  page: number,
  limit: number
) {
  const query = useQuery({
    queryKey: [LEASE_RENT_ROWS_KEY, params, page, limit],
    queryFn: () => leaseRentRowService.list(params, page, limit),
    placeholderData: keepPreviousData,
    // While leasing refreshes its cache, follow the progress
    refetchInterval: (q) =>
      q.state.data?._meta.refreshing ? REFRESH_POLL_MS : false,
    // 503 means the lease list is still loading after a restart
    retry: (failureCount, error) =>
      error instanceof ApiError && error.status === 503 && failureCount < 3,
    retryDelay: () => 30_000,
  })

  return {
    rows: query.data?.content ?? [],
    meta: query.data?._meta,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    failureCount: query.failureCount,
    failureReason: query.failureReason,
  }
}

export function useSetHomeInsuranceEndDate() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (args: {
      leaseId: string
      rowId: string
      endDate: string
      /** The T.o.m. the user saw; the server refuses if it has changed */
      expectedTo: string | null
    }) =>
      leaseRentRowService.setHomeInsuranceEndDate(args.leaseId, {
        rowId: args.rowId,
        endDate: args.endDate,
        expectedTo: args.expectedTo,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [LEASE_RENT_ROWS_KEY] })
      // Lease views (by contact, by rental property) show rent rows too
      queryClient.invalidateQueries({ queryKey: ['leases'] })
    },
    onError: (error: unknown) => {
      // The row changed in the leasing system: reload so the list shows it
      // as it is now before the user tries again
      if (
        error instanceof SetHomeInsuranceEndDateFailed &&
        (error.reason === 'changed-elsewhere' ||
          error.reason === 'row-not-found')
      ) {
        queryClient.invalidateQueries({ queryKey: [LEASE_RENT_ROWS_KEY] })
        queryClient.invalidateQueries({ queryKey: ['leases'] })
      }
    },
  })
}

/** Direct lookup of one lease or contact; disabled while q is null. */
export function useLeaseRentRowLookup(q: string | null) {
  return useQuery({
    queryKey: [LEASE_RENT_ROWS_KEY, 'lookup', q],
    queryFn: () => leaseRentRowService.lookup(q ?? ''),
    enabled: q !== null,
    retry: false,
  })
}

export function useRefreshLeaseRentRows() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => leaseRentRowService.refresh(),
    onSuccess: () => {
      // The list now reports refreshing: true and starts polling
      queryClient.invalidateQueries({ queryKey: [LEASE_RENT_ROWS_KEY] })
    },
  })
}
