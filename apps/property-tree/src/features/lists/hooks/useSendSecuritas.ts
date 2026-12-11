import { useMutation, useQueryClient } from '@tanstack/react-query'

import { ApiError } from '@/services/api/core/apiError'
import { listsService } from '@/services/api/core/listsService'

import { securitasSettingsKey } from './useSecuritasSettings'

/** Sends the list to the recipient the user confirmed. */
export function useSendSecuritas() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (confirmedRecipient: string) =>
      listsService.sendSecuritas(confirmedRecipient),
    onError: (error) => {
      // A colleague saved another recipient: show the current one.
      if (error instanceof ApiError && error.code === 'recipient-changed')
        queryClient.invalidateQueries({ queryKey: securitasSettingsKey })
    },
  })
}
