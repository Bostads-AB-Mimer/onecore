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
import { markProcurementFilesAsImported } from '../services/procurement-invoice-service/adapters/procurement-file-adapter'
import {
  FailedProcurementInvoice,
  recordExportedInvoices,
  recordFailedInvoices,
} from '../services/procurement-invoice-service/adapters/invoice-data-db-adapter'

const timestamp = () => new Date().toLocaleString('sv').replace('T', ' ')

const sendNotification = async (
  notification: string[],
  failedInvoices: FailedProcurementInvoice[]
) => {
  if (!config.scriptNotificationEmailAddresses) return

  const subject = 'Körning: import av fakturor från Mälarenergi'

  try {
    await sendEmail(
      config.scriptNotificationEmailAddresses,
      failedInvoices.length > 0
        ? `${subject} - fakturor att hantera manuellt`
        : subject,
      notification.join('\n')
    )
  } catch (err: unknown) {
    // The invoices are already exported, so a failed email is not a failed
    // import. But failed invoices are not retried, so without the email nobody
    // knows that they must be handled manually.
    if (failedInvoices.length > 0) {
      logger.error(
        { err, failedInvoices },
        'Economy was not notified of invoices to handle manually'
      )
      process.exitCode = 1
    }
  }
}

const failedInvoicesSection = (failedInvoices: FailedProcurementInvoice[]) => [
  `MÅSTE HANTERAS MANUELLT AV EKONOMI: ${failedInvoices.length} fakturor kunde inte importeras`,
  'Fakturorna är inte skickade till Xledger. De är markerade som hanterade och läses inte in igen.',
  ...failedInvoices.map(
    ({ filename, invoiceNumber, reason }) =>
      `- Faktura ${invoiceNumber ?? '(okänt nummer)'} (${filename}): ${reason}`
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
  const { marked, failed } = await markProcurementFilesAsImported(
    result.filenames
  )
  logger.info(
    { marked: marked.length, failed: Object.keys(failed).length },
    'Marked files as processed'
  )

  if (result.failedInvoices.length > 0) {
    notification.push(...failedInvoicesSection(result.failedInvoices))
  }
  notification.push(`Importerade fakturor: ${result.exportedInvoices.length}`)
  notification.push(
    `Redan exporterade fakturor (hoppades över): ${listOrNone(result.alreadyExported)}`
  )
  notification.push(
    `Tidigare misslyckade fakturor som ska hanteras manuellt (hoppades över): ${listOrNone(result.previouslyFailed)}`
  )
  notification.push(`Filer markerade som hanterade: ${marked.length}`)
  if (Object.keys(failed).length > 0) {
    notification.push(
      `Filer som inte kunde markeras som hanterade (hämtas igen nästa körning): ${JSON.stringify(failed)}`
    )
  }
  notification.push(`Körning avslutad: ${timestamp()}\n---\n`)

  await sendNotification(notification, result.failedInvoices)
}

importProcurementInvoicesScript()
  .catch((err) => {
    logger.error({ err }, 'Import of procurement invoices failed')
    process.exitCode = 1
  })
  .finally(() => closeDatabases())
