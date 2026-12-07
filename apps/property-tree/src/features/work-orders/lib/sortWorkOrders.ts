import type { WorkOrder } from '@/services/api/core'

// An unparseable date sorts as the oldest, so it can't push real orders down
const registeredTime = (order: WorkOrder) => {
  const time = Date.parse(order.registered)
  return Number.isNaN(time) ? 0 : time
}

/**
 * Odoo and Xpand work orders come back as two lists. Merge them newest
 * created first, so a new order is never hidden below older ones from the
 * other system. Orders created at the same time keep their original order.
 */
export function sortWorkOrdersNewestFirst(orders: WorkOrder[]): WorkOrder[] {
  return [...orders].sort((a, b) => registeredTime(b) - registeredTime(a))
}
