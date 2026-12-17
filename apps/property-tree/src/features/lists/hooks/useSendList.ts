import { useMutation, useQueryClient } from '@tanstack/react-query'

import { ApiError } from '@/services/api/core/apiError'
import { listsService, type ListId } from '@/services/api/core/listsService'

import { listSettingsKey } from './useListSettings'

/** Sends the list to the recipient the user confirmed. */
export function useSendList(listId: ListId) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (confirmedRecipient: string) =>
      listsService.send(listId, confirmedRecipient),
    onError: (error) => {
      // A colleague saved another recipient: show the current one.
      if (error instanceof ApiError && error.code === 'recipient-changed')
        queryClient.invalidateQueries({ queryKey: listSettingsKey(listId) })
    },
  })
}
