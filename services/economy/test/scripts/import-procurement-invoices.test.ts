import { sendEmail } from '@src/common/adapters/infobip-adapter'
import {
  closeDatabases,
  importNewFiles,
  ImportResult,
} from '@src/services/procurement-invoice-service/service'
import { markProcurementFilesAsImported } from '@src/services/procurement-invoice-service/adapters/procurement-file-adapter'
import { recordExportedInvoices } from '@src/services/procurement-invoice-service/adapters/invoice-data-db-adapter'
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
  logger: { info: jest.fn(), error: jest.fn() },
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
  () => ({ recordExportedInvoices: jest.fn() })
)

const missingFacilities = { '226000000001': '935999000000000001' }
const missingFacilityText =
  'Fakturor med fel: 226000000001: anläggning 935999000000000001 kunde inte konteras via Xpand'

const importResult = (overrides: Partial<ImportResult>): ImportResult => ({
  filenames: ['water.xml', 'one-off.xml'],
  importedFilenames: [],
  failedFiles: {},
  alreadyExported: [],
  exportedInvoices: [],
  errors: {},
  csvLines: ['header'],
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

const emailBody = () => jest.mocked(sendEmail).mock.calls[0][2]

describe('import-procurement-invoices', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest
      .mocked(markProcurementFilesAsImported)
      .mockResolvedValue({ marked: ['water.xml', 'one-off.xml'], failed: {} })
  })

  it('reports both unreadable files and missing facilities when no invoice could be imported', async () => {
    // Arrange
    const failedFiles = { 'one-off.xml': 'first invoice line has no Note' }

    // Act
    await runScript(importResult({ failedFiles, errors: missingFacilities }))

    // Assert
    expect(emailBody()).toContain('Inga fakturor kunde importeras från 2 filer')
    expect(emailBody()).toContain('one-off.xml: first invoice line has no Note')
    expect(emailBody()).toContain(missingFacilityText)
    expect(logger.error).toHaveBeenCalledWith(
      {
        filenames: ['water.xml', 'one-off.xml'],
        failedFiles,
        missingFacilities,
      },
      'No invoices could be imported from the files'
    )
  })

  it('leaves the files and the database untouched when no invoice could be imported', async () => {
    // Act
    await runScript(importResult({ errors: missingFacilities }))

    // Assert
    expect(recordExportedInvoices).not.toHaveBeenCalled()
    expect(markProcurementFilesAsImported).not.toHaveBeenCalled()
  })

  it('reports missing facilities when other invoices were imported', async () => {
    // Act
    await runScript(
      importResult({
        errors: missingFacilities,
        csvLines: ['header', 'row'],
        exportedInvoices: [
          { invoiceNumber: '1', voucherNo: '326350001', amount: -100 },
        ],
      })
    )

    // Assert
    expect(emailBody()).toContain('Importerade fakturor: 1')
    expect(emailBody()).toContain(missingFacilityText)
  })

  it.each([null, {}])(
    'reports no invoice errors when the missing facilities are %p',
    async (errors) => {
      // Act
      await runScript(importResult({ errors }))

      // Assert
      expect(emailBody()).toContain('Fakturor med fel: Inga')
    }
  )

  it('marks only imported files and reports the ones that are kept', async () => {
    // Arrange
    jest
      .mocked(markProcurementFilesAsImported)
      .mockResolvedValue({ marked: ['water.xml'], failed: {} })

    // Act
    await runScript(
      importResult({
        importedFilenames: ['water.xml'],
        failedFiles: { 'one-off.xml': 'first invoice line has no Note' },
        csvLines: ['header', 'row'],
      })
    )

    // Assert
    expect(markProcurementFilesAsImported).toHaveBeenCalledWith(['water.xml'])
    expect(emailBody()).toContain('Filer markerade som importerade: 1')
    expect(emailBody()).toContain(
      'Filer som ligger kvar och läses igen nästa körning: one-off.xml'
    )
  })

  it('does not mention kept files when every file was imported', async () => {
    // Act
    await runScript(
      importResult({
        importedFilenames: ['water.xml', 'one-off.xml'],
        csvLines: ['header', 'row'],
      })
    )

    // Assert
    expect(emailBody()).not.toContain('Filer som ligger kvar')
  })
})
