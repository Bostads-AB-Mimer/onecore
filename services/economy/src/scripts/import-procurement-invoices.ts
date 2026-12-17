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
import { recordExportedInvoices } from '../services/procurement-invoice-service/adapters/invoice-data-db-adapter'

const timestamp = () => new Date().toLocaleString('sv').replace('T', ' ')

const sendNotification = async (notification: string[]) => {
  if (!config.scriptNotificationEmailAddresses) return

  try {
    await sendEmail(
      config.scriptNotificationEmailAddresses,
      'Körning: import av fakturor från Mälarenergi',
      notification.join('\n')
    )
  } catch {
    // Do not fail script even if email fails
  }
}

const failedFilesLine = (failedFiles: Record<string, string>) =>
  `Filer som inte kunde läsas (fakturan är inte importerad): ${
    Object.keys(failedFiles).length > 0
      ? Object.entries(failedFiles)
          .map(([filename, reason]) => `${filename}: ${reason}`)
          .join(', ')
      : 'Inga'
  }`

const missingFacilitiesLine = (
  missingFacilities: Record<string, string> | null
) =>
  `Fakturor med fel: ${
    missingFacilities && Object.keys(missingFacilities).length > 0
      ? Object.entries(missingFacilities)
          .map(
            ([invoiceNumber, facilityId]) =>
              `${invoiceNumber}: anläggning ${facilityId} kunde inte konteras via Xpand`
          )
          .join(', ')
      : 'Inga'
  }`

const importProcurementInvoicesScript = async () => {
  const notification: string[] = [`Körning startad: ${timestamp()}\n`]
  logger.info('Checking for new procurement invoice files')

  const result = await importNewFiles()

  if (result.filenames.length === 0) {
    logger.info('No files to process')
    return
  }

  const invoiceLines = result.csvLines
  const hasNewInvoices = !!invoiceLines && invoiceLines.length > 1

  if (!hasNewInvoices && result.alreadyExported.length === 0) {
    // Every invoice failed, either when its file was read or because its
    // facility was not found in Xpand. Leave the files on the sftp server so
    // they are retried in the next run.
    logger.error(
      {
        filenames: result.filenames,
        failedFiles: result.failedFiles,
        missingFacilities: result.errors,
      },
      'No invoices could be imported from the files'
    )
    notification.push(
      `Inga fakturor kunde importeras från ${result.filenames.length} filer. Filerna ligger kvar och läses igen nästa körning.`
    )
    notification.push(failedFilesLine(result.failedFiles))
    notification.push(missingFacilitiesLine(result.errors))
    notification.push(`Körning avslutad: ${timestamp()}\n---\n`)
    await sendNotification(notification)
    return
  }

  if (hasNewInvoices) {
    const csvContent = invoiceLines.join('\n')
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

  // Files with a failed invoice keep their name, so they are retried in the
  // next run.
  const { marked, failed } = await markProcurementFilesAsImported(
    result.importedFilenames
  )
  const keptFilenames = result.filenames.filter(
    (filename) => !result.importedFilenames.includes(filename)
  )
  logger.info(
    {
      marked: marked.length,
      failed: Object.keys(failed).length,
      kept: keptFilenames.length,
    },
    'Marked files as processed'
  )

  notification.push(`Importerade fakturor: ${result.exportedInvoices.length}`)
  notification.push(
    `Redan exporterade fakturor (hoppades över): ${result.alreadyExported.length > 0 ? result.alreadyExported.join(', ') : 'Inga'}`
  )
  notification.push(failedFilesLine(result.failedFiles))
  notification.push(missingFacilitiesLine(result.errors))
  notification.push(`Filer markerade som importerade: ${marked.length}`)
  if (keptFilenames.length > 0) {
    notification.push(
      `Filer som ligger kvar och läses igen nästa körning: ${keptFilenames.join(', ')}`
    )
  }
  if (Object.keys(failed).length > 0) {
    notification.push(
      `Filer som inte kunde markeras som importerade (hämtas igen nästa körning): ${JSON.stringify(failed)}`
    )
  }
  notification.push(`Körning avslutad: ${timestamp()}\n---\n`)

  await sendNotification(notification)
}

importProcurementInvoicesScript()
  .catch((err) => {
    logger.error({ err }, 'Import of procurement invoices failed')
    process.exitCode = 1
  })
  .finally(() => closeDatabases())
