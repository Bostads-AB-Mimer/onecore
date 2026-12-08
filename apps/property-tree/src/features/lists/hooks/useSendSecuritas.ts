import { useMutation, useQueryClient } from '@tanstack/react-query'

import { listsService } from '@/services/api/core/listsService'

import { ListsApiError } from '../lib/listMessages'
import { securitasSettingsKey } from './useSecuritasSettings'

/** Sends the list to the recipient the user confirmed. */
export function useSendSecuritas() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (confirmedRecipient: string) =>
      listsService.sendSecuritas(confirmedRecipient),
    onError: (error) => {
      // A colleague saved another recipient: show the current one.
      if (
        error instanceof ListsApiError &&
        error.reason === 'recipient-changed'
      )
        queryClient.invalidateQueries({ queryKey: securitasSettingsKey })
    },
  })
}
