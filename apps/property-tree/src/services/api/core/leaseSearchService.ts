import { ApiError, GET } from './baseApi'
import type { components } from './generated/api-types'

export type LeaseSearchResult = components['schemas']['LeaseSearchResult']
export type PaginationMeta = components['schemas']['PaginationMeta']
export type PaginationLinks = components['schemas']['PaginationLinks']

export type PaginatedResponse<T> = {
  content: T[]
  _meta: PaginationMeta
  _links: PaginationLinks[]
}

export type LeaseStatusFilter =
  | 'current'
  | 'upcoming'
  | 'abouttoend'
  | 'ended'
  | 'preliminaryterminated'
  | 'pendingsignature'
  | 'notsent'

export type LeaseSearchQueryParams = {
  q?: string
  name?: string
  objectType?: string[]
  status?: LeaseStatusFilter[]
  leaseType?: LeaseSearchResult['leaseType'][]
  parkingSpaceType?: string[]
  startDateFrom?: string
  startDateTo?: string
  endDateFrom?: string
  endDateTo?: string
  createdDateFrom?: string
  createdDateTo?: string
  property?: string[]
  buildingCodes?: string[]
  areaCodes?: string[]
  districtNames?: string[]
  buildingManager?: string[]
  sortBy?:
    | 'leaseStartDate'
    | 'lastDebitDate'
    | 'leaseId'
    | 'address'
    | 'objectType'
    | 'rentalObjectCode'
    | 'tenantName'
    | 'createdAt'
  sortOrder?: 'asc' | 'desc'
}

export type ContactInfo = {
  contactCode: string
  name: string
  phone: string | null
  email: string | null
}

async function search(
  params: LeaseSearchQueryParams,
  page = 1,
  limit = 50
): Promise<PaginatedResponse<LeaseSearchResult>> {
  const { data, error, response } = await GET('/leases/search', {
    params: {
      query: {
        ...params,
        page,
        limit,
      },
    },
  })

  if (error)
    throw new ApiError((response as Response).status, 'lease search failed')

  return {
    content: data.content ?? [],
    _meta: data._meta!,
    _links: data._links ?? [],
  }
}

export type ParkingSpaceType = {
  code: string
  caption: string
}

async function getParkingSpaceTypes(): Promise<ParkingSpaceType[]> {
  const { data, error } = await GET('/leases/parking-space-types', {})

  if (error) throw error

  return (data.content ?? []).map((pt) => ({
    code: pt.code ?? '',
    caption: pt.caption ?? '',
  }))
}

async function getContactsByFilters(
  params: LeaseSearchQueryParams
): Promise<ContactInfo[]> {
  const { data, error } = await GET('/contacts/from-lease-search', {
    params: {
      query: params,
    },
  })

  if (error) throw error

  return data.content ?? []
}

async function exportLeasesToExcel(
  params: LeaseSearchQueryParams
): Promise<Blob> {
  const { data, error } = await GET('/leases/export', {
    params: {
      query: params,
    },
    parseAs: 'blob',
  })

  if (error) throw error

  // openapi-typescript types binary responses as `string`, but parseAs:'blob'
  // makes openapi-fetch return an actual Blob at runtime.
  return data as unknown as Blob
}

export const leaseSearchService = {
  search,
  getParkingSpaceTypes,
  getContactsByFilters,
  exportLeasesToExcel,
}
