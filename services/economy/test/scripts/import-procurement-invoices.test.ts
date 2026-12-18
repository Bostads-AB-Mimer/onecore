import config from '@src/common/config'
import { sendEmail } from '@src/common/adapters/infobip-adapter'
import {
  closeDatabases,
  importNewFiles,
  ImportResult,
} from '@src/services/procurement-invoice-service/service'
import {
  markProcurementFilesAsHandled,
  ProcurementFileReadError,
} from '@src/services/procurement-invoice-service/adapters/procurement-file-adapter'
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
  () => {
    // The real module connects to sftp when loaded, so only its error class
    // is recreated here.
    class ProcurementFileReadError extends Error {
      constructor(readonly filename: string) {
        super(`Could not read ${filename}`)
      }
    }
    return {
      markProcurementFilesAsHandled: jest.fn(),
      ProcurementFileReadError,
    }
  }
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
      .mocked(markProcurementFilesAsHandled)
      .mockImplementation(async (filenames: string[]) => ({
        marked: filenames,
        failed: {},
      }))
  })

  afterEach(() => {
    process.exitCode = originalExitCode
    config.scriptNotificationEmailAddresses = 'test@example.com'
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
      // Arrange
      const result = importResult({ failedInvoices, ...overrides })

      // Act
      await runScript(result)

      // Assert
      expect(recordFailedInvoices).toHaveBeenCalledWith(failedInvoices)
      expect(markProcurementFilesAsHandled).toHaveBeenCalledWith([
        'ok.xml',
        'water.xml',
        'broken.xml',
      ])
    }
  )

  it('tells economy to handle the failed invoices manually', async () => {
    // Arrange
    const result = importResult({ failedInvoices })

    // Act
    await runScript(result)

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
    // Arrange
    const result = importResult({
      exportedInvoices,
      csvLines: ['header', 'row'],
    })

    // Act
    await runScript(result)

    // Assert
    expect(recordFailedInvoices).not.toHaveBeenCalled()
    expect(emailSubject()).not.toContain('manuellt')
    expect(emailBody()).not.toContain('MÅSTE HANTERAS MANUELLT')
    expect(emailBody()).toContain('Importerade fakturor: 1')
  })

  it('asks economy again to handle invoices that failed in an earlier run', async () => {
    // Arrange
    const result = importResult({
      previouslyFailed: [
        {
          filename: 'water-again.xml',
          invoiceNumber: '226000000001',
          reason: 'Anläggning 935999000000000001 kunde inte konteras via Xpand',
        },
      ],
    })

    // Act
    await runScript(result)

    // Assert
    expect(emailSubject()).toContain('fakturor att hantera manuellt')
    expect(emailBody()).toContain(
      'TIDIGARE MISSLYCKADE FAKTUROR: 1 fakturor misslyckades i en tidigare körning och importeras inte'
    )
    expect(emailBody()).toContain(
      '- Faktura 226000000001 (water-again.xml): Anläggning 935999000000000001 kunde inte konteras via Xpand'
    )
  })

  it('warns that a failed file without invoice number that kept its name is reported again', async () => {
    // Arrange
    jest.mocked(markProcurementFilesAsHandled).mockResolvedValue({
      marked: ['ok.xml', 'water.xml'],
      failed: { 'broken.xml': 'Permission denied' },
    })

    // Act
    await runScript(importResult({ failedInvoices }))

    // Assert
    expect(emailBody()).toContain(
      '- Faktura (okänt nummer) (broken.xml): No Invoice element in XML file. OBS: filen kunde inte markeras som hanterad och rapporteras igen nästa körning. Hantera fakturan bara en gång.'
    )
    expect(emailBody()).not.toMatch(/water\.xml\): .*OBS/)
  })

  it('fails the run when no address is configured for invoices to handle manually', async () => {
    // Arrange
    config.scriptNotificationEmailAddresses = ''

    // Act
    await runScript(importResult({ failedInvoices }))

    // Assert
    expect(sendEmail).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
    expect(logger.error).toHaveBeenCalledWith(
      expect.anything(),
      'Economy was not notified of invoices to handle manually'
    )
  })

  it('stops without recording or marking anything when a file cannot be read', async () => {
    // Arrange
    jest
      .mocked(importNewFiles)
      .mockRejectedValue(new ProcurementFileReadError('water.xml', 'EIO'))
    const finished = new Promise<void>((resolve) =>
      jest.mocked(closeDatabases).mockImplementation(() => resolve())
    )

    // Act
    jest.isolateModules(() => {
      require('@src/scripts/import-procurement-invoices')
    })
    await finished

    // Assert
    expect(recordExportedInvoices).not.toHaveBeenCalled()
    expect(recordFailedInvoices).not.toHaveBeenCalled()
    expect(markProcurementFilesAsHandled).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
    expect(emailSubject()).toContain('körningen avbröts')
    expect(emailBody()).toContain(
      'Filen water.xml kunde inte läsas. Inga fakturor har importerats eller markerats som hanterade, och körningen görs om nästa gång.'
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
    expect(markProcurementFilesAsHandled).not.toHaveBeenCalled()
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
      expect.objectContaining({ err: expect.any(Error) }),
      'Economy was not notified of invoices to handle manually'
    )
  })

  it('does not fail the run when the email fails and nothing needs handling', async () => {
    // Arrange
    jest.mocked(sendEmail).mockRejectedValue(new Error('Infobip down'))
    const result = importResult({
      exportedInvoices,
      csvLines: ['header', 'row'],
    })

    // Act
    await runScript(result)

    // Assert
    expect(process.exitCode).toBe(originalExitCode)
  })
})
