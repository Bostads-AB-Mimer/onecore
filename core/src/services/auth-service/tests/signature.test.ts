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
  // The function logs an invalid attribute once per user and value for the
  // whole process, so every test that logs uses its own user id.
  it('uses the signature attribute instead of the abbreviated name', () => {
    // Act
    const result = resolveSignature('Karin Lindqvist Berg', 'KARLIN', 'user-1')

    // Assert
    expect(result).toBe('KARLIN')
  })

  it('trims and uppercases the signature attribute', () => {
    // Act
    const result = resolveSignature(
      'Karin Lindqvist Berg',
      ' karlin ',
      'user-1'
    )

    // Assert
    expect(result).toBe('KARLIN')
  })

  it.each([
    ['missing', undefined],
    ['blank', '   '],
  ])(
    'abbreviates the name when the signature attribute is %s',
    (_, signatureClaim) => {
      // Act
      const result = resolveSignature(
        'David Lindblom',
        signatureClaim,
        'user-1'
      )

      // Assert
      expect(result).toBe('DAVLIN')
    }
  )

  it.each([
    ['contains a space', 'MAT SOL', 'user-space'],
    ['contains a colon', 'MAT:SOL', 'user-colon'],
    ['is longer than 50 characters', 'M'.repeat(51), 'user-long'],
  ])(
    'abbreviates the name and logs a warning with the user id when the attribute %s',
    (_, signatureClaim, userId) => {
      // Arrange
      const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {})

      // Act
      const result = resolveSignature('David Lindblom', signatureClaim, userId)

      // Assert
      expect(result).toBe('DAVLIN')
      expect(warnSpy).toHaveBeenCalledTimes(1)
      expect(warnSpy).toHaveBeenCalledWith(
        expect.objectContaining({ userId }),
        expect.any(String)
      )
    }
  )

  it('abbreviates the name and logs the claim type when the claim is not a string', () => {
    // Arrange
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {})

    // Act
    const result = resolveSignature(
      'David Lindblom',
      ['KARLIN'],
      'user-multivalued'
    )

    // Assert
    expect(result).toBe('DAVLIN')
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(warnSpy).toHaveBeenCalledWith(
      { userId: 'user-multivalued', claimType: 'array' },
      expect.any(String)
    )
  })

  it('logs an invalid attribute only once for the same user', () => {
    // Arrange
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {})

    // Act
    resolveSignature('David Lindblom', 'DAV LIN', 'user-repeat')
    resolveSignature('David Lindblom', 'DAV LIN', 'user-repeat')

    // Assert
    expect(warnSpy).toHaveBeenCalledTimes(1)
  })

  it('logs the same invalid attribute again for another user', () => {
    // Arrange
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {})

    // Act
    resolveSignature('David Lindblom', 'DAV LIN', 'user-a')
    resolveSignature('Anna Svensson', 'DAV LIN', 'user-b')

    // Assert
    expect(warnSpy).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['missing', undefined],
    ['blank', '  '],
  ])(
    'returns undefined when the attribute is missing and the name is %s',
    (_, name) => {
      // Act
      const result = resolveSignature(name, undefined, 'user-1')

      // Assert
      expect(result).toBeUndefined()
    }
  )
})
