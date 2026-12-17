import { describe, expect, it } from 'vitest'

import { formatSignatureLine } from './signature'

describe('formatSignatureLine', () => {
  it('writes the date, time and signature', () => {
    // Arrange
    const date = new Date(2024, 0, 15, 14, 30)

    // Act
    const line = formatSignatureLine('KARLIN', date)

    // Assert
    expect(line).toBe('2024-01-15 14:30 KARLIN')
  })

  it('marks the signature as unknown when there is none', () => {
    // Arrange
    const date = new Date(2024, 0, 15, 14, 30)

    // Act
    const line = formatSignatureLine(undefined, date)

    // Assert
    expect(line).toBe('2024-01-15 14:30 Okänd')
  })
})
