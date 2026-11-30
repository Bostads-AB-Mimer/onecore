import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import type { LeaseRentRow } from '@/services/api/core/leaseRentRowService'

import { HomeInsuranceEndDateCell } from './HomeInsuranceEndDateCell'

const row = (to: string | null) => ({ to }) as LeaseRentRow // Only `to` is read

describe('HomeInsuranceEndDateCell', () => {
  it('shows the end date, then the badge and the action', () => {
    const html = renderToStaticMarkup(
      createElement(HomeInsuranceEndDateCell, {
        row: row('2027-01-31'),
        badge: createElement('i', null, 'badge'),
        action: createElement('b', null, 'action'),
      })
    )

    expect(html).toMatch(/2027-01-31.*badge.*action/)
  })

  it('shows Tillsvidare for an open-ended row', () => {
    const html = renderToStaticMarkup(
      createElement(HomeInsuranceEndDateCell, { row: row(null) })
    )

    expect(html).toContain('Tillsvidare')
  })
})
