import { logger } from '@onecore/utilities'

import { abbreviateName, resolveSignature } from '../signature'

afterEach(() => jest.restoreAllMocks())

describe('abbreviateName', () => {
  it.each([
    ['David Lindblom', 'DAVLIN'],
    ['Karin Lindqvist Berg', 'KARBER'],
    ['Åsa Öberg', 'ÅSAÖBE'],
    ['  Anna   Svensson  ', 'ANNSVE'],
    ['Bo', 'BO'],
    ['Maximilian', 'MAXIMI'],
  ])(
    'takes three letters from the first and last word of %p',
    (name, expected) => {
      // Act
      const result = abbreviateName(name)

      // Assert
      expect(result).toBe(expected)
    }
  )

  it.each(['', '   '])('returns an empty string for the name %p', (name) => {
    // Act
    const result = abbreviateName(name)

    // Assert
    expect(result).toBe('')
  })
})

describe('resolveSignature', () => {
  it('uses the signature attribute instead of the abbreviated name', () => {
    // Act
    const result = resolveSignature('Karin Lindqvist Berg', 'KARLIN')

    // Assert
    expect(result).toBe('KARLIN')
  })

  it('trims and uppercases the signature attribute', () => {
    // Act
    const result = resolveSignature('Karin Lindqvist Berg', ' karlin ')

    // Assert
    expect(result).toBe('KARLIN')
  })

  it.each([
    ['missing', undefined],
    ['blank', '   '],
    ['not a string', ['KARLIN']],
  ])(
    'abbreviates the name when the signature attribute is %s',
    (_, signatureClaim) => {
      // Act
      const result = resolveSignature('David Lindblom', signatureClaim)

      // Assert
      expect(result).toBe('DAVLIN')
    }
  )

  it.each([
    ['contains a space', 'MAT SOL'],
    ['contains a colon', 'MAT:SOL'],
    ['is longer than 50 characters', 'M'.repeat(51)],
  ])(
    'abbreviates the name and logs a warning when the attribute %s',
    (_, signatureClaim) => {
      // Arrange
      const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {})

      // Act
      const result = resolveSignature('David Lindblom', signatureClaim)

      // Assert
      expect(result).toBe('DAVLIN')
      expect(warnSpy).toHaveBeenCalledTimes(1)
    }
  )

  it.each([
    ['missing', undefined],
    ['blank', '  '],
  ])(
    'returns undefined when the attribute is missing and the name is %s',
    (_, name) => {
      // Act
      const result = resolveSignature(name, undefined)

      // Assert
      expect(result).toBeUndefined()
    }
  )
})
