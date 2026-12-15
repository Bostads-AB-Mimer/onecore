import { describe, it, expect } from 'vitest'

import {
  formatKeySystemLabel,
  formatKeySystemTooltip,
} from '@/utils/formatKeySystem'

describe('formatKeySystemLabel', () => {
  it('returns the code', () => {
    expect(
      formatKeySystemLabel({ name: 'Kvarteret Svalan', systemCode: 'KS-123' })
    ).toBe('KS-123')
  })

  it('falls back to the name when the code is blank', () => {
    expect(
      formatKeySystemLabel({ name: ' Kvarteret Svalan ', systemCode: '  ' })
    ).toBe('Kvarteret Svalan')
  })

  it.each([null, undefined])('returns an empty string for %s', (keySystem) => {
    expect(formatKeySystemLabel(keySystem)).toBe('')
  })
})

describe('formatKeySystemTooltip', () => {
  it('returns the name', () => {
    expect(
      formatKeySystemTooltip({ name: 'Kvarteret Svalan', systemCode: 'KS-123' })
    ).toBe('Kvarteret Svalan')
  })

  it('falls back to the code when the name is blank', () => {
    expect(formatKeySystemTooltip({ name: '  ', systemCode: 'KS-123 ' })).toBe(
      'KS-123'
    )
  })
})
