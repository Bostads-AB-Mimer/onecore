import { describe, expect, it } from 'vitest'

import {
  formatContactSearchAddress,
  formatContactSearchName,
} from './formatting'

describe('formatContactSearchName', () => {
  it('shows the name of a hit', () => {
    expect(
      formatContactSearchName({
        fullName: 'Anna Andersson',
        protectedIdentity: false,
      })
    ).toBe('Anna Andersson')
  })

  it('shows a label instead of the hidden name of a protected identity', () => {
    expect(
      formatContactSearchName({ fullName: '', protectedIdentity: true })
    ).toBe('Skyddad identitet')
  })

  it('shows a dash when Xpand has no name', () => {
    expect(
      formatContactSearchName({ fullName: '', protectedIdentity: false })
    ).toBe('-')
  })
})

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
