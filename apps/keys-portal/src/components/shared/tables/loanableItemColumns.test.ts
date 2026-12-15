import { describe, it, expect } from 'vitest'

import type { KeyDetails } from '@/services/types'

import { systemColumn } from './loanableItemColumns'

const keyWithSystem = (keySystem: KeyDetails['keySystem']) =>
  ({ id: 'k1', keySystem }) as unknown as KeyDetails // only the field the column reads

const keySystem = (systemCode: string, name: string) =>
  ({ systemCode, name }) as KeyDetails['keySystem'] // only the fields the label reads

describe('systemColumn', () => {
  it('shows the key system code', () => {
    // Arrange
    const column = systemColumn({ width: 'w-[15%]' })
    const key = keyWithSystem(keySystem('KS-123', 'Kvarteret Svalan'))

    // Act
    const label = column.key(key)

    // Assert
    expect(label).toBe('KS-123')
  })

  it('shows the key system name when the code is blank', () => {
    // Arrange
    const column = systemColumn({ width: 'w-[15%]' })
    const key = keyWithSystem(keySystem('  ', 'Kvarteret Svalan'))

    // Act
    const label = column.key(key)

    // Assert
    expect(label).toBe('Kvarteret Svalan')
  })

  it.each([null, undefined])(
    'shows - when the key system is %s',
    (keySystem) => {
      // Arrange
      const column = systemColumn({ width: 'w-[15%]' })
      const key = keyWithSystem(keySystem)

      // Act
      const label = column.key(key)

      // Assert
      expect(label).toBe('-')
    }
  )
})
