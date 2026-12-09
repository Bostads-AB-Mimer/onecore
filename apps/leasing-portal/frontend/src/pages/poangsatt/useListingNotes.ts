import { toast } from '@onecore/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { BffRequestError, describeBffError } from '../../api/errors'
import { useLeasingHost } from '../../host/useLeasingHost'
import type { paths } from '../../api/generated/api-types'

export type ListingNote =
  paths['/bostad/listings/{listingId}/notes']['get']['responses'][200]['content']['application/json']['content'][number]

export const listingNotesQueryKey = (listingId: string) => [
  'leasing',
  'bostad',
  'listing',
  listingId,
  'notes',
]

/** The notes on a listing, in the order the BFF returns them. */
export function useListingNotes(listingId: string) {
  const { api } = useLeasingHost()

  return useQuery({
    queryKey: listingNotesQueryKey(listingId),
    queryFn: async (): Promise<ListingNote[]> => {
      const { data, response } = await api.GET(
        '/bostad/listings/{listingId}/notes',
        { params: { path: { listingId } } }
      )
      if (!data) throw new BffRequestError(response.status)
      return data.content
    },
  })
}

/** Marks the listing's notes stale after a write, and words a failed write in
 * a toast. The caller keeps the typed text on failure. */
function useNoteMutationCallbacks(listingId: string, errorTitle: string) {
  const queryClient = useQueryClient()

  return {
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: listingNotesQueryKey(listingId),
      }),
    onError: (error: unknown) => {
      toast({
        title: errorTitle,
        description: describeBffError(error),
        variant: 'destructive',
      })
    },
  }
}

/** Adds a note, written by the signed-in user, to the listing. */
export function useAddListingNote(listingId: string) {
  const { api } = useLeasingHost()

  return useMutation({
    mutationFn: async (comment: string) => {
      const { data, response } = await api.POST(
        '/bostad/listings/{listingId}/notes',
        { params: { path: { listingId } }, body: { comment } }
      )
      if (!data) throw new BffRequestError(response.status)
      return data.content
    },
    ...useNoteMutationCallbacks(listingId, 'Kunde inte spara noteringen'),
  })
}

export interface UpdateListingNoteInput {
  noteId: number
  comment: string
}

/** Replaces the text of one of the signed-in user's notes. */
export function useUpdateListingNote(listingId: string) {
  const { api } = useLeasingHost()

  return useMutation({
    mutationFn: async ({ noteId, comment }: UpdateListingNoteInput) => {
      const { data, response } = await api.PUT(
        '/bostad/listings/{listingId}/notes/{noteId}',
        {
          params: { path: { listingId, noteId: String(noteId) } },
          body: { comment },
        }
      )
      if (!data) throw new BffRequestError(response.status)
      return data.content
    },
    ...useNoteMutationCallbacks(listingId, 'Kunde inte spara noteringen'),
  })
}

/** Deletes one of the signed-in user's notes. */
export function useRemoveListingNote(listingId: string) {
  const { api } = useLeasingHost()

  return useMutation({
    mutationFn: async (noteId: number) => {
      const { response } = await api.DELETE(
        '/bostad/listings/{listingId}/notes/{noteId}',
        { params: { path: { listingId, noteId: String(noteId) } } }
      )
      if (!response.ok) throw new BffRequestError(response.status)
    },
    ...useNoteMutationCallbacks(listingId, 'Kunde inte ta bort noteringen'),
  })
}

export interface SetNotePinInput {
  noteId: number
  pinned: boolean
}

/** Pins or unpins a note for the signed-in user. Pins are personal, and any
 * note on the listing can be pinned. */
export function useSetNotePin(listingId: string) {
  const { api } = useLeasingHost()

  return useMutation({
    mutationFn: async ({ noteId, pinned }: SetNotePinInput) => {
      const params = { params: { path: { listingId, noteId: String(noteId) } } }
      const { response } = pinned
        ? await api.PUT(
            '/bostad/listings/{listingId}/notes/{noteId}/pin',
            params
          )
        : await api.DELETE(
            '/bostad/listings/{listingId}/notes/{noteId}/pin',
            params
          )
      if (!response.ok) throw new BffRequestError(response.status)
    },
    ...useNoteMutationCallbacks(
      listingId,
      'Kunde inte ändra pinningen av noteringen'
    ),
  })
}
