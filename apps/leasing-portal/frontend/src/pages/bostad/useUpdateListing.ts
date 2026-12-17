import { toast } from '@onecore/ui'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { BffRequestError, describeBffError } from '../../api/errors'
import { useLeasingHost } from '../../host/useLeasingHost'

import { bostadListingQueryKey } from '../poangsatt/useBostadListing'
import { isScheduled } from './scheduled'
import {
  vacantApartmentsQueryKey,
  type VacantApartment,
} from './useVacantApartments'

// Matches ListingStatus.Active in libs/types/src/enums.ts (not imported here —
// frontends get types via the Swagger schemas exposed by core, see AGENTS.md).
export const LISTING_STATUS_ACTIVE = 1
// Matches ListingStatus.Draft: sent to cancel a scheduled publication.
export const LISTING_STATUS_DRAFT = 5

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

// The only status changes the BFF accepts: publish, or cancel a schedule.
const isStatusChange = (
  status: number
): status is typeof LISTING_STATUS_ACTIVE | typeof LISTING_STATUS_DRAFT =>
  status === LISTING_STATUS_ACTIVE || status === LISTING_STATUS_DRAFT

export function useUpdateListing() {
  const { api } = useLeasingHost()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ listingId, status, ...rest }: UpdateListingInput) => {
      if (status !== undefined && !isStatusChange(status)) {
        throw new Error(`Unsupported listing status change: ${status}`)
      }
      const body = status === undefined ? rest : { ...rest, status }
      const { data, error, response } = await api.PATCH(
        '/bostad/listings/{listingId}',
        { params: { path: { listingId } }, body }
      )
      if (!data) throw new BffRequestError(response.status, error?.error)
      return data.content
    },
    onSuccess: (listing) => {
      // One list feeds both the Publicera and Schemalagda tabs. Publishing
      // now takes the apartment out of it entirely (core drops live
      // listings), so drop the row; a draft or scheduled listing stays,
      // patched in place, and the tabs re-split it. Otherwise the row would
      // show the old state until the next 5-minute refetch.
      queryClient.setQueryData<VacantApartment[]>(
        vacantApartmentsQueryKey,
        (old) =>
          old?.flatMap((a) => {
            if (a.listing?.id !== listing.id) return [a]
            const updated = { ...a, listing }
            const liveNow =
              listing.status === LISTING_STATUS_ACTIVE && !isScheduled(updated)
            return liveNow ? [] : [updated]
          })
      )
      // The listing page shows the same dates. One listing is cheap to
      // refetch, so invalidate it instead of patching its derived shape.
      queryClient.invalidateQueries({
        queryKey: bostadListingQueryKey(String(listing.id)),
      })
    },
    onError: (error) => {
      // The listing went live (or was cancelled) since the list was loaded,
      // so the cached row is stale on either tab.
      if (
        error instanceof BffRequestError &&
        error.code === 'listing-not-scheduled'
      ) {
        queryClient.invalidateQueries({ queryKey: vacantApartmentsQueryKey })
      }
      toast({
        title: 'Kunde inte spara annonsen',
        description: describeBffError(error),
        variant: 'destructive',
      })
    },
  })
}
