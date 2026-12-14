import { toast } from '@onecore/ui'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { BffRequestError, describeBffError } from '../../api/errors'
import { useLeasingHost } from '../../host/useLeasingHost'

import { bostadListingQueryKey } from '../poangsatt/useBostadListing'
import {
  vacantApartmentsQueryKey,
  type VacantApartment,
} from './useVacantApartments'

// Matches ListingStatus.Active in libs/types/src/enums.ts (not imported here —
// frontends get types via the Swagger schemas exposed by core, see AGENTS.md).
export const LISTING_STATUS_ACTIVE = 1

export interface UpdateListingInput {
  listingId: number
  publishedFrom?: string | null
  publishedTo?: string | null
  reviewedAt?: string | null
  reviewedBy?: string | null
  tentativeAvailableFrom?: string | null
  rentalRule?: 'SCORED' | 'NON_SCORED'
  status?: number
}

export function useUpdateListing() {
  const { api } = useLeasingHost()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ listingId, ...body }: UpdateListingInput) => {
      const { data, error, response } = await api.PATCH(
        '/bostad/listings/{listingId}',
        { params: { path: { listingId } }, body }
      )
      if (!data) throw new BffRequestError(response.status, error?.error)
      return data.content
    },
    onSuccess: (listing) => {
      // Publishing (or scheduling) takes the apartment off the Publicera
      // queue entirely (the BFF excludes Active listings), so drop the row
      // instead of patching it in place. Otherwise it would keep showing,
      // now with the wrong status, until the next 5-minute refetch.
      queryClient.setQueryData<VacantApartment[]>(
        vacantApartmentsQueryKey,
        (old) =>
          listing.status === LISTING_STATUS_ACTIVE
            ? old?.filter((a) => a.listing?.id !== listing.id)
            : old?.map((a) =>
                a.listing?.id === listing.id ? { ...a, listing } : a
              )
      )
      // The listing page shows the same dates. One listing is cheap to
      // refetch, so invalidate it instead of patching its derived shape.
      queryClient.invalidateQueries({
        queryKey: bostadListingQueryKey(String(listing.id)),
      })
    },
    onError: (error) => {
      toast({
        title: 'Kunde inte spara annonsen',
        description: describeBffError(error),
        variant: 'destructive',
      })
    },
  })
}
