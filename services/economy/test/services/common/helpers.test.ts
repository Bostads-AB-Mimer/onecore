import {
  extractLeaseIdsFromInvoiceRows,
  getObjectCodeFromRentalId,
} from '@src/services/common/helpers'
import { createMockXpandInvoiceRow } from '../debt-collection-service/__mocks__/xpand-db-adapter'

// Header rows (row type 3) start with the lease id
const createHeaderRow = (text: string) =>
  createMockXpandInvoiceRow({ rowType: 3, text })

describe('extractLeaseIdsFromInvoiceRows', () => {
  it.each([
    [
      'followed by a comma',
      '123-456-78-9012/01, Testgatan 1',
      '123-456-78-9012/01',
    ],
    [
      'followed by a space',
      '123-456-78-9012/01 Testgatan 1',
      '123-456-78-9012/01',
    ],
    [
      'with a T suffix',
      '123-456-78-9012/03T, Testgatan 1',
      '123-456-78-9012/03T',
    ],
    [
      'with a T suffix and a digit',
      '123-456-78-9012/04T4 Testgatan 1',
      '123-456-78-9012/04T4',
    ],
    [
      'with three digits',
      '123-456-78-9012/141, Testgatan 1',
      '123-456-78-9012/141',
    ],
    [
      'with a letter outside ASCII',
      '123-456-78-9012/02Ö Testgatan 1',
      '123-456-78-9012/02Ö',
    ],
  ])('reads the whole lease id %s', (_, text, leaseId) => {
    // Arrange
    const rows = [createHeaderRow(text)]

    // Act
    const leaseIds = extractLeaseIdsFromInvoiceRows(rows)

    // Assert
    expect(leaseIds).toEqual([leaseId])
  })

  it('skips rows that are not header rows or do not start with a lease id', () => {
    // Arrange
    const rows = [
      createMockXpandInvoiceRow({
        rowType: 1,
        text: '123-456-78-9012/01, Testgatan 1',
      }),
      createHeaderRow('Not a lease'),
    ]

    // Act
    const leaseIds = extractLeaseIdsFromInvoiceRows(rows)

    // Assert
    expect(leaseIds).toEqual([])
  })
})

describe('getObjectCodeFromRentalId', () => {
  it.each([
    ['an apartment', '924-002-01-0102', '0102'],
    ['a parking space', '705-726-00-0031', '0031'],
  ])('gives the last part of the rental id of %s', (_, rentalId, code) => {
    // Act
    const result = getObjectCodeFromRentalId(rentalId)

    // Assert
    expect(result).toBe(code)
  })
})
