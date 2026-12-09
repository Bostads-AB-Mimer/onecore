import { useMutation, useQueryClient } from '@tanstack/react-query'

import { listsService, type ListId } from '@/services/api/core/listsService'

import { ListsApiError } from '../lib/listMessages'
import { listSettingsKey } from './useListSettings'

/** Sends the list to the recipient the user confirmed. */
export function useSendList(listId: ListId) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (confirmedRecipient: string) =>
      listsService.send(listId, confirmedRecipient),
    onError: (error) => {
      // A colleague saved another recipient: show the current one.
      if (
        error instanceof ListsApiError &&
        error.reason === 'recipient-changed'
      )
        queryClient.invalidateQueries({ queryKey: listSettingsKey(listId) })
    },
  })
}
