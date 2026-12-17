import { useQuery } from '@tanstack/react-query'

import { workOrderService } from '@/services/api/core'

import { ContextType } from '@/shared/types/ui'

import { sortWorkOrdersNewestFirst } from '../lib/sortWorkOrders'

export const useWorkOrders = (id: string, contextType: ContextType) => {
  const getWorkOrdersFn = () => {
    switch (contextType) {
      case 'property':
        // id = property id
        return workOrderService.getWorkOrderForProperty(id)
      case 'building':
        // id = building code
        return workOrderService.getWorkOrdersForBuilding(id)
      // Staircase is currently bsent
      // as there is no staircase-specific work order endpoint to fetch errands for .
      case 'residence':
      case 'facility':
      case 'parkingSpace':
        // id = rental object code
        return workOrderService.getWorkOrdersForResidence(id)
      case 'tenant':
        // id = contact code
        return workOrderService.getWorkOrdersByContactCode(id)
      case 'maintenanceUnit':
        // id = maintenance unit code
        return workOrderService.getWorkOrdersForMaintenanceUnit(id)
    }
  }

  // Only enable query for implemented context types
  const isImplemented =
    contextType === 'property' ||
    contextType === 'building' ||
    contextType === 'residence' ||
    contextType === 'facility' ||
    contextType === 'parkingSpace' ||
    contextType === 'tenant' ||
    contextType === 'maintenanceUnit'

  const workOrdersQuery = useQuery({
    queryKey: ['workOrders', contextType, id],
    queryFn: getWorkOrdersFn,
    // Sorted here so every work order list, and the first rows the table
    // shows before "Visa fler", is newest first across Odoo and Xpand.
    // `?? []`: getWorkOrdersFn has no case for the context types that are
    // never enabled, so its type allows undefined.
    select: (orders) => sortWorkOrdersNewestFirst(orders ?? []),
    enabled: isImplemented,
  })

  return {
    workOrders: workOrdersQuery.data ?? [],
    isLoading: workOrdersQuery.isLoading,
    error: workOrdersQuery.error,
  }
}
