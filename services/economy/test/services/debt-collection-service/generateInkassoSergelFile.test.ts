import generateInkassoSergelFile from '@src/services/debt-collection-service/converters/generateInkassoSergelFile'
import {
  DebtCollectionInvoice,
  EnrichedXledgerRentCase,
} from '@src/services/common/types'
import {
  createMockContact,
  createMockRentInvoiceRow,
} from './__mocks__/tenfast-adapter'

// Post 120 (debtor), 0-based string indexes:
// 120 | space | personnummer 10 | name 36 | street 36 | postal code 5 |
// city 28 | phone 12 | J
const PNR_START = 4
const NAME_START = PNR_START + 10
const POSTAL_CODE_START = NAME_START + 36 + 36
const CITY_START = POSTAL_CODE_START + 5
const POST_120_LENGTH = CITY_START + 28 + 12 + 1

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

// Post 140 (rent invoice row): the comment starts after the same fields as
// in post 130 and begins with the lease id, padded to 18 characters
const POST_140_COMMENT_START = COMMENT_START
const POST_140_PERIOD_START = POST_140_COMMENT_START + 18 + 1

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

const getPost140 = (file: string) => {
  const post = file.split('\n').find((line) => line.startsWith('140'))
  if (!post) {
    throw new Error('No post 140 in the file')
  }
  return post
}

const createRentCaseWithRow = (reference: string) =>
  createCase({
    reference,
    fromDate: new Date('2026-11-01'),
    toDate: new Date('2026-11-30'),
    rows: [createMockRentInvoiceRow({ invoiceRowText: 'Hyra' })],
  })

const getPost120 = (file: string) => {
  const post = file.split('\n').find((line) => line.startsWith('120'))
  if (!post) {
    throw new Error('No post 120 in the file')
  }
  return post
}

describe('generateInkassoSergelFile', () => {
  describe('post 120', () => {
    it.each([
      ['with century and dash (Tenfast)', '19900101-1234'],
      ['with century, without dash', '199001011234'],
      ['without century, with dash (Xpand)', '900101-1234'],
      ['without century or dash', '9001011234'],
      ['with a space', '19900101 1234'],
      ['with a plus sign (100 years or older)', '900101+1234'],
    ])(
      'writes a 10-digit personnummer given one %s',
      (_, nationalRegistrationNumber) => {
        // Arrange
        const rentCase = createCase({})
        rentCase.contact = createMockContact({ nationalRegistrationNumber })

        // Act
        const post = getPost120(
          generateInkassoSergelFile([rentCase], new Date())
        )

        // Assert
        expect(post).toHaveLength(POST_120_LENGTH)
        expect(post.slice(PNR_START, NAME_START)).toBe('9001011234')
        expect(post.slice(NAME_START, NAME_START + 8)).toBe('John Doe')
      }
    )

    it('keeps the line width when the personnummer is empty', () => {
      // Arrange
      const rentCase = createCase({})
      rentCase.contact = createMockContact({ nationalRegistrationNumber: '' })

      // Act
      const post = getPost120(generateInkassoSergelFile([rentCase], new Date()))

      // Assert
      expect(post).toHaveLength(POST_120_LENGTH)
      expect(post.slice(NAME_START, NAME_START + 8)).toBe('John Doe')
    })

    it('pads a postal code shorter than 5 characters so the city keeps its place', () => {
      // Arrange
      const rentCase = createCase({})
      rentCase.contact = createMockContact({
        address: {
          street: 'Test Street 1',
          number: '1',
          postalCode: '1234',
          city: 'Test City',
        },
      })

      // Act
      const post = getPost120(generateInkassoSergelFile([rentCase], new Date()))

      // Assert
      expect(post).toHaveLength(POST_120_LENGTH)
      expect(post.slice(POSTAL_CODE_START, CITY_START)).toBe('1234 ')
      expect(post.slice(CITY_START, CITY_START + 9)).toBe('Test City')
    })
  })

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

  describe('post 140', () => {
    it('starts the comment with the lease id', () => {
      // Arrange
      const rentCase = createRentCaseWithRow('123-456-78-9012/01')

      // Act
      const post = getPost140(generateInkassoSergelFile([rentCase], new Date()))

      // Assert
      expect(post.slice(POST_140_COMMENT_START, POST_140_PERIOD_START)).toBe(
        '123-456-78-9012/01 '
      )
      expect(
        post.slice(POST_140_PERIOD_START, POST_140_PERIOD_START + 13)
      ).toBe('261101-261130')
    })

    it('keeps the period in its place when the lease id is missing', () => {
      // Arrange
      const rentCase = createRentCaseWithRow('')

      // Act
      const post = getPost140(generateInkassoSergelFile([rentCase], new Date()))

      // Assert
      expect(post.slice(POST_140_COMMENT_START, POST_140_PERIOD_START)).toBe(
        ' '.repeat(19)
      )
      expect(
        post.slice(POST_140_PERIOD_START, POST_140_PERIOD_START + 13)
      ).toBe('261101-261130')
    })

    it.each([
      '123-456-78-9012/141',
      '123-456-78-9012/03T',
      '123-456-78-9012/04T4',
    ])('writes a longer lease id (%s) whole', (reference) => {
      // Arrange
      const rentCase = createRentCaseWithRow(reference)

      // Act
      const post = getPost140(generateInkassoSergelFile([rentCase], new Date()))

      // Assert
      expect(
        post.slice(
          POST_140_COMMENT_START,
          POST_140_COMMENT_START + reference.length + 1
        )
      ).toBe(`${reference} `)
    })
  })
})
