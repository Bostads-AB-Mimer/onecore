import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'

import type { RentalObjectDetails } from '@/services/api/core/propertyTreeService'
import { propertyTreeService } from '@/services/api/core/propertyTreeService'

export type { RentalObjectDetails }

// Rent and comments change more often than the hierarchy does, so these get a
// shorter life than the structure's ten minutes.
const DETAILS_STALE_TIME = 5 * 60 * 1000

const EMPTY: ReadonlyMap<string, RentalObjectDetails> = new Map()

/**
 * Grundhyra, BRA, annan information och anläggnings-ID for the drawn page's
 * rows, keyed by rental id. Scoped by the page's rentalIds rather than the
 * applied selection — a district-wide scope shipped thousands of rows for a
 * 50-row page. A future sort on rent needs the whole scope back.
 *
 * /rental-objects/search now takes includeDetails=true, which returns the same
 * values with each row. This page doesn't use it yet: the flag looks details
 * up per call, uncached, while this endpoint reads a per-property cache.
 * Switching means weighing that cost; then this hook and its endpoint go.
 */
export function useRentalObjectDetails(
  rentalIds: string[]
): ReadonlyMap<string, RentalObjectDetails> {
  const query = useQuery({
    queryKey: ['rentalObjectDetails', rentalIds],
    queryFn: () => propertyTreeService.getRentalObjectDetails({ rentalIds }),
    enabled: rentalIds.length > 0,
    staleTime: DETAILS_STALE_TIME,
    gcTime: DETAILS_STALE_TIME,
  })

  // Stable identity: the column memos and the table below rebuild on it.
  return useMemo(
    () =>
      query.data
        ? new Map(query.data.map((d) => [d.rentalId, d] as const))
        : EMPTY,
    [query.data]
  )
}
