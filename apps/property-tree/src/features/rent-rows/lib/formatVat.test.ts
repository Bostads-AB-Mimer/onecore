import { describe, expect, it } from 'vitest'

import { formatVat } from './formatVat'

describe('formatVat', () => {
  it('shows the decimal rate as a percentage', () => {
    // sv-SE puts a non-breaking space before the percent sign
    expect(formatVat(0.25).replace(/\s/g, ' ')).toBe('25 %')
    expect(formatVat(0).replace(/\s/g, ' ')).toBe('0 %')
    expect(formatVat(0.125).replace(/\s/g, ' ')).toBe('12,5 %')
  })
})
