import { ApiError, GET, POST } from './baseApi'
import type { components, paths } from './generated/api-types'

export type LeaseRentRow = components['schemas']['LeaseRentRowListItem']
export type LeaseRentRowsResponse =
  components['schemas']['LeaseRentRowsResponse']

export type LeaseRentRowLookupResponse =
  components['schemas']['LeaseRentRowLookupResponse']
export type LeaseRentRowsRefreshResponse =
  components['schemas']['LeaseRentRowsRefreshResponse']

export type LeaseRentRowsQueryParams = NonNullable<
  paths['/leases/rent-rows']['get']['parameters']['query']
>
export type LeaseRentRowStatusFilter = NonNullable<
  LeaseRentRowsQueryParams['status']
>[number]
export type LeaseRentRowCategoryFilter = NonNullable<
  LeaseRentRowsQueryParams['category']
>[number]
export type LeaseRentRowKindFilter = NonNullable<
  LeaseRentRowsQueryParams['filter']
>
export type LeaseRentRowSort = NonNullable<LeaseRentRowsQueryParams['sort']>
export type LeaseRentRowSortDir = NonNullable<LeaseRentRowsQueryParams['dir']>

async function list(
  params: Omit<LeaseRentRowsQueryParams, 'page' | 'limit'>,
  page: number,
  limit: number
): Promise<LeaseRentRowsResponse> {
  const { data, error, response } = await GET('/leases/rent-rows', {
    params: { query: { ...params, page, limit } },
  })

  if (error)
    throw new ApiError(response.status, 'rent row list failed', error.error)

  return data
}

async function lookup(q: string): Promise<LeaseRentRowLookupResponse> {
  const { data, error, response } = await GET('/leases/rent-rows/lookup', {
    params: { query: { q } },
  })

  if (error) throw new ApiError(response.status, 'rent row lookup failed')

  return data
}

async function refresh(): Promise<LeaseRentRowsRefreshResponse> {
  const { data, error, response } = await POST('/leases/rent-rows/refresh')

  if (error) throw new ApiError(response.status, 'rent row refresh failed')

  return data
}

async function exportToExcel(
  params: Omit<LeaseRentRowsQueryParams, 'page' | 'limit'>
): Promise<Blob> {
  const { data, error, response } = await GET('/leases/rent-rows/export', {
    params: { query: params },
    parseAs: 'blob',
  })

  if (error)
    throw new ApiError(response.status, 'rent row export failed', error.error)

  // openapi-typescript types binary responses as `string`, but parseAs:'blob'
  // makes openapi-fetch return an actual Blob at runtime.
  return data as unknown as Blob
}

export const leaseRentRowService = {
  list,
  lookup,
  refresh,
  exportToExcel,
}
