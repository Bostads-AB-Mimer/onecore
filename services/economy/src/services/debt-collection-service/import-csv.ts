import { XledgerBalanceCorrection, XledgerRentCase } from '../common/types'

const XledgerRentInvoicesColumnIndexes = {
  contactCode: 0,
  invoiceNumber: 1,
  invoiceDate: 2,
  expiryDate: 3,
  totalAmount: 4,
  remainingAmount: 5,
  comment: 6,
}

const XledgerOtherInvoicesCaseColumnIndexes = {
  contactCode: 0,
  invoiceNumber: 1,
  ocrNumber: 2,
  invoiceDate: 3,
  expiryDate: 4,
  totalAmount: 5,
  remainingAmount: 6,
  comment: 7,
}

const XledgerBalanceCorrectionColumnIndexes = {
  contactCode: 0,
  type: 1,
  invoiceNumber: 2,
  date: 3,
  paidAmount: 4,
  remainingAmount: 5,
}

export const importRentInvoicesFromCsv = (
  csv: string,
  separator = ','
): XledgerRentCase[] => {
  const lines = csv.trim().split('\n')
  const header = lines[0]
  const numColumns = header.split(separator).length

  return lines.slice(1).map((row) => {
    const columns = row.split(separator)
    if (columns.length !== numColumns) {
      throw new CsvError(`Invalid number of columns in row: ${row}`)
    }

    return {
      contactCode: columns[XledgerRentInvoicesColumnIndexes.contactCode],
      invoiceNumber: columns[XledgerRentInvoicesColumnIndexes.invoiceNumber],
      invoiceDate: new Date(
        columns[XledgerRentInvoicesColumnIndexes.invoiceDate]
      ),
      expiryDate: new Date(
        columns[XledgerRentInvoicesColumnIndexes.expiryDate]
      ),
      totalAmount: parseFloat(
        columns[XledgerRentInvoicesColumnIndexes.totalAmount]
      ),
      remainingAmount: parseFloat(
        columns[XledgerRentInvoicesColumnIndexes.remainingAmount]
      ),
      comment: columns[XledgerRentInvoicesColumnIndexes.comment] || undefined,
    }
  })
}

export const importOtherInvoicesFromCsv = (
  csv: string,
  separator = ','
): XledgerRentCase[] => {
  const lines = csv.trim().split('\n')
  const header = lines[0]
  const numColumns = header.split(separator).length

  return lines.slice(1).map((row) => {
    const columns = row.split(separator)
    if (columns.length !== numColumns) {
      throw new CsvError(`Invalid number of columns in row: ${row}`)
    }

    return {
      contactCode: columns[XledgerOtherInvoicesCaseColumnIndexes.contactCode],
      invoiceNumber:
        columns[XledgerOtherInvoicesCaseColumnIndexes.invoiceNumber],
      ocrNumber: columns[XledgerOtherInvoicesCaseColumnIndexes.ocrNumber],
      invoiceDate: new Date(
        columns[XledgerOtherInvoicesCaseColumnIndexes.invoiceDate]
      ),
      expiryDate: new Date(
        columns[XledgerOtherInvoicesCaseColumnIndexes.expiryDate]
      ),
      totalAmount: parseFloat(
        columns[XledgerOtherInvoicesCaseColumnIndexes.totalAmount]
      ),
      remainingAmount: parseFloat(
        columns[XledgerOtherInvoicesCaseColumnIndexes.remainingAmount]
      ),
      comment:
        columns[XledgerOtherInvoicesCaseColumnIndexes.comment] || undefined,
    }
  })
}

export const importBalanceCorrectionsFromCsv = (
  csv: string,
  separator = ','
): XledgerBalanceCorrection[] => {
  const lines = csv.trim().split('\n')
  const header = lines[0]
  const numColumns = header.split(separator).length

  return lines.slice(1).map((row) => {
    const columns = row.split(separator)
    if (columns.length !== numColumns) {
      throw new CsvError(`Invalid number of columns in row: ${row}`)
    }

    return {
      contactCode: columns[XledgerBalanceCorrectionColumnIndexes.contactCode],
      type: columns[XledgerBalanceCorrectionColumnIndexes.type],
      invoiceNumber:
        columns[XledgerBalanceCorrectionColumnIndexes.invoiceNumber],
      date: new Date(columns[XledgerBalanceCorrectionColumnIndexes.date]),
      paidAmount: parseFloat(
        columns[XledgerBalanceCorrectionColumnIndexes.paidAmount]
      ),
      remainingAmount: parseFloat(
        columns[XledgerBalanceCorrectionColumnIndexes.remainingAmount]
      ),
    }
  })
}

export class CsvError extends Error {
  constructor(message: string) {
    super(message)
  }
}
