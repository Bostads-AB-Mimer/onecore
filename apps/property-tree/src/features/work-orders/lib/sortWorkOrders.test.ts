import { describe, expect, it } from 'vitest'

import type { WorkOrder } from '@/services/api/core'

import { sortWorkOrdersNewestFirst } from './sortWorkOrders'

// Only the fields the sort reads; the cast keeps the fixtures small
const order = (
  code: string,
  registered: string,
  tag: WorkOrder['_tag'] = 'internal'
) => ({ _tag: tag, code, registered }) as unknown as WorkOrder

const codes = (orders: WorkOrder[]) => orders.map((o) => o.code)

describe('sortWorkOrdersNewestFirst', () => {
  it('mixes Odoo and Xpand orders newest created first', () => {
    const sorted = sortWorkOrdersNewestFirst([
      order('od-1', '2026-10-13T08:00:00Z'),
      order('od-2', '2026-09-26T08:00:00Z'),
      order('26-1', '2026-10-12T08:00:00Z', 'external'),
      order('26-2', '2026-08-15T08:00:00Z', 'external'),
    ])

    expect(codes(sorted)).toEqual(['od-1', '26-1', 'od-2', '26-2'])
  })

  it('keeps the original order for orders created at the same time', () => {
    const sorted = sortWorkOrdersNewestFirst([
      order('od-1', '2026-10-01T08:00:00Z'),
      order('26-1', '2026-10-01T08:00:00Z', 'external'),
    ])

    expect(codes(sorted)).toEqual(['od-1', '26-1'])
  })

  it('puts an order with an unreadable date last', () => {
    const sorted = sortWorkOrdersNewestFirst([
      order('od-1', ''),
      order('26-1', '2026-10-01T08:00:00Z', 'external'),
    ])

    expect(codes(sorted)).toEqual(['26-1', 'od-1'])
  })

  it('does not change the list it is given', () => {
    const orders = [
      order('od-1', '2026-01-01T08:00:00Z'),
      order('od-2', '2026-02-01T08:00:00Z'),
    ]
    sortWorkOrdersNewestFirst(orders)

    expect(codes(orders)).toEqual(['od-1', 'od-2'])
  })
})
