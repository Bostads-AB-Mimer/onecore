import { describe, expect, it, vi } from 'vitest'

import { rentRowSearchHint } from './rentRowSearchHint'

// The filters hook module reads the URL and the API client; only its
// constant is needed here
vi.mock('@/entities/lease/hooks/useLeaseRentRowFilters', () => ({
  MIN_RENT_ROW_SEARCH_LENGTH: 3,
}))

describe('rentRowSearchHint', () => {
  it('gives no hint for an empty box or during a lookup', () => {
    expect(rentRowSearchHint(false, '  ')).toBeUndefined()
    expect(rentRowSearchHint(true, 'P12')).toBeUndefined()
  })

  it('says a search of one or two characters is too short', () => {
    expect(rentRowSearchHint(false, 'P1')).toBe(
      'Skriv minst 3 tecken för att söka'
    )
    expect(rentRowSearchHint(false, ' 7 ')).toBe(
      'Skriv minst 3 tecken för att söka'
    )
  })

  it('explains Enter once the search is long enough', () => {
    expect(rentRowSearchHint(false, 'P12')).toMatch(/^Tryck Enter/)
  })
})
