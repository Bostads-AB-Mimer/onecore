import { useMutation, useQueryClient } from '@tanstack/react-query'

import { listsService, type ListId } from '@/services/api/core/listsService'

import { listSettingsKey } from './useListSettings'

export function useSaveListRecipient(listId: ListId) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (recipient: string) =>
      listsService.updateRecipient(listId, recipient),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: listSettingsKey(listId) }),
  })
}
