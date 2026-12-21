import { describe, it, expect } from 'vitest'

import { failureTitle, summarizeFailures } from '@/utils/summarizeFailures'

describe('summarizeFailures', () => {
  it('shows a message shared by several loans once, with the number of loans', () => {
    // Arrange
    const messages = Array(7).fill('Kvittensen kunde inte sparas.')

    // Act
    const summary = summarizeFailures(messages)

    // Assert
    expect(summary).toBe('7 lån: Kvittensen kunde inte sparas.')
  })

  it('shows a message for a single loan without a count', () => {
    // Arrange
    const messages = ['Kvittensen kunde inte sparas.']

    // Act
    const summary = summarizeFailures(messages)

    // Assert
    expect(summary).toBe('Kvittensen kunde inte sparas.')
  })

  it('shows different messages on separate lines, in the order first seen', () => {
    // Arrange
    const messages = [
      'Kvittensen kunde inte sparas.',
      'Lånet kunde inte stängas.',
      'Kvittensen kunde inte sparas.',
    ]

    // Act
    const summary = summarizeFailures(messages)

    // Assert
    expect(summary).toBe(
      '2 lån: Kvittensen kunde inte sparas.\nLånet kunde inte stängas.'
    )
  })
})

describe('failureTitle', () => {
  const labels = {
    someFailed: 'Återlämning misslyckades för vissa lån',
    allFailed: 'Återlämning misslyckades',
  }

  it('says "some loans" when another loan went through', () => {
    // Act
    const title = failureTitle(1, 3, labels)

    // Assert
    expect(title).toBe('Återlämning misslyckades för vissa lån')
  })

  it('does not say "some loans" when every attempted loan failed', () => {
    // Act
    const title = failureTitle(2, 2, labels)

    // Assert
    expect(title).toBe('Återlämning misslyckades')
  })
})
