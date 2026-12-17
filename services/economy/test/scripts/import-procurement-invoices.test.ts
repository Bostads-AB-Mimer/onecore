import { sendEmail } from '@src/common/adapters/infobip-adapter'
import {
  closeDatabases,
  importNewFiles,
  ImportResult,
} from '@src/services/procurement-invoice-service/service'
import { markProcurementFilesAsImported } from '@src/services/procurement-invoice-service/adapters/procurement-file-adapter'
import {
  FailedProcurementInvoice,
  recordExportedInvoices,
  recordFailedInvoices,
} from '@src/services/procurement-invoice-service/adapters/invoice-data-db-adapter'
import { logger } from '@onecore/utilities'

// Mocked so that the script, which is loaded in an isolated module registry,
// shares them with the test.
jest.mock('@src/common/config', () => ({
  __esModule: true,
  default: {
    scriptNotificationEmailAddresses: 'test@example.com',
    procurementInvoices: { exportDirectory: 'export' },
  },
}))
jest.mock('@onecore/utilities', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))
jest.mock('fs/promises', () => ({
  __esModule: true,
  default: { writeFile: jest.fn() },
}))
jest.mock('@src/common/adapters/infobip-adapter', () => ({
  sendEmail: jest.fn(),
}))
jest.mock('@src/services/invoice-service/service', () => ({
  uploadInvoiceFile: jest.fn(),
}))
jest.mock('@src/services/procurement-invoice-service/service', () => ({
  importNewFiles: jest.fn(),
  closeDatabases: jest.fn(),
}))
jest.mock(
  '@src/services/procurement-invoice-service/adapters/procurement-file-adapter',
  () => ({ markProcurementFilesAsImported: jest.fn() })
)
jest.mock(
  '@src/services/procurement-invoice-service/adapters/invoice-data-db-adapter',
  () => ({ recordExportedInvoices: jest.fn(), recordFailedInvoices: jest.fn() })
)

const failedInvoices: FailedProcurementInvoice[] = [
  {
    filename: 'water.xml',
    invoiceNumber: '226000000001',
    reason: 'Anläggning 935999000000000001 kunde inte konteras via Xpand',
  },
  { filename: 'broken.xml', reason: 'No Invoice element in XML file' },
]

const exportedInvoices = [
  { invoiceNumber: '1', voucherNo: '326350001', amount: -100 },
]

const importResult = (overrides: Partial<ImportResult>): ImportResult => ({
  filenames: ['ok.xml', 'water.xml', 'broken.xml'],
  failedInvoices: [],
  alreadyExported: [],
  previouslyFailed: [],
  exportedInvoices: [],
  csvLines: null,
  ...overrides,
})

// The script runs when its module is loaded and closes the databases last.
const runScript = async (result: ImportResult) => {
  jest.mocked(importNewFiles).mockResolvedValue(result)
  const finished = new Promise<void>((resolve) =>
    jest.mocked(closeDatabases).mockImplementation(() => resolve())
  )
  jest.isolateModules(() => {
    require('@src/scripts/import-procurement-invoices')
  })
  await finished
}

const emailSubject = () => jest.mocked(sendEmail).mock.calls[0][1]
const emailBody = () => jest.mocked(sendEmail).mock.calls[0][2]

describe('import-procurement-invoices', () => {
  const originalExitCode = process.exitCode

  beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(sendEmail).mockResolvedValue(undefined)
    jest
      .mocked(markProcurementFilesAsImported)
      .mockImplementation(async (filenames) => ({
        marked: filenames,
        failed: {},
      }))
  })

  afterEach(() => {
    process.exitCode = originalExitCode
  })

  it.each([
    ['every invoice failed', {}],
    [
      'other invoices were exported',
      { exportedInvoices, csvLines: ['header', 'row'] },
    ],
  ])(
    'records the failed invoices and marks every file when %s',
    async (_case, overrides) => {
      // Act
      await runScript(importResult({ failedInvoices, ...overrides }))

      // Assert
      expect(recordFailedInvoices).toHaveBeenCalledWith(failedInvoices)
      expect(markProcurementFilesAsImported).toHaveBeenCalledWith([
        'ok.xml',
        'water.xml',
        'broken.xml',
      ])
    }
  )

  it('tells economy to handle the failed invoices manually', async () => {
    // Act
    await runScript(importResult({ failedInvoices }))

    // Assert
    expect(emailSubject()).toContain('fakturor att hantera manuellt')
    expect(emailBody()).toContain(
      'MÅSTE HANTERAS MANUELLT AV EKONOMI: 2 fakturor kunde inte importeras'
    )
    expect(emailBody()).toContain(
      '- Faktura 226000000001 (water.xml): Anläggning 935999000000000001 kunde inte konteras via Xpand'
    )
    expect(emailBody()).toContain(
      '- Faktura (okänt nummer) (broken.xml): No Invoice element in XML file'
    )
  })

  it('asks for no manual handling when every invoice was imported', async () => {
    // Act
    await runScript(
      importResult({ exportedInvoices, csvLines: ['header', 'row'] })
    )

    // Assert
    expect(recordFailedInvoices).not.toHaveBeenCalled()
    expect(emailSubject()).not.toContain('manuellt')
    expect(emailBody()).not.toContain('MÅSTE HANTERAS MANUELLT')
    expect(emailBody()).toContain('Importerade fakturor: 1')
  })

  it('lists invoices that failed in an earlier run', async () => {
    // Act
    await runScript(importResult({ previouslyFailed: ['226000000001'] }))

    // Assert
    expect(emailBody()).toContain(
      'Tidigare misslyckade fakturor som ska hanteras manuellt (hoppades över): 226000000001'
    )
  })

  it('leaves all files and records no failures when the upload fails', async () => {
    // Arrange
    jest
      .mocked(recordExportedInvoices)
      .mockRejectedValueOnce(new Error('SFTP down'))

    // Act
    await runScript(
      importResult({
        failedInvoices,
        exportedInvoices,
        csvLines: ['header', 'row'],
      })
    )

    // Assert
    expect(recordFailedInvoices).not.toHaveBeenCalled()
    expect(markProcurementFilesAsImported).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
  })

  it('fails the run when economy could not be told about failed invoices', async () => {
    // Arrange
    jest.mocked(sendEmail).mockRejectedValue(new Error('Infobip down'))

    // Act
    await runScript(importResult({ failedInvoices }))

    // Assert
    expect(process.exitCode).toBe(1)
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ failedInvoices }),
      'Economy was not notified of invoices to handle manually'
    )
  })

  it('does not fail the run when the email fails and nothing needs handling', async () => {
    // Arrange
    jest.mocked(sendEmail).mockRejectedValue(new Error('Infobip down'))

    // Act
    await runScript(
      importResult({ exportedInvoices, csvLines: ['header', 'row'] })
    )

    // Assert
    expect(process.exitCode).toBe(originalExitCode)
  })
})
