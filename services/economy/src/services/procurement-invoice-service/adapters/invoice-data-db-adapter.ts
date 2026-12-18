import knex from 'knex'
import config from '../../../common/config'

const db = knex({
  connection: {
    host: config.economyDatabase.host,
    user: config.economyDatabase.user,
    password: config.economyDatabase.password,
    port: config.economyDatabase.port,
    database: config.economyDatabase.database,
  },
  client: 'mssql',
})

const exportTable = 'procurement_invoice_export'

// MSSQL allows at most 2100 parameters per query
const whereInChunkSize = 1000
const insertChunkSize = 250

export type ExportedProcurementInvoice = {
  invoiceNumber: string
  voucherNo: string
  amount: number
}

export type FailedProcurementInvoice = {
  filename: string
  /** Missing when the file could not be read at all */
  invoiceNumber?: string
  reason: string
}

/** 'failed' invoices are handled manually and must not be imported later. */
export type ProcurementInvoiceStatus = 'exported' | 'failed'

export type HandledProcurementInvoice = {
  status: ProcurementInvoiceStatus
  failureReason: string | null
}

const maxFailureReasonLength = 500

export const closeDb = () => {
  db.destroy()
}

export const getCounterPartCustomers = async () => {
  const result = await db('invoice_counterpart')

  return result
}

/**
 * Returns those of the given invoices that were exported to Xledger or failed
 * in an earlier run.
 */
export const getHandledInvoices = async (
  invoiceNumbers: string[]
): Promise<Map<string, HandledProcurementInvoice>> => {
  const handled = new Map<string, HandledProcurementInvoice>()

  for (let i = 0; i < invoiceNumbers.length; i += whereInChunkSize) {
    const rows: {
      InvoiceNumber: string
      Status: ProcurementInvoiceStatus
      FailureReason: string | null
    }[] = await db(exportTable)
      .select('InvoiceNumber', 'Status', 'FailureReason')
      .whereIn('InvoiceNumber', invoiceNumbers.slice(i, i + whereInChunkSize))

    rows.forEach((row) =>
      handled.set(row.InvoiceNumber, {
        status: row.Status,
        failureReason: row.FailureReason,
      })
    )
  }

  return handled
}

/**
 * Returns the highest exported voucher number that starts with the given
 * prefix, or undefined if there is none.
 */
export const getLastVoucherNumber = async (
  voucherPrefix: string
): Promise<string | undefined> => {
  const row = await db(exportTable)
    .where('VoucherNo', 'like', `${voucherPrefix}%`)
    .max({ maxVoucherNo: 'VoucherNo' })
    .first()

  return row?.maxVoucherNo ?? undefined
}

/**
 * Records the invoices as exported and runs the upload in the same
 * transaction. If the upload fails, the records are rolled back so the
 * invoices can be exported again. The unique index on InvoiceNumber makes a
 * concurrent run that tries to export the same invoices fail before it
 * uploads anything.
 */
export const recordExportedInvoices = async (
  invoices: ExportedProcurementInvoice[],
  exportedFilename: string,
  upload: () => Promise<void>
) => {
  await db.transaction(async (trx) => {
    await db
      .batchInsert(
        exportTable,
        invoices.map((invoice) => ({
          InvoiceNumber: invoice.invoiceNumber,
          VoucherNo: invoice.voucherNo,
          Amount: invoice.amount,
          ExportedFilename: exportedFilename,
        })),
        insertChunkSize
      )
      .transacting(trx)

    await upload()
  })
}

/**
 * Records invoices that could not be imported, so that they are never imported
 * after the economy department has handled them manually. Files without an
 * invoice number cannot be recorded.
 */
export const recordFailedInvoices = async (
  failedInvoices: FailedProcurementInvoice[]
) => {
  // The same invoice can be in several files, but InvoiceNumber is unique.
  const reasons = new Map<string, string>()
  for (const { invoiceNumber, reason } of failedInvoices) {
    if (invoiceNumber) reasons.set(invoiceNumber, reason)
  }
  if (reasons.size === 0) return

  await db.batchInsert(
    exportTable,
    [...reasons].map(([invoiceNumber, reason]) => ({
      InvoiceNumber: invoiceNumber,
      Status: 'failed' satisfies ProcurementInvoiceStatus,
      FailureReason: reason.slice(0, maxFailureReasonLength),
    })),
    insertChunkSize
  )
}
