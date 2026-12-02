import { describe, expect, it } from 'vitest'

import { formatContactSearchAddress } from './formatting'

describe('formatContactSearchAddress', () => {
  it('formats street, postal code and city on one line', () => {
    expect(
      formatContactSearchAddress({
        street: 'Testgatan 1',
        postalCode: '72345',
        city: 'Västerås',
      })
    ).toBe('Testgatan 1, 72345 Västerås')
  })

  it('leaves out the parts Xpand does not have', () => {
    expect(
      formatContactSearchAddress({
        street: null,
        postalCode: '72345',
        city: 'Västerås',
      })
    ).toBe('72345 Västerås')
    expect(
      formatContactSearchAddress({
        street: 'Testgatan 1',
        postalCode: null,
        city: '  ',
      })
    ).toBe('Testgatan 1')
  })

  it('shows a dash when there is no address', () => {
    expect(formatContactSearchAddress(null)).toBe('-')
    expect(
      formatContactSearchAddress({ street: '', postalCode: null, city: null })
    ).toBe('-')
  })
})
