import { useQuery, type UseQueryResult } from '@tanstack/react-query'

import { componentService } from '@/services/api/core/componentService'

export function useComponentActions(
  componentIds: string[]
): UseQueryResult<Map<string, string[]>> {
  const sortedIds = [...componentIds].sort()

  return useQuery({
    queryKey: ['component-actions', ...sortedIds],
    queryFn: async () => {
      const result = await componentService.getActionsByComponentIds(sortedIds)
      return new Map(result.map((entry) => [entry.componentId, entry.actions]))
    },
    enabled: sortedIds.length > 0,
  })
}
