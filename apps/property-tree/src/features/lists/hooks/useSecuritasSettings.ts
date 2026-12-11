import { useQuery } from '@tanstack/react-query'

import { listsService } from '@/services/api/core/listsService'

export const securitasSettingsKey = ['lists', 'securitas', 'settings']

export function useSecuritasSettings() {
  return useQuery({
    queryKey: securitasSettingsKey,
    queryFn: listsService.getSecuritasSettings,
  })
}
