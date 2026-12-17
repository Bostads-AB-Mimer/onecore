const mockRows = jest.fn()
const mockWhereIn = jest.fn()

// Every query-builder method returns the builder; awaiting it gives mockRows().
jest.mock('knex', () => () => () => {
  const builder: Record<string, unknown> = {
    then: (resolve: (rows: unknown) => unknown) => resolve(mockRows()),
    whereIn: (...args: unknown[]) => {
      mockWhereIn(...args)
      return builder
    },
  }
  for (const method of [
    'select',
    'innerJoin',
    'where',
    'whereRaw',
    'whereNull',
  ]) {
    builder[method] = () => builder
  }
  return builder
})

import { enrichProcurementInvoiceRows } from '@src/services/procurement-invoice-service/adapters/xpand-db-adapter'

const buildInvoiceRow = (invoiceDate: string) => ({
  facilityId: '123',
  invoiceDate,
  invoiceNumber: 'INV1',
  account: '4621',
  totalAmount: 100,
})

beforeEach(() => jest.clearAllMocks())

describe(enrichProcurementInvoiceRows, () => {
  it('uses the 2026 rule of a building that has none for a later year', async () => {
    // Arrange
    mockRows.mockReturnValue([
      { ruleKey: 'A', ruleYear: '2026', value: 60, p2: 'OLD', p3: 'P1' },
      { ruleKey: 'A', ruleYear: '2027', value: 60, p2: 'NEW', p3: 'P1' },
      { ruleKey: 'B', ruleYear: '2026', value: 40, p2: 'CC2', p3: 'P2' },
    ])

    // Act
    const result = await enrichProcurementInvoiceRows([
      buildInvoiceRow('2027-01-15'),
    ])

    // Assert
    expect(mockWhereIn).toHaveBeenCalledWith('repsk.year', ['2027', '2026'])
    expect(result.missingFacilities).toEqual({})
    expect(result.rows).toEqual([
      expect.objectContaining({
        propertyCode: 'P1',
        costCode: 'NEW',
        totalAmount: 60,
      }),
      expect.objectContaining({
        propertyCode: 'P2',
        costCode: 'CC2',
        totalAmount: 40,
      }),
    ])
  })

  it('looks only at the invoice year up to and including 2026', async () => {
    // Arrange
    mockRows.mockReturnValue([])

    // Act
    const result = await enrichProcurementInvoiceRows([
      buildInvoiceRow('2026-12-15'),
    ])

    // Assert
    expect(mockWhereIn).toHaveBeenCalledWith('repsk.year', ['2026'])
    expect(result.missingFacilities).toEqual({ INV1: '123' })
  })
})
