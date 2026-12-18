const mockBatchInsert = jest.fn()
const mockRows = jest.fn()
const mockWhereIn = jest.fn()

// The table builder resolves to mockRows(); batchInsert is recorded.
jest.mock('knex', () => () => {
  const db = () => {
    const builder: Record<string, unknown> = {
      then: (resolve: (rows: unknown) => unknown) => resolve(mockRows()),
      select: () => builder,
      whereIn: (...args: unknown[]) => {
        mockWhereIn(...args)
        return builder
      },
    }
    return builder
  }
  db.batchInsert = mockBatchInsert
  return db
})

import {
  getHandledInvoices,
  recordFailedInvoices,
} from '@src/services/procurement-invoice-service/adapters/invoice-data-db-adapter'

beforeEach(() => jest.clearAllMocks())

describe(recordFailedInvoices, () => {
  it('records each invoice once, with the reason of its last file', async () => {
    // Arrange
    const failedInvoices = [
      { filename: 'a.xml', invoiceNumber: '1', reason: 'first' },
      { filename: 'b.xml', invoiceNumber: '1', reason: 'second' },
      { filename: 'c.xml', invoiceNumber: '2', reason: 'other' },
    ]

    // Act
    await recordFailedInvoices(failedInvoices)

    // Assert
    expect(mockBatchInsert).toHaveBeenCalledWith(
      'procurement_invoice_export',
      [
        { InvoiceNumber: '1', Status: 'failed', FailureReason: 'second' },
        { InvoiceNumber: '2', Status: 'failed', FailureReason: 'other' },
      ],
      expect.any(Number)
    )
  })

  it('cuts the reason to the column width of 500 characters', async () => {
    // Act
    await recordFailedInvoices([
      { filename: 'a.xml', invoiceNumber: '1', reason: 'x'.repeat(600) },
    ])

    // Assert
    expect(mockBatchInsert.mock.calls[0][1][0].FailureReason).toHaveLength(500)
  })

  it.each([
    ['there are no failed invoices', []],
    [
      'no failed invoice has a number',
      [{ filename: 'a.xml', reason: 'No Invoice element in XML file' }],
    ],
  ])('inserts nothing when %s', async (_case, failedInvoices) => {
    // Act
    await recordFailedInvoices(failedInvoices)

    // Assert
    expect(mockBatchInsert).not.toHaveBeenCalled()
  })
})

describe(getHandledInvoices, () => {
  it('returns the status and failure reason of each recorded invoice', async () => {
    // Arrange
    mockRows.mockReturnValue([
      { InvoiceNumber: '1', Status: 'exported', FailureReason: null },
      { InvoiceNumber: '2', Status: 'failed', FailureReason: 'no Note' },
    ])

    // Act
    const handled = await getHandledInvoices(['1', '2', '3'])

    // Assert
    expect(mockWhereIn).toHaveBeenCalledWith('InvoiceNumber', ['1', '2', '3'])
    expect(handled).toEqual(
      new Map([
        ['1', { status: 'exported', failureReason: null }],
        ['2', { status: 'failed', failureReason: 'no Note' }],
      ])
    )
  })

  it('queries in chunks that stay under the SQL Server parameter limit', async () => {
    // Arrange
    mockRows.mockReturnValue([])
    const invoiceNumbers = Array.from({ length: 2500 }, (_, i) => String(i))

    // Act
    await getHandledInvoices(invoiceNumbers)

    // Assert
    expect(mockWhereIn.mock.calls.map(([, chunk]) => chunk.length)).toEqual([
      1000, 1000, 500,
    ])
  })
})
