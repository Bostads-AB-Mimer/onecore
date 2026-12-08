import { useMutation, useQueryClient } from '@tanstack/react-query'

import { listsService } from '@/services/api/core/listsService'

import { securitasSettingsKey } from './useSecuritasSettings'

export function useSaveSecuritasRecipient() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (recipient: string) =>
      listsService.updateSecuritasRecipient(recipient),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: securitasSettingsKey }),
  })
}
