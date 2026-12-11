import { describe, it, expect } from 'vitest'
import { jsPDF } from 'jspdf'

import type { KeyDetails } from '@/services/types'

import { registerCustomFonts, FONT_GRAPHIK } from './pdf-fonts'
import {
  keySystemCellLines,
  keyTypeCellLines,
  layoutKeyRow,
} from './pdf-receipts'

// A narrow column width for the wrapping tests, about as wide as the
// Låssystem column on the maintenance receipt.
const COLUMN_WIDTH = 18

const LONG_CODE = 'HUVUDNYCKELSYSTEM-NORRA-OMRADET-2024'

// Text width depends on the font, so measure in the font receipt rows use.
const newDoc = () => {
  const doc = new jsPDF()
  registerCustomFonts(doc)
  doc.setFont(FONT_GRAPHIK, 'normal')
  doc.setFontSize(10)
  return doc
}

const key = (systemCode: string, keyName = 'Key 1', keyType = 'LGH') =>
  ({
    id: 'k1',
    keyName,
    keyType,
    keySystem: { systemCode, name: 'System' },
  }) as unknown as KeyDetails // only the fields a row reads

describe('keySystemCellLines', () => {
  it('returns the code', () => {
    // Arrange
    const doc = newDoc()

    // Act
    const lines = keySystemCellLines(
      doc,
      { systemCode: 'KS-123', name: 'Kvarteret Svalan' },
      COLUMN_WIDTH
    )

    // Assert
    expect(lines).toEqual(['KS-123'])
  })

  it('falls back to the name when the code is blank', () => {
    // Arrange
    const doc = newDoc()

    // Act
    const lines = keySystemCellLines(
      doc,
      { systemCode: '  ', name: 'Svalan' },
      COLUMN_WIDTH
    )

    // Assert
    expect(lines).toEqual(['Svalan'])
  })

  it.each([
    ['the key has no key system', undefined],
    ['both code and name are blank', { systemCode: ' ', name: ' ' }],
  ])('returns a dash when %s', (_, keySystem) => {
    // Arrange
    const doc = newDoc()

    // Act
    const lines = keySystemCellLines(doc, keySystem, COLUMN_WIDTH)

    // Assert
    expect(lines).toEqual(['-'])
  })

  it('wraps a long code to lines that fit the column', () => {
    // Arrange
    const doc = newDoc()

    // Act
    const lines = keySystemCellLines(
      doc,
      { systemCode: LONG_CODE, name: '' },
      COLUMN_WIDTH
    )

    // Assert
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join('')).toBe(LONG_CODE)
    for (const line of lines) {
      expect(doc.getTextWidth(line)).toBeLessThanOrEqual(COLUMN_WIDTH)
    }
  })
})

describe('layoutKeyRow', () => {
  it.each([
    ['tenant', undefined],
    ['maintenance', 'Storgatan 5'],
  ])('keeps a one-line %s row at 6mm', (_, scope) => {
    // Arrange
    const doc = newDoc()

    // Act
    const layout = layoutKeyRow(doc, key('A12'), scope)

    // Assert
    expect(layout.height).toBe(6)
  })

  it.each([
    ['maintenance', 'Storgatan 5'],
    ['tenant', undefined],
  ])(
    'makes a %s row 5mm taller for each line a long key system wraps to',
    (_, scope) => {
      // Arrange
      const doc = newDoc()

      // Act
      const layout = layoutKeyRow(doc, key(LONG_CODE), scope)

      // Assert
      expect(layout.systemLines.length).toBeGreaterThan(1)
      expect(layout.height).toBe(layout.systemLines.length * 5)
    }
  )

  // Name column widths: up to Låssystem with a 2mm gap (50mm and 64mm, from 20mm).
  it.each([
    ['maintenance', 'Storgatan 5', 28],
    ['tenant', undefined, 42],
  ])(
    'wraps a long key name on a %s row so it stays out of Låssystem',
    (_, scope, nameColumnWidth) => {
      // Arrange
      const doc = newDoc()
      const longName = 'Huvudnyckel trapphus norra uppgången'

      // Act
      const layout = layoutKeyRow(doc, key('A12', longName), scope)

      // Assert
      expect(layout.nameLines.length).toBeGreaterThan(1)
      for (const line of layout.nameLines) {
        expect(doc.getTextWidth(line)).toBeLessThanOrEqual(nameColumnWidth)
      }
      expect(layout.height).toBe(layout.nameLines.length * 5)
    }
  )

  // splitTextToSize breaks a word that doesn't fit mid-word without a hyphen,
  // so the Namn column must fit common single-word key names.
  it.each([
    ['maintenance', 'Storgatan 5', 'Lägenhetsnyckel'],
    ['tenant', undefined, 'Motorvärmarnyckel'],
  ])(
    'keeps a single-word key name on one line on a %s row',
    (_, scope, keyName) => {
      // Arrange
      const doc = newDoc()

      // Act
      const layout = layoutKeyRow(doc, key('A12', keyName), scope)

      // Assert
      expect(layout.nameLines).toEqual([keyName])
      expect(layout.height).toBe(6)
    }
  )

  it.each([
    ['maintenance', 'Storgatan 5'],
    ['tenant', undefined],
  ])(
    'breaks Motorvärmarnyckel before "nyckel" on a %s row so it stays out of Status',
    (_, scope) => {
      // Arrange
      const doc = newDoc()

      // Act
      const layout = layoutKeyRow(doc, key('A12', 'Key 1', 'MV'), scope)

      // Assert
      expect(layout.typeLines).toEqual(['Motorvärmar-', 'nyckel'])
      expect(layout.height).toBe(10)
    }
  )

  it('shows the raw code for a key type without a label', () => {
    // Arrange
    const doc = newDoc()

    // Act
    const layout = layoutKeyRow(doc, key('A12', 'Key 1', 'XYZ'))

    // Assert
    expect(layout.typeLines).toEqual(['XYZ'])
  })

  it('keeps Förrådsnyckel on one line on a maintenance row', () => {
    // Arrange
    const doc = newDoc()

    // Act
    const layout = layoutKeyRow(doc, key('A12', 'Key 1', 'FÖR'), 'Storgatan 5')

    // Assert
    expect(layout.typeLines).toEqual(['Förrådsnyckel'])
    expect(layout.height).toBe(6)
  })

  it('sizes a maintenance row by Tillhörighet when it wraps to more lines', () => {
    // Arrange
    const doc = newDoc()
    const longScope =
      'Storgatan 5, Lillgatan 7, Torget 1, Parkvägen 12, Sjövägen 3, Bergsgatan 9'

    // Act
    const layout = layoutKeyRow(doc, key('A12'), longScope)

    // Assert
    expect(layout.systemLines).toHaveLength(1)
    expect(layout.scopeLines!.length).toBeGreaterThan(1) // ! - maintenance rows always have scopeLines
    expect(layout.height).toBe(layout.scopeLines!.length * 5) // ! - as above
  })
})

describe('keyTypeCellLines', () => {
  it('keeps a label that fits as it is', () => {
    // Arrange
    const doc = newDoc()

    // Act
    const lines = keyTypeCellLines(doc, 'Motorvärmarnyckel', 100)

    // Assert
    expect(lines).toEqual(['Motorvärmarnyckel'])
  })

  it('wraps a label that does not end in "nyckel" to the column width', () => {
    // Arrange
    const doc = newDoc()

    // Act
    const lines = keyTypeCellLines(doc, 'Tvättstuga', 10)

    // Assert
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join('')).toBe('Tvättstuga')
  })
})
