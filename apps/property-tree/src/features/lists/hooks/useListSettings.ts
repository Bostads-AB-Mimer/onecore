import { useQuery } from '@tanstack/react-query'

import { listsService, type ListId } from '@/services/api/core/listsService'

export const listSettingsKey = (listId: ListId) => ['lists', listId, 'settings']

export function useListSettings(listId: ListId) {
  return useQuery({
    queryKey: listSettingsKey(listId),
    queryFn: () => listsService.getSettings(listId),
  })
}
