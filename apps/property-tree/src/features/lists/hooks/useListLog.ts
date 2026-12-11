import { useQuery } from '@tanstack/react-query'

import { listsService, type ListId } from '@/services/api/core/listsService'

import { listSettingsKey } from './useListSettings'

// Under the settings key, so saving a recipient (which invalidates the
// settings) refreshes the log too.
export const listLogKey = (listId: ListId) => [
  ...listSettingsKey(listId),
  'log',
]

/** The list's change log, newest first. */
export function useListLog(listId: ListId) {
  return useQuery({
    queryKey: listLogKey(listId),
    queryFn: () => listsService.getLog(listId),
  })
}
