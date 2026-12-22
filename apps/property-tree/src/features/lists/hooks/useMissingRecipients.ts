import { useQueries } from '@tanstack/react-query'

import { listsService } from '@/services/api/core/listsService'

import { LIST_CARDS } from '../lib/listDefinitions'
import { listSettingsKey } from './useListSettings'

/**
 * How many lists have no recipient yet. Shares the cache with
 * useListSettings, so the cards and this count ask core once per list.
 * Lists still loading or failing to load are not counted.
 */
export function useMissingRecipients(): number {
  const results = useQueries({
    queries: LIST_CARDS.map((list) => ({
      queryKey: listSettingsKey(list.id),
      queryFn: () => listsService.getSettings(list.id),
    })),
  })
  return results.filter((r) => r.isSuccess && !r.data?.recipient).length
}
