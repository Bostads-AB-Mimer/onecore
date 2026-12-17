import { skipToken, useQuery } from '@tanstack/react-query'

import {
  type KvvAreaResolveParams,
  kvvAreaService,
  type PropertyKvvAreaLookup,
} from '@/services/api/core'

import { KVV_AREA_RESOLVE_QUERY_KEY } from '../lib/queryKeys'

export type KvvAreasResult = {
  areas: PropertyKvvAreaLookup[]
  isLoading: boolean
  isError: boolean
}

/** KVV-area of one location (rental object or building). */
export const useKvvAreaResolve = (location: KvvAreaResolveParams | undefined) =>
  useQuery({
    queryKey: [KVV_AREA_RESOLVE_QUERY_KEY, location],
    queryFn: location ? () => kvvAreaService.resolve(location) : skipToken,
  })

/**
 * All distinct KVV-areas of a property, default first. A split property also
 * lists the areas of its buildings' exceptions. Shares the resolve key prefix
 * so the same mutations invalidate it.
 */
export const usePropertyKvvAreas = (propertyCode: string): KvvAreasResult => {
  const { data, isLoading, isError } = useQuery({
    queryKey: [KVV_AREA_RESOLVE_QUERY_KEY, 'property', propertyCode],
    queryFn: () => kvvAreaService.resolveProperty(propertyCode),
  })
  return { areas: data ?? [], isLoading, isError }
}
