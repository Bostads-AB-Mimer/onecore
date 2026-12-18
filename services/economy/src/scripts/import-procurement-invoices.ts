import { logger } from '@onecore/utilities'
import config from '../common/config'
import fs from 'fs/promises'
import path from 'path'
import {
  importNewFiles,
  closeDatabases,
} from '../services/procurement-invoice-service/service'
import { uploadInvoiceFile } from '../services/invoice-service/service'
import { sendEmail } from '../common/adapters/infobip-adapter'
import {
  markProcurementFilesAsHandled,
  ProcurementFileReadError,
} from '../services/procurement-invoice-service/adapters/procurement-file-adapter'
import {
  FailedProcurementInvoice,
  recordExportedInvoices,
  recordFailedInvoices,
} from '../services/procurement-invoice-service/adapters/invoice-data-db-adapter'

const timestamp = () => new Date().toLocaleString('sv').replace('T', ' ')

const subject = 'Körning: import av fakturor från Mälarenergi'

/**
 * Sends the run report. When it asks economy to handle invoices manually, a
 * report that cannot be delivered fails the run: the invoices are not retried,
 * so the email is the only way anyone learns about them.
 */
const sendNotification = async (
  notification: string[],
  { subjectSuffix, mustArrive }: { subjectSuffix?: string; mustArrive: boolean }
) => {
  const notDelivered = (err?: unknown) => {
    if (!mustArrive) return
    logger.error(
      { err, notification },
      'Economy was not notified of invoices to handle manually'
    )
    process.exitCode = 1
  }

  if (!config.scriptNotificationEmailAddresses) {
    notDelivered()
    return
  }

  try {
    await sendEmail(
      config.scriptNotificationEmailAddresses,
      subjectSuffix ? `${subject} - ${subjectSuffix}` : subject,
      notification.join('\n')
    )
  } catch (err: unknown) {
    notDelivered(err)
  }
}

const failedInvoicesSection = (
  failedInvoices: FailedProcurementInvoice[],
  unmarkedFiles: Record<string, string>
) => [
  `MÅSTE HANTERAS MANUELLT AV EKONOMI: ${failedInvoices.length} fakturor kunde inte importeras`,
  'Fakturorna är inte skickade till Xledger och importeras inte automatiskt senare.',
  ...failedInvoices.map(
    ({ filename, invoiceNumber, reason }) =>
      `- Faktura ${invoiceNumber ?? '(okänt nummer)'} (${filename}): ${reason}${
        // Without an invoice number the failure is not recorded, so a file
        // that keeps its name is reported as new in the next run.
        !invoiceNumber && unmarkedFiles[filename]
          ? '. OBS: filen kunde inte markeras som hanterad och rapporteras igen nästa körning. Hantera fakturan bara en gång.'
          : ''
      }`
  ),
  '',
]

const previouslyFailedSection = (
  previouslyFailed: FailedProcurementInvoice[]
) => [
  `TIDIGARE MISSLYCKADE FAKTUROR: ${previouslyFailed.length} fakturor misslyckades i en tidigare körning och importeras inte`,
  'Hantera dem manuellt om det inte redan är gjort.',
  ...previouslyFailed.map(
    ({ filename, invoiceNumber, reason }) =>
      `- Faktura ${invoiceNumber} (${filename}): ${reason}`
  ),
  '',
]

const listOrNone = (items: string[]) =>
  items.length > 0 ? items.join(', ') : 'Inga'

const importProcurementInvoicesScript = async () => {
  const notification: string[] = [`Körning startad: ${timestamp()}\n`]
  logger.info('Checking for new procurement invoice files')

  const result = await importNewFiles()

  if (result.filenames.length === 0) {
    logger.info('No files to process')
    return
  }

  if (result.csvLines) {
    const csvContent = result.csvLines.join('\n')
    const dateString = new Date()
      .toISOString()
      .substring(0, 10)
      .replaceAll('-', '')
    const exportedFilename = `${Date.now()}-001-${dateString}-malarenergi.gl.csv`
    await fs.writeFile(
      path.join(config.procurementInvoices.exportDirectory, exportedFilename),
      csvContent
    )

    await recordExportedInvoices(
      result.exportedInvoices,
      exportedFilename,
      () => uploadInvoiceFile(exportedFilename, csvContent)
    )
    logger.info(
      {
        filename: exportedFilename,
        invoices: result.exportedInvoices.length,
      },
      'Uploaded file to Xledger'
    )
  }

  if (result.failedInvoices.length > 0) {
    await recordFailedInvoices(result.failedInvoices)
    logger.warn(
      { failedInvoices: result.failedInvoices },
      'Invoices must be handled manually'
    )
  }

  // Failed invoices are handled manually, so their files are marked too.
  const { marked, failed } = await markProcurementFilesAsHandled(
    result.filenames
  )
  logger.info(
    { marked: marked.length, failed: Object.keys(failed).length },
    'Marked files as processed'
  )

  if (result.failedInvoices.length > 0) {
    notification.push(...failedInvoicesSection(result.failedInvoices, failed))
  }
  if (result.previouslyFailed.length > 0) {
    notification.push(...previouslyFailedSection(result.previouslyFailed))
  }
  notification.push(`Importerade fakturor: ${result.exportedInvoices.length}`)
  notification.push(
    `Redan exporterade fakturor (hoppades över): ${listOrNone(result.alreadyExported)}`
  )
  notification.push(`Filer markerade som hanterade: ${marked.length}`)
  if (Object.keys(failed).length > 0) {
    notification.push(
      `Filer som inte kunde markeras som hanterade (hämtas igen nästa körning): ${JSON.stringify(failed)}`
    )
  }
  notification.push(`Körning avslutad: ${timestamp()}\n---\n`)

  const mustArrive =
    result.failedInvoices.length > 0 || result.previouslyFailed.length > 0
  await sendNotification(notification, {
    subjectSuffix: mustArrive ? 'fakturor att hantera manuellt' : undefined,
    mustArrive,
  })
}

const abortedNotification = (err: unknown) => [
  `Körningen avbröts: ${timestamp()}\n`,
  ...(err instanceof ProcurementFileReadError
    ? [
        `Filen ${err.filename} kunde inte läsas. Inga fakturor har importerats eller markerats som hanterade, och körningen görs om nästa gång.`,
      ]
    : [
        'Körningen avbröts av ett oväntat fel. Kontrollera loggarna innan någon faktura hanteras manuellt, eftersom en del kan ha hunnit importeras.',
      ]),
  '---\n',
]

importProcurementInvoicesScript()
  .catch(async (err: unknown) => {
    logger.error({ err }, 'Import of procurement invoices failed')
    process.exitCode = 1
    await sendNotification(abortedNotification(err), {
      subjectSuffix: 'körningen avbröts',
      mustArrive: false,
    })
  })
  .finally(() => closeDatabases())
