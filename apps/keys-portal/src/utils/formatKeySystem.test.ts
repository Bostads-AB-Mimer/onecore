import { describe, it, expect } from 'vitest'

import {
  formatKeySystemLabel,
  formatKeySystemSearchItem,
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

describe('formatKeySystemSearchItem', () => {
  it('shows the code with the name below it', () => {
    // Arrange
    const keySystem = { systemCode: 'KS-123', name: 'Kvarteret Svalan' }

    // Act
    const item = formatKeySystemSearchItem(keySystem)

    // Assert
    expect(item.primaryText).toBe('KS-123')
    expect(item.secondaryText).toBe('Kvarteret Svalan')
  })

  it('shows the name without a second line when the code is blank', () => {
    // Arrange
    const keySystem = { systemCode: '  ', name: 'Testsystem utan kod' }

    // Act
    const item = formatKeySystemSearchItem(keySystem)

    // Assert
    expect(item.primaryText).toBe('Testsystem utan kod')
    expect(item.secondaryText).toBeUndefined()
  })

  it('adds the details after the name', () => {
    // Arrange
    const keySystem = { systemCode: 'KS-123', name: 'Kvarteret Svalan' }

    // Act
    const item = formatKeySystemSearchItem(keySystem, [
      'ASSA ABLOY',
      'MECHANICAL',
    ])

    // Assert
    expect(item.secondaryText).toBe(
      'Kvarteret Svalan · ASSA ABLOY · MECHANICAL'
    )
  })

  it('shows only the details when the code is blank', () => {
    // Arrange
    const keySystem = { systemCode: '', name: 'Testsystem utan kod' }

    // Act
    const item = formatKeySystemSearchItem(keySystem, [
      'ASSA ABLOY',
      'MECHANICAL',
    ])

    // Assert
    expect(item.primaryText).toBe('Testsystem utan kod')
    expect(item.secondaryText).toBe('ASSA ABLOY · MECHANICAL')
  })

  it.each([undefined, null, '  '])(
    'leaves out a detail that is %j',
    (detail) => {
      // Arrange
      const keySystem = { systemCode: 'KS-123', name: 'Kvarteret Svalan' }

      // Act
      const item = formatKeySystemSearchItem(keySystem, [
        'ASSA ABLOY',
        detail,
        'MECHANICAL',
      ])

      // Assert
      expect(item.secondaryText).toBe(
        'Kvarteret Svalan · ASSA ABLOY · MECHANICAL'
      )
    }
  )

  it('shows only the details below the code when the name is blank', () => {
    // Arrange
    const keySystem = { systemCode: 'KS-123', name: '  ' }

    // Act
    const item = formatKeySystemSearchItem(keySystem, ['ASSA ABLOY'])

    // Assert
    expect(item.primaryText).toBe('KS-123')
    expect(item.secondaryText).toBe('ASSA ABLOY')
  })

  it('makes a system without a code searchable on its name', () => {
    // Arrange
    const keySystem = { systemCode: '', name: 'Testsystem utan kod' }

    // Act
    const item = formatKeySystemSearchItem(keySystem)

    // Assert
    expect(item.searchableText).toBe('Testsystem utan kod')
  })

  it('makes the item searchable on code, name and details', () => {
    // Arrange
    const keySystem = { systemCode: 'KS-123', name: 'Kvarteret Svalan' }

    // Act
    const item = formatKeySystemSearchItem(keySystem, ['ASSA ABLOY'])

    // Assert
    expect(item.searchableText).toBe('KS-123 Kvarteret Svalan ASSA ABLOY')
  })
})
