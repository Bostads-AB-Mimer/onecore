// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ContextType } from '@/shared/types/ui'

import { linkToOdooCreateMaintenanceRequestForContext } from './odooUtils'

const openedContext = (type: string) => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null)

  linkToOdooCreateMaintenanceRequestForContext(
    ContextType.MaintenanceUnit,
    'LINDAREN 2',
    { type, code: 'X' }
  )

  // VITE_ODOO_URL may be empty, which leaves a relative URL
  const url = new URL(String(open.mock.calls[0][0]), 'http://localhost')
  return JSON.parse(url.searchParams.get('context') ?? '')
}

describe('linkToOdooCreateMaintenanceRequestForContext, maintenance unit', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('fills in Skyddsrum and the unit for a skyddsrum', () => {
    expect(openedContext('Skyddsrum')).toEqual({
      default_space_caption: 'Skyddsrum',
      default_search_type: 'propertyName',
      default_search_value: 'LINDAREN 2',
      default_maintenance_unit_code: 'X',
    })
  })

  it('keeps Tvättstuga for a laundry room', () => {
    expect(openedContext('Tvättstuga').default_space_caption).toBe('Tvättstuga')
  })

  it('falls back to Övrigt for an unmapped unit type', () => {
    expect(openedContext('Undercentral Värme').default_space_caption).toBe(
      'Övrigt'
    )
  })
})
