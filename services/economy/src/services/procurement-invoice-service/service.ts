import { getNewProcurementInvoiceRows } from './adapters/procurement-file-adapter'
import {
  enrichProcurementInvoiceRows,
  closeDb as closeXpandDb,
} from './adapters/xpand-db-adapter'
import {
  getCounterPartCustomers,
  getHandledInvoices,
  getLastVoucherNumber,
  closeDb as closeInvoiceDb,
  ExportedProcurementInvoice,
  FailedProcurementInvoice,
} from './adapters/invoice-data-db-adapter'
import { InvoiceDataRow } from '../../common/types'
import { logger } from '@onecore/utilities'

const ledgerAccount = '2460'
const maxChunkNumber = 999

/**
 * Voucher number prefix for the given date: '3' + two-digit year + three-digit
 * day of year, e.g. 326279 for 2026-10-06.
 */
export const getVoucherPrefix = (date: Date = new Date()) => {
  const year = date.getFullYear()
  const dayOfYear =
    (Date.UTC(year, date.getMonth(), date.getDate()) - Date.UTC(year, 0, 0)) /
    (24 * 60 * 60 * 1000)

  return (
    '3' +
    (year % 100).toString().padStart(2, '0') +
    dayOfYear.toString().padStart(3, '0')
  )
}

/**
 * The first chunk number to use for vouchers with the given prefix, continuing
 * after the vouchers already exported on the same day.
 */
export const getFirstChunkNumber = async (voucherPrefix: string) => {
  const lastVoucherNo = await getLastVoucherNumber(voucherPrefix)
  if (!lastVoucherNo) return 1

  const lastChunkNumber = parseInt(lastVoucherNo.slice(voucherPrefix.length))
  return Number.isNaN(lastChunkNumber) ? 1 : lastChunkNumber + 1
}

export const createVoucherNumbers = (
  invoiceDataRows: InvoiceDataRow[],
  voucherPrefix: string,
  firstChunkNumber = 1
) => {
  let lastRow = invoiceDataRows[0]
  let chunkNumber = firstChunkNumber
  const chunkSize = 500
  let currentChunkSize = 0

  invoiceDataRows.forEach((invoiceDataRow: InvoiceDataRow) => {
    if (
      (invoiceDataRow.invoiceDate as string).localeCompare(
        lastRow.invoiceDate as string
      ) !== 0
    ) {
      const diff = (invoiceDataRow.invoiceDate as string).localeCompare(
        lastRow.invoiceDate as string
      )

      if (diff) {
        chunkNumber++
        currentChunkSize = 0
      }
    } else if (
      invoiceDataRow.invoiceNumber !== lastRow.invoiceNumber &&
      currentChunkSize > chunkSize
    ) {
      chunkNumber++
      currentChunkSize = 0
    }

    lastRow = invoiceDataRow
    currentChunkSize++

    if (chunkNumber > maxChunkNumber) {
      throw new Error(
        `Voucher numbers for ${voucherPrefix} exhausted (more than ${maxChunkNumber} vouchers in one day)`
      )
    }

    invoiceDataRow.voucherNo =
      voucherPrefix + chunkNumber.toString().padStart(3, '0')
  })

  return invoiceDataRows
}

/**
 * One entry per invoice with its voucher number and the amount posted to the
 * supplier ledger account.
 */
export const summarizeExportedInvoices = (
  invoiceDataRows: InvoiceDataRow[]
): ExportedProcurementInvoice[] => {
  const invoices = new Map<string, ExportedProcurementInvoice>()

  for (const row of invoiceDataRows) {
    const invoiceNumber = String(row.invoiceNumber)
    const invoice = invoices.get(invoiceNumber) ?? {
      invoiceNumber,
      voucherNo: String(row.voucherNo),
      amount: 0,
    }
    if (row.account === ledgerAccount) {
      invoice.amount += Number(row.totalAmount)
    }
    invoices.set(invoiceNumber, invoice)
  }

  return [...invoices.values()]
}

const convertInvoiceRowsToCsv = async (invoiceDataRows: InvoiceDataRow[]) => {
  const counterPartCode = (await getCounterPartCustomers()).find((customer) => {
    return customer.CustomerName === 'Mälarenergi'
  })?.CounterpartCode

  const csvHeader =
    'Voucher Type;Voucher No;Voucher Date;Account;Posting 1;Posting 2;Posting 3;Posting 4;Posting 5;Period Start;No of Periods;Subledger No;Invoice Date;Invoice No;OCR;Due Date;Text;TaxRule;Amount'

  const csvLines = invoiceDataRows.map((invoiceDataRow: InvoiceDataRow) => {
    return `MA;${invoiceDataRow.voucherNo};${(invoiceDataRow.invoiceDate as string).replaceAll('-', '')};${invoiceDataRow.account};${invoiceDataRow.costCode ?? ''};${invoiceDataRow.projectCode ?? ''};${invoiceDataRow.propertyCode ?? ''};${invoiceDataRow.freeCode ?? ''};${counterPartCode};${invoiceDataRow.periodStart};${invoiceDataRow.numPeriods};${invoiceDataRow.subledgerNumber};${(invoiceDataRow.invoiceDate as string).replaceAll('-', '')};${invoiceDataRow.invoiceNumber};${''};${(invoiceDataRow.dueDate as string).replaceAll('-', '')};${invoiceDataRow.invoiceNumber};${invoiceDataRow.vatCode || ''};${invoiceDataRow.totalAmount}`
  })

  return [csvHeader, ...csvLines]
}

export type ImportResult = {
  /** XML files downloaded and processed in this run */
  filenames: string[]
  /** Invoices that could not be imported and must be handled manually */
  failedInvoices: FailedProcurementInvoice[]
  /** Invoices skipped because they are already exported to Xledger */
  alreadyExported: string[]
  /** Invoices skipped because they failed in an earlier run */
  previouslyFailed: FailedProcurementInvoice[]
  /** Invoices included in csvLines */
  exportedInvoices: ExportedProcurementInvoice[]
  csvLines: string[] | null
}

const exportInvoiceRows = async (invoiceRows: InvoiceDataRow[]) => {
  if (invoiceRows.length === 0) {
    return { exportedInvoices: [], missingFacilities: {}, csvLines: null }
  }

  const { rows, missingFacilities } =
    await enrichProcurementInvoiceRows(invoiceRows)
  logger.info(
    { rowsIn: invoiceRows.length, rowsOut: rows.length },
    'Enriched invoice rows'
  )

  if (Object.keys(missingFacilities).length > 0) {
    logger.error({ missingFacilities }, 'Missing facilities')
  }
  if (rows.length === 0) {
    return { exportedInvoices: [], missingFacilities, csvLines: null }
  }

  const voucherPrefix = getVoucherPrefix()
  const rowsWithVouchers = createVoucherNumbers(
    rows,
    voucherPrefix,
    await getFirstChunkNumber(voucherPrefix)
  )

  return {
    exportedInvoices: summarizeExportedInvoices(rowsWithVouchers),
    missingFacilities,
    csvLines: await convertInvoiceRowsToCsv(rowsWithVouchers),
  }
}

export const importNewFiles = async (): Promise<ImportResult> => {
  const {
    rows: importedInvoiceRows,
    filenames,
    invoiceNumbersByFile,
    failedFiles,
  } = await getNewProcurementInvoiceRows()
  logger.info(
    { rows: importedInvoiceRows.length },
    'Read invoice rows from files'
  )

  const handledInvoices = await getHandledInvoices([
    ...new Set(Object.values(invoiceNumbersByFile)),
  ])
  const { exportedInvoices, missingFacilities, csvLines } =
    await exportInvoiceRows(
      importedInvoiceRows.filter(
        (row) => !handledInvoices.has(String(row.invoiceNumber))
      )
    )

  const exportedNow = new Set(
    exportedInvoices.map(({ invoiceNumber }) => invoiceNumber)
  )
  const alreadyExported = new Set<string>()
  const previouslyFailed = new Map<string, FailedProcurementInvoice>()
  const failedInvoices: FailedProcurementInvoice[] = []

  for (const filename of filenames) {
    const invoiceNumber: string | undefined = invoiceNumbersByFile[filename]
    const handled = invoiceNumber
      ? handledInvoices.get(invoiceNumber)
      : undefined
    const readError: string | undefined = failedFiles[filename]
    const facilityId: string | undefined = invoiceNumber
      ? missingFacilities[invoiceNumber]
      : undefined

    if (invoiceNumber && handled?.status === 'failed') {
      previouslyFailed.set(invoiceNumber, {
        filename,
        invoiceNumber,
        reason: handled.failureReason ?? '',
      })
    } else if (invoiceNumber && handled?.status === 'exported') {
      alreadyExported.add(invoiceNumber)
    } else if (invoiceNumber && exportedNow.has(invoiceNumber)) {
      // Another file in this run had a working version of the same invoice.
      // Reporting this one as failed would get it booked a second time by hand.
      if (readError || facilityId) alreadyExported.add(invoiceNumber)
    } else {
      failedInvoices.push({
        filename,
        invoiceNumber,
        // Swedish: shown to economy staff in the notification email
        reason:
          readError ??
          (facilityId
            ? `Anläggning ${facilityId} kunde inte konteras via Xpand`
            : 'Fakturan exporterades inte (okänd orsak)'),
      })
    }
  }

  if (alreadyExported.size > 0 || previouslyFailed.size > 0) {
    logger.warn(
      {
        alreadyExported: [...alreadyExported],
        previouslyFailed: [...previouslyFailed.keys()],
      },
      'Skipping invoices that have already been handled'
    )
  }

  return {
    filenames,
    failedInvoices,
    alreadyExported: [...alreadyExported],
    previouslyFailed: [...previouslyFailed.values()],
    exportedInvoices,
    csvLines,
  }
}

export const closeDatabases = () => {
  closeXpandDb()
  closeInvoiceDb()
}
