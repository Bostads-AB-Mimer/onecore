import { describe, it, expect } from 'vitest'

import type { ReturnLoanGroup } from '@/hooks/useReturnKeys'

import { keyMeta } from './ReturnKeysDialogBase'

type KeyForReturn = ReturnLoanGroup['keys'][number]

const key = (fields: Partial<KeyForReturn>) =>
  ({ keyType: 'LGH', keySystem: null, ...fields }) as KeyForReturn // only the fields the line reads

describe('keyMeta', () => {
  it('shows flex and sequence numbers when the key has them', () => {
    // Arrange
    const returnedKey = key({ flexNumber: 1, keySequenceNumber: 4 })

    // Act
    const line = keyMeta(returnedKey)

    // Assert
    expect(line).toBe('Lägenhet • Flex: 1 • Löpnr: 4')
  })

  it.each([null, undefined])(
    'leaves out flex and sequence numbers that are %s',
    (missing) => {
      // Arrange
      const returnedKey = key({
        flexNumber: missing,
        keySequenceNumber: missing,
      })

      // Act
      const line = keyMeta(returnedKey)

      // Assert
      expect(line).toBe('Lägenhet')
    }
  )

  it('shows the key system name when the code is blank', () => {
    // Arrange
    const returnedKey = key({
      keySystem: {
        systemCode: '',
        name: 'Testsystem utan kod',
      } as KeyForReturn['keySystem'], // only the fields the label reads
    })

    // Act
    const line = keyMeta(returnedKey)

    // Assert
    expect(line).toBe('Lägenhet • Testsystem utan kod')
  })
})
