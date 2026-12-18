import {
  createVoucherNumbers,
  getFirstChunkNumber,
  getVoucherPrefix,
  importNewFiles,
  summarizeExportedInvoices,
} from '@src/services/procurement-invoice-service/service'
import { getNewProcurementInvoiceRows } from '@src/services/procurement-invoice-service/adapters/procurement-file-adapter'
import { enrichProcurementInvoiceRows } from '@src/services/procurement-invoice-service/adapters/xpand-db-adapter'
import {
  getCounterPartCustomers,
  getHandledInvoices,
  getLastVoucherNumber,
} from '@src/services/procurement-invoice-service/adapters/invoice-data-db-adapter'
import { InvoiceDataRow } from '@src/common/types'
import { logger } from '@onecore/utilities'

jest.mock(
  '@src/services/procurement-invoice-service/adapters/procurement-file-adapter',
  () => ({ getNewProcurementInvoiceRows: jest.fn() })
)
jest.mock(
  '@src/services/procurement-invoice-service/adapters/xpand-db-adapter',
  () => ({ enrichProcurementInvoiceRows: jest.fn(), closeDb: jest.fn() })
)
jest.mock(
  '@src/services/procurement-invoice-service/adapters/invoice-data-db-adapter',
  () => ({
    getCounterPartCustomers: jest.fn(),
    getHandledInvoices: jest.fn(),
    getLastVoucherNumber: jest.fn(),
    closeDb: jest.fn(),
  })
)

const invoiceRows = (
  invoiceNumber: string,
  amount: number
): InvoiceDataRow[] => [
  {
    invoiceNumber,
    account: '2460',
    totalAmount: -amount,
    invoiceDate: '2026-10-06',
    dueDate: '2026-11-05',
    periodStart: '',
    numPeriods: '',
    subledgerNumber: '53984290',
  },
  {
    invoiceNumber,
    account: '4611',
    totalAmount: amount,
    invoiceDate: '2026-10-06',
    dueDate: '2026-11-05',
    periodStart: '',
    numPeriods: '',
    subledgerNumber: '53984290',
  },
]

describe('getVoucherPrefix', () => {
  it('pads the day of year to three digits', () => {
    expect(getVoucherPrefix(new Date(2026, 0, 5))).toBe('326005')
    expect(getVoucherPrefix(new Date(2026, 3, 10))).toBe('326100')
    expect(getVoucherPrefix(new Date(2026, 9, 6))).toBe('326279')
  })
})

describe('getFirstChunkNumber', () => {
  it('starts at 1 when nothing has been exported today', async () => {
    ;(getLastVoucherNumber as jest.Mock).mockResolvedValue(undefined)
    expect(await getFirstChunkNumber('326279')).toBe(1)
  })

  it('continues after the last voucher exported today', async () => {
    ;(getLastVoucherNumber as jest.Mock).mockResolvedValue('326279004')
    expect(await getFirstChunkNumber('326279')).toBe(5)
  })
})

describe('createVoucherNumbers', () => {
  it('numbers vouchers from the given first chunk number', () => {
    const rows = createVoucherNumbers(
      [...invoiceRows('1', 100), ...invoiceRows('2', 200)],
      '326279',
      5
    )
    expect(rows.map((row) => row.voucherNo)).toEqual([
      '326279005',
      '326279005',
      '326279005',
      '326279005',
    ])
  })

  it('throws when the day runs out of voucher numbers', () => {
    expect(() =>
      createVoucherNumbers(invoiceRows('1', 100), '326279', 1000)
    ).toThrow(/exhausted/)
  })
})

describe('summarizeExportedInvoices', () => {
  it('returns one entry per invoice with the supplier ledger amount', () => {
    const rows = createVoucherNumbers(
      [...invoiceRows('1', 100), ...invoiceRows('2', 200)],
      '326279'
    )
    expect(summarizeExportedInvoices(rows)).toEqual([
      { invoiceNumber: '1', voucherNo: '326279001', amount: -100 },
      { invoiceNumber: '2', voucherNo: '326279001', amount: -200 },
    ])
  })
})

describe('importNewFiles', () => {
  beforeEach(() => {
    jest.resetAllMocks()
    ;(getCounterPartCustomers as jest.Mock).mockResolvedValue([])
    ;(getLastVoucherNumber as jest.Mock).mockResolvedValue(undefined)
    ;(enrichProcurementInvoiceRows as jest.Mock).mockImplementation(
      async (rows: InvoiceDataRow[]) => ({ rows, missingFacilities: {} })
    )
  })

  it('skips invoices that have already been exported', async () => {
    ;(getNewProcurementInvoiceRows as jest.Mock).mockResolvedValue({
      rows: [...invoiceRows('1', 100), ...invoiceRows('2', 200)],
      filenames: ['a.xml', 'b.xml'],
      invoiceNumbersByFile: { 'a.xml': '1', 'b.xml': '2' },
      failedFiles: {},
    })
    ;(getHandledInvoices as jest.Mock).mockResolvedValue(
      new Map([['1', { status: 'exported', failureReason: null }]])
    )

    const result = await importNewFiles()

    expect(result.alreadyExported).toEqual(['1'])
    expect(result.exportedInvoices.map((i) => i.invoiceNumber)).toEqual(['2'])
    expect(result.filenames).toEqual(['a.xml', 'b.xml'])
    expect(result.csvLines).toHaveLength(3) // header + two rows for invoice 2
    // Invoice No is 2 and the OCR column after it is empty
    expect(result.csvLines?.slice(1).every((l) => l.includes(';2;;'))).toBe(
      true
    )
  })

  it('leaves the OCR column empty', async () => {
    ;(getNewProcurementInvoiceRows as jest.Mock).mockResolvedValue({
      rows: invoiceRows('2', 200),
      filenames: ['a.xml'],
      invoiceNumbersByFile: { 'a.xml': '2' },
      failedFiles: {},
    })
    ;(getHandledInvoices as jest.Mock).mockResolvedValue(new Map())

    const result = await importNewFiles()

    const [header, ...lines] = result.csvLines ?? []
    const ocrIndex = header.split(';').indexOf('OCR')
    expect(ocrIndex).toBeGreaterThan(-1)
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.every((l) => l.split(';')[ocrIndex] === '')).toBe(true)
  })

  it('returns no csv but keeps the filenames when everything was already exported', async () => {
    ;(getNewProcurementInvoiceRows as jest.Mock).mockResolvedValue({
      rows: invoiceRows('1', 100),
      filenames: ['a.xml'],
      invoiceNumbersByFile: { 'a.xml': '1' },
      failedFiles: {},
    })
    ;(getHandledInvoices as jest.Mock).mockResolvedValue(
      new Map([['1', { status: 'exported', failureReason: null }]])
    )

    const result = await importNewFiles()

    expect(result.csvLines).toBeNull()
    expect(result.alreadyExported).toEqual(['1'])
    expect(result.filenames).toEqual(['a.xml'])
    expect(enrichProcurementInvoiceRows).not.toHaveBeenCalled()
  })

  it('continues voucher numbering from earlier runs the same day', async () => {
    ;(getNewProcurementInvoiceRows as jest.Mock).mockResolvedValue({
      rows: invoiceRows('1', 100),
      filenames: ['a.xml'],
      invoiceNumbersByFile: { 'a.xml': '1' },
      failedFiles: {},
    })
    ;(getHandledInvoices as jest.Mock).mockResolvedValue(new Map())
    ;(getLastVoucherNumber as jest.Mock).mockImplementation(
      async (prefix: string) => `${prefix}003`
    )

    const result = await importNewFiles()

    expect(result.exportedInvoices[0].voucherNo).toBe(
      `${getVoucherPrefix()}004`
    )
  })

  it('logs the row counts before and after the lookup and the missing facilities', async () => {
    // Arrange
    const info = jest.spyOn(logger, 'info')
    const error = jest.spyOn(logger, 'error')
    const missingFacilities = { '1': '935999000000000001' }
    ;(getNewProcurementInvoiceRows as jest.Mock).mockResolvedValue({
      rows: invoiceRows('1', 100),
      filenames: ['a.xml'],
      invoiceNumbersByFile: { 'a.xml': '1' },
      failedFiles: {},
    })
    ;(getHandledInvoices as jest.Mock).mockResolvedValue(new Map())
    ;(enrichProcurementInvoiceRows as jest.Mock).mockResolvedValue({
      rows: [],
      missingFacilities,
    })

    // Act
    const result = await importNewFiles()

    // Assert
    expect(result.csvLines).toBeNull()
    expect(info).toHaveBeenCalledWith(
      { rowsIn: 2, rowsOut: 0 },
      'Enriched invoice rows'
    )
    expect(error).toHaveBeenCalledWith(
      { missingFacilities },
      'Missing facilities'
    )
  })

  it('logs no error when every facility is found', async () => {
    // Arrange
    const error = jest.spyOn(logger, 'error')
    ;(getNewProcurementInvoiceRows as jest.Mock).mockResolvedValue({
      rows: invoiceRows('1', 100),
      filenames: ['a.xml'],
      invoiceNumbersByFile: { 'a.xml': '1' },
      failedFiles: {},
    })
    ;(getHandledInvoices as jest.Mock).mockResolvedValue(new Map())

    // Act
    await importNewFiles()

    // Assert
    expect(error).not.toHaveBeenCalled()
  })

  it('returns unreadable files and invoices without a facility as failed', async () => {
    // Arrange
    ;(getNewProcurementInvoiceRows as jest.Mock).mockResolvedValue({
      rows: [...invoiceRows('1', 100), ...invoiceRows('2', 200)],
      filenames: ['ok.xml', 'no-facility.xml', 'no-note.xml', 'broken.xml'],
      invoiceNumbersByFile: {
        'ok.xml': '1',
        'no-facility.xml': '2',
        'no-note.xml': '3',
      },
      failedFiles: { 'no-note.xml': 'no Note', 'broken.xml': 'not XML' },
    })
    ;(getHandledInvoices as jest.Mock).mockResolvedValue(new Map())
    ;(enrichProcurementInvoiceRows as jest.Mock).mockResolvedValue({
      rows: invoiceRows('1', 100),
      missingFacilities: { '2': '935999000000000001' },
    })

    // Act
    const result = await importNewFiles()

    // Assert
    expect(result.exportedInvoices.map((i) => i.invoiceNumber)).toEqual(['1'])
    expect(result.failedInvoices).toEqual([
      {
        filename: 'no-facility.xml',
        invoiceNumber: '2',
        reason: 'Anläggning 935999000000000001 kunde inte konteras via Xpand',
      },
      { filename: 'no-note.xml', invoiceNumber: '3', reason: 'no Note' },
      { filename: 'broken.xml', invoiceNumber: undefined, reason: 'not XML' },
    ])
  })

  it('never exports or reports anew an invoice that failed in an earlier run', async () => {
    // Arrange
    ;(getNewProcurementInvoiceRows as jest.Mock).mockResolvedValue({
      rows: invoiceRows('1', 100),
      filenames: ['resent.xml', 'unreadable.xml'],
      invoiceNumbersByFile: { 'resent.xml': '1', 'unreadable.xml': '2' },
      failedFiles: { 'unreadable.xml': 'no Note' },
    })
    ;(getHandledInvoices as jest.Mock).mockResolvedValue(
      new Map([
        ['1', { status: 'failed', failureReason: 'Anläggning 9 saknas' }],
        ['2', { status: 'failed', failureReason: 'no Note' }],
      ])
    )

    // Act
    const result = await importNewFiles()

    // Assert
    expect(result.previouslyFailed).toEqual([
      {
        filename: 'resent.xml',
        invoiceNumber: '1',
        reason: 'Anläggning 9 saknas',
      },
      { filename: 'unreadable.xml', invoiceNumber: '2', reason: 'no Note' },
    ])
    expect(result.failedInvoices).toEqual([])
    expect(result.csvLines).toBeNull()
  })

  it.each([
    [
      'in an earlier run',
      [],
      new Map([['1', { status: 'exported', failureReason: null }]]),
    ],
    ['in the same run', invoiceRows('1', 100), new Map()],
  ])(
    'does not report an unreadable file as failed when its invoice was exported %s',
    async (_case, rows, statuses) => {
      // Arrange
      ;(getNewProcurementInvoiceRows as jest.Mock).mockResolvedValue({
        rows,
        filenames: ['unreadable.xml'],
        invoiceNumbersByFile: { 'unreadable.xml': '1' },
        failedFiles: { 'unreadable.xml': 'no Note' },
      })
      ;(getHandledInvoices as jest.Mock).mockResolvedValue(statuses)

      // Act
      const result = await importNewFiles()

      // Assert
      expect(result.failedInvoices).toEqual([])
      expect(result.alreadyExported).toEqual(['1'])
    }
  )

  it('reports an invoice that was read but not exported for an unknown reason as failed', async () => {
    // Arrange
    ;(getNewProcurementInvoiceRows as jest.Mock).mockResolvedValue({
      rows: invoiceRows('1', 100),
      filenames: ['a.xml'],
      invoiceNumbersByFile: { 'a.xml': '1' },
      failedFiles: {},
    })
    ;(getHandledInvoices as jest.Mock).mockResolvedValue(new Map())
    ;(enrichProcurementInvoiceRows as jest.Mock).mockResolvedValue({
      rows: [],
      missingFacilities: {},
    })

    // Act
    const result = await importNewFiles()

    // Assert
    expect(result.failedInvoices).toEqual([
      {
        filename: 'a.xml',
        invoiceNumber: '1',
        reason: 'Fakturan exporterades inte (okänd orsak)',
      },
    ])
  })

  it('does not report a missing facility as failed when another file exported the same invoice', async () => {
    // Arrange
    ;(getNewProcurementInvoiceRows as jest.Mock).mockResolvedValue({
      rows: [...invoiceRows('1', 100), ...invoiceRows('1', 100)],
      filenames: ['a.xml', 'b.xml'],
      invoiceNumbersByFile: { 'a.xml': '1', 'b.xml': '1' },
      failedFiles: {},
    })
    ;(getHandledInvoices as jest.Mock).mockResolvedValue(new Map())
    ;(enrichProcurementInvoiceRows as jest.Mock).mockResolvedValue({
      rows: invoiceRows('1', 100),
      missingFacilities: { '1': '935999000000000001' },
    })

    // Act
    const result = await importNewFiles()

    // Assert
    expect(result.failedInvoices).toEqual([])
    expect(result.alreadyExported).toEqual(['1'])
  })
})
