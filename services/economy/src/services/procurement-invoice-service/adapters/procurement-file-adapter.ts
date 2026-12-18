import fs from 'fs/promises'
import config from '../../../common/config'
import { XMLParser, XMLValidator } from 'fast-xml-parser'
import path from 'path'
import { InvoiceDataRow } from '../../../common/types'
import { logger } from '@onecore/utilities'
import SftpClient from 'ssh2-sftp-client'
import { getPeriodInformationFromDateStrings } from '../../common/adapters/xledger-adapter'

const sftpConfig: SftpClient.ConnectOptions = {
  host: config.procurementInvoices.sftp.host,
  username: config.procurementInvoices.sftp.username,
  password: config.procurementInvoices.sftp.password,
  port: config.procurementInvoices.sftp.port ?? 22,
}

if (config.procurementInvoices.sftp.useSshDss) {
  sftpConfig.algorithms = {
    serverHostKey: ['ssh-dss'],
  }
}

if (!config.procurementInvoices.sftp.directory) {
  throw new Error(
    'Procurement invoices sftp config is missing directory property'
  )
}
const directory = config.procurementInvoices.sftp.directory

const xmlParserOptions = {
  ignoreAttributes: false,
  ignoreNameSpace: false,
  removeNSPrefix: true,
  // An invoice with a single <InvoiceLine> would otherwise parse to an object
  // instead of an array
  isArray: (name: string) => name === 'InvoiceLine',
}

enum ProcurementInvoiceType {
  electricity = 1,
  water = 2,
  heating = 3,
  cooling = 4,
  solar = 5,
}

const ledgerAccount = '2460'
const subledgerNumber = '53984290'

const accountMap: Record<ProcurementInvoiceType, { costAccount: string }> = {
  [ProcurementInvoiceType.electricity]: {
    costAccount: '4611',
  },
  [ProcurementInvoiceType.water]: { costAccount: '4631' },
  [ProcurementInvoiceType.heating]: {
    costAccount: '4621',
  },
  [ProcurementInvoiceType.cooling]: {
    costAccount: '4651',
  },
  [ProcurementInvoiceType.solar]: {
    costAccount: '3692',
  },
}

const isoDatePattern = /^\d{4}-\d{2}-\d{2}/

/**
 * A file that could not be read, as opposed to one whose content is wrong.
 * The import stops without recording or marking anything, so the run is
 * retried, since the cause (e.g. a full disk or a file still being uploaded)
 * may be gone next time.
 */
export class ProcurementFileReadError extends Error {
  readonly code = 'procurement-file-unreadable'

  constructor(
    readonly filename: string,
    reason: string
  ) {
    super(`Could not read ${filename}: ${reason}`)
    this.name = 'ProcurementFileReadError'
  }
}

/** The invoice number, or undefined when it is missing or not digits only. */
const getInvoiceNumber = (procurementInvoice: { ID?: unknown }) => {
  // An <ID> with attributes parses to an object, which fails the test too
  const id = String(procurementInvoice.ID ?? '')
  return /^\d+$/.test(id) ? id : undefined
}

/**
 * Cost period for the invoice, taken from <InvoicingPeriod> and expressed
 * relative to IssueDate as Xledger expects: periodStart is the month offset
 * from the invoice date (e.g. -1 for the month before) and numPeriods the
 * number of months the cost is spread over. Both are empty when the period is
 * the invoice month itself.
 *
 * Procurement invoices bill consumption after the fact, so a period that
 * starts before the invoice month is always booked whole on the month before
 * the invoice month: never further back and never spread over several months.
 * Meter-reading periods rarely follow calendar months (e.g. 27 Oct – 24 Nov),
 * and spreading them evenly per month would put far too much in the earlier
 * month.
 *
 * Examples with IssueDate 2026-12-04:
 * - 2026-11-01 – 2026-11-30 gives periodStart -1, numPeriods 1
 * - 2026-10-27 – 2026-11-24 gives periodStart -1, numPeriods 1 (all November)
 */
export const getPeriodInfo = (procurementInvoice: {
  IssueDate: string
  InvoicingPeriod?: { StartDateTime?: unknown; EndDateTime?: unknown }
}) => {
  const start = procurementInvoice.InvoicingPeriod?.StartDateTime
  const end = procurementInvoice.InvoicingPeriod?.EndDateTime

  if (
    typeof start !== 'string' ||
    typeof end !== 'string' ||
    !isoDatePattern.test(start) ||
    !isoDatePattern.test(end) ||
    end < start
  ) {
    throw new Error('Missing or invalid InvoicingPeriod in XML invoice')
  }

  const { periodStart, periods } = getPeriodInformationFromDateStrings(
    procurementInvoice.IssueDate,
    start,
    end
  )

  // A negative periodStart means the period starts before the invoice month.
  if (Number(periodStart) < 0) {
    return { periodStart: '-1', numPeriods: '1' }
  }

  return { periodStart, numPeriods: periods }
}

const getTaxRule = (
  totalAmount: number,
  totalVat: number,
  invoiceType: ProcurementInvoiceType
) => {
  const vatRate = Math.round((totalVat * 100) / (totalAmount - totalVat))

  switch (vatRate) {
    case 25:
      return invoiceType === ProcurementInvoiceType.solar ? '2' : '1'
    case 12:
      return invoiceType === ProcurementInvoiceType.solar ? '21' : '11'
    case 6:
      return invoiceType === ProcurementInvoiceType.solar ? '22' : '12'
    default:
      return ''
  }
}

const transformXmlToInvoiceRows = (
  procurementInvoice: any
): InvoiceDataRow[] => {
  if (!getInvoiceNumber(procurementInvoice)) {
    throw new Error('Missing or invalid invoice number (ID) in XML invoice')
  }

  if (
    typeof procurementInvoice.IssueDate !== 'string' ||
    !isoDatePattern.test(procurementInvoice.IssueDate)
  ) {
    throw new Error('Missing or invalid IssueDate in XML invoice')
  }

  const invoiceLines = procurementInvoice['InvoiceLine']
  if (!Array.isArray(invoiceLines) || invoiceLines.length === 0) {
    logger.error(
      { parsedXml: procurementInvoice },
      'No invoice lines in XML invoice'
    )
    throw new Error('No invoice lines in XML invoice')
  }
  const firstLineNote =
    typeof invoiceLines[0]?.Note === 'string' ? invoiceLines[0].Note : ''

  let invoiceType: ProcurementInvoiceType | undefined

  let isCredit = false

  if (procurementInvoice['ID'].toString().startsWith('5')) {
    // Reimbursment for solar production, reverse amounts
    invoiceType = ProcurementInvoiceType.solar
    isCredit = true
    console.log('SOLAR!', procurementInvoice['ID'])
  } else if (procurementInvoice['ID'].toString().startsWith('3')) {
    // Credit invoice, reverse amounts
    isCredit = true
  } else {
    // Normal invoice
    switch (firstLineNote.split(' ')[0].toLowerCase()) {
      case 'elhandel':
        invoiceType = ProcurementInvoiceType.electricity
        break
      case 'elnät':
        invoiceType = ProcurementInvoiceType.electricity
        break
      case 'vatten':
        invoiceType = ProcurementInvoiceType.water
        break
      case 'fjärrvärme':
        invoiceType = ProcurementInvoiceType.heating
        break
      case 'fjärrkyla':
        invoiceType = ProcurementInvoiceType.cooling
        break
    }
  }

  if (!invoiceType) {
    logger.error(
      { invoiceLine: firstLineNote },
      'Could not determine invoice type from xml'
    )
    throw new Error(
      firstLineNote
        ? `Could not determine invoice type from xml (first line note: "${firstLineNote}")`
        : 'Could not determine invoice type from xml (first invoice line has no Note)'
    )
  }

  const periodInfo = getPeriodInfo(procurementInvoice)
  let invoiceAmount =
    procurementInvoice.LegalTotal.TaxInclusiveTotalAmount['#text']
  const facilityId = String(
    procurementInvoice.Delivery?.DeliveryAddress?.ID ?? ''
  )
  // The Xpand lookup only accepts digits and would otherwise stop the whole run
  if (!/^\d+$/.test(facilityId)) {
    throw new Error('Missing or invalid facility id in XML invoice')
  }
  const invoiceNumber = procurementInvoice.ID
  let vatAmount = procurementInvoice.TaxTotal.TotalTaxAmount['#text']

  if (isCredit) {
    invoiceAmount = -invoiceAmount
    vatAmount = -vatAmount
  }

  return [
    {
      invoiceNumber,
      account: ledgerAccount,
      totalAmount: -invoiceAmount,
      invoiceDate: procurementInvoice.IssueDate,
      dueDate: procurementInvoice.PaymentMeans.DuePaymentDate,
      facilityId,
      periodStart: '',
      numPeriods: '',
      subledgerNumber: subledgerNumber,
    },
    {
      invoiceNumber,
      account: accountMap[invoiceType].costAccount,
      totalAmount: invoiceAmount,
      vatCode: getTaxRule(invoiceAmount, vatAmount, invoiceType),
      facilityId,
      invoiceDate: procurementInvoice.IssueDate,
      dueDate: procurementInvoice.PaymentMeans.DuePaymentDate,
      periodStart: periodInfo.periodStart,
      numPeriods: periodInfo.numPeriods,
      subledgerNumber: subledgerNumber,
    },
  ]
}

const errorText = (err: unknown) =>
  err instanceof Error ? err.message : String(err)

const readXmlFiles = async (xmlFileNames: string[]) => {
  const xmlFiles: { filename: string; invoice: any }[] = []
  const failedFiles: Record<string, string> = {}

  for (const xmlFileName of xmlFileNames) {
    let xmlText: string
    try {
      xmlText = (
        await fs.readFile(
          path.join(config.procurementInvoices.importDirectory, xmlFileName)
        )
      ).toString('utf8')
    } catch (err: unknown) {
      throw new ProcurementFileReadError(xmlFileName, errorText(err))
    }

    // Not well-formed XML is usually a file that was still being uploaded
    const validation = XMLValidator.validate(xmlText)
    if (validation !== true) {
      throw new ProcurementFileReadError(
        xmlFileName,
        `not well-formed XML (${validation.err.msg})`
      )
    }

    try {
      const parser = new XMLParser(xmlParserOptions)
      const xmlContents = parser.parse(xmlText)['Invoice']
      if (!xmlContents) {
        throw new Error('No Invoice element in XML file')
      }
      xmlFiles.push({ filename: xmlFileName, invoice: xmlContents })
    } catch (err: unknown) {
      logger.error({ xmlFileName, err }, 'Error reading xml file')
      failedFiles[xmlFileName] = errorText(err)
    }
  }

  // Sort files to be able to group them into the same vouchers later
  xmlFiles.sort(({ invoice: fileA }, { invoice: fileB }) => {
    // Invoices without a valid IssueDate or InvoicingPeriod sort first and are
    // rejected when transformed, so compare the raw strings here.
    const periodA = fileA.InvoicingPeriod ?? {}
    const periodB = fileB.InvoicingPeriod ?? {}

    return (
      String(fileA.IssueDate ?? '').localeCompare(
        String(fileB.IssueDate ?? '')
      ) ||
      String(periodA.StartDateTime ?? '').localeCompare(
        String(periodB.StartDateTime ?? '')
      ) ||
      String(periodA.EndDateTime ?? '').localeCompare(
        String(periodB.EndDateTime ?? '')
      ) ||
      (fileA.ID as number) - (fileB.ID as number)
    )
  })

  return { xmlFiles, failedFiles }
}

const getXmlFilenames = async () => {
  const sftp = new SftpClient()
  try {
    await sftp.connect(sftpConfig)
    const files = await sftp.list(directory, (fileInfo) => {
      return fileInfo.name.toLowerCase().endsWith('.xml')
    })

    return files.map((fileInfo) => fileInfo.name)
  } catch (err) {
    logger.error({ err }, 'Could not get xml filenames from sftp')
    throw new Error('SFTP : ' + JSON.stringify(err))
  } finally {
    await sftp.end()
  }
}

/**
 * Copy files from sftp to local filesystem, using a single connection
 */
const getFiles = async (filenames: string[]) => {
  if (filenames.length === 0) return

  const sftp = new SftpClient()
  try {
    await sftp.connect(sftpConfig)
    for (const filename of filenames) {
      await sftp.fastGet(
        path.join(directory, filename),
        path.join(config.procurementInvoices.importDirectory, filename)
      )
    }
  } catch (err) {
    throw new Error('SFTP : ' + JSON.stringify(err))
  } finally {
    await sftp.end()
  }
}

const importedFilename = (filename: string) =>
  filename.replace(/\.xml$/i, '.xml-imported')

export const getNewProcurementInvoiceRows = async (): Promise<{
  rows: InvoiceDataRow[]
  filenames: string[]
  /** The invoice number of each file that has one, including failed files */
  invoiceNumbersByFile: Record<string, string>
  /** Files whose content could not be used, with the reason */
  failedFiles: Record<string, string>
}> => {
  const xmlFilenames = await getXmlFilenames()
  logger.info(
    { numberOfFiles: xmlFilenames.length },
    'Got xml filenames, copying files from sftp'
  )
  await getFiles(xmlFilenames)
  logger.info({ numberOfFiles: xmlFilenames.length }, 'Processing xml files')

  const { xmlFiles, failedFiles } = await readXmlFiles(xmlFilenames)

  const invoiceRows: InvoiceDataRow[] = []
  const invoiceNumbersByFile: Record<string, string> = {}

  for (const { filename, invoice } of xmlFiles) {
    const invoiceNumber = getInvoiceNumber(invoice)
    if (invoiceNumber) {
      invoiceNumbersByFile[filename] = invoiceNumber
    }
    try {
      invoiceRows.push(...transformXmlToInvoiceRows(invoice))
    } catch (err: unknown) {
      logger.error({ err, filename }, 'Error transforming xml file')
      failedFiles[filename] = errorText(err)
    }
  }

  return {
    rows: invoiceRows,
    filenames: xmlFilenames,
    invoiceNumbersByFile,
    failedFiles,
  }
}

/**
 * Renames the given files on the sftp server to *.xml-imported, using a
 * single connection, and removes the local copies.
 *
 * Does not throw: a file that cannot be renamed is reported in `failed` and
 * will be picked up again by the next run, where its invoice is skipped
 * because it is already recorded as exported or failed.
 */
export const markProcurementFilesAsHandled = async (
  filenames: string[]
): Promise<{ marked: string[]; failed: Record<string, string> }> => {
  const marked: string[] = []
  const failed: Record<string, string> = {}

  if (filenames.length === 0) return { marked, failed }

  const sftp = new SftpClient()
  try {
    await sftp.connect(sftpConfig)

    for (const filename of filenames) {
      try {
        await sftp.rename(
          path.join(directory, filename),
          path.join(directory, importedFilename(filename))
        )
        marked.push(filename)
      } catch (err) {
        failed[filename] = err instanceof Error ? err.message : String(err)
        logger.error({ err, filename }, 'Could not mark file as imported')
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    logger.error({ err }, 'Could not connect to sftp to mark files as imported')
    filenames
      .filter((filename) => !marked.includes(filename) && !failed[filename])
      .forEach((filename) => (failed[filename] = message))
  } finally {
    await sftp.end().catch(() => undefined)
  }

  for (const filename of filenames) {
    await fs.rm(
      path.join(config.procurementInvoices.importDirectory, filename),
      {
        force: true,
      }
    )
  }

  return { marked, failed }
}
