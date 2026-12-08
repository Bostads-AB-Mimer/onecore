import generateInkassoSergelFile from '@src/services/debt-collection-service/converters/generateInkassoSergelFile'
import {
  DebtCollectionInvoice,
  EnrichedXledgerRentCase,
} from '@src/services/common/types'
import { createMockContact } from './__mocks__/tenfast-adapter'

// Post 130 as agreed with Sergel (EKO-105):
// 130 | invoice date 6 | expiry date 6 | 5 spaces | A/F | 5 spaces |
// amount 12 | invoice number 20 | comment 200 | OCR 25
// 3 + 6 + 6 + 5 + 1 + (4 + 1) + 12 + 20: the fields before the comment
//
// These are 0-based string indexes. Sergel's file description counts
// positions from 1: the comment is at positions 59-258 and the OCR at
// 259-283.
const COMMENT_START = 58
const OCR_START = COMMENT_START + 200
const POST_130_WITH_OCR_LENGTH = OCR_START + 25

const createCase = (
  invoice: Partial<DebtCollectionInvoice>
): EnrichedXledgerRentCase => ({
  contactCode: 'CONTACT001',
  invoiceNumber: '12345',
  invoiceDate: new Date('2026-11-01'),
  expiryDate: new Date('2026-11-30'),
  totalAmount: 500,
  remainingAmount: 500,
  contact: createMockContact(),
  invoice: {
    invoiceNumber: '12345',
    invoiceDate: new Date('2026-11-01'),
    expiryDate: new Date('2026-11-30'),
    amount: 500,
    comment: '       -        Avser: Nyckel',
    rows: [],
    rentalProperties: [],
    ...invoice,
  },
})

const getPost130 = (file: string) => {
  const post = file.split('\n').find((line) => line.startsWith('130'))
  if (!post) {
    throw new Error('No post 130 in the file')
  }
  return post
}

describe('generateInkassoSergelFile', () => {
  describe('post 130', () => {
    it('writes the OCR in its own field after a 200-character comment', () => {
      // Arrange
      const rentCase = createCase({ ocr: '1234567890123' })

      // Act
      const post = getPost130(generateInkassoSergelFile([rentCase], new Date()))

      // Assert
      expect(post).toHaveLength(POST_130_WITH_OCR_LENGTH)
      expect(post.slice(COMMENT_START - 20, COMMENT_START)).toBe(
        '12345'.padEnd(20, ' ')
      )
      expect(post.slice(COMMENT_START, OCR_START)).toBe(
        '       -        Avser: Nyckel'.padEnd(200, ' ')
      )
      expect(post.slice(OCR_START)).toBe('1234567890123'.padEnd(25, ' '))
    })

    it('cuts a comment longer than 200 characters so the OCR keeps its place', () => {
      // Arrange
      const rentCase = createCase({
        comment: 'x'.repeat(250),
        ocr: '1234567890123',
      })

      // Act
      const post = getPost130(generateInkassoSergelFile([rentCase], new Date()))

      // Assert
      expect(post.slice(COMMENT_START, OCR_START)).toBe('x'.repeat(200))
      expect(post.slice(OCR_START).trim()).toBe('1234567890123')
    })

    it('ends with the unpadded comment when there is no OCR, as before', () => {
      // Arrange
      const rentCase = createCase({ comment: 'Hyra december' })

      // Act
      const post = getPost130(generateInkassoSergelFile([rentCase], new Date()))

      // Assert
      expect(post).toHaveLength(COMMENT_START + 'Hyra december'.length)
      expect(post.slice(COMMENT_START)).toBe('Hyra december')
    })
  })
})
