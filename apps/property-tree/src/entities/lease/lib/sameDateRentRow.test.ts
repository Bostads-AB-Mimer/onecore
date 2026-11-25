import { describe, expect, it } from 'vitest'

import { isSameDateRentRow } from './sameDateRentRow'

describe('isSameDateRentRow', () => {
  it('matches a row that starts and ends on the same day', () => {
    expect(isSameDateRentRow({ from: '2026-11-01', to: '2026-11-01' })).toBe(
      true
    )
  })

  it('does not match a row that ends on a later day', () => {
    expect(isSameDateRentRow({ from: '2026-11-01', to: '2026-11-30' })).toBe(
      false
    )
  })

  it('does not match an open-ended row', () => {
    expect(isSameDateRentRow({ from: '2026-11-01', to: null })).toBe(false)
  })

  it('does not match when both dates are missing', () => {
    expect(isSameDateRentRow({ from: null, to: null })).toBe(false)
  })
})
