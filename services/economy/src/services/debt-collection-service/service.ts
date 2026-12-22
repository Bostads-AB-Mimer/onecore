import { roundCurrency } from '@src/utils/roundCurrency'
import { runWithConcurrency } from '@onecore/utilities'
import {
  getCustomers as getXledgerCustomers,
  XledgerCustomer,
} from '../common/adapters/xledger-adapter'
import {
  getContacts as getXpandContacts,
  getInvoices as getXpandInvoices,
  getInvoiceRows as getXpandInvoiceRows,
  getRentalProperties as getXpandRentalProperties,
  getRentalPropertyTypes as getXpandRentalPropertyTypes,
  XpandRentalPropertyType,
} from '../common/adapters/xpand-db-adapter'
import { CsvError } from './csv-error'
import generateBalanceCorrectionFile from './converters/generateBalanceCorrectionFile'
import generateInkassoSergelFile from './converters/generateInkassoSergelFile'
import {
  getDateString,
  joinStrings,
  rightPad,
  toLeaseReferenceField,
} from './converters/utils'
import {
  DebtCollectionInvoice,
  EnrichedXledgerRentCase,
  OtherInvoice,
  XledgerBalanceCorrection,
  XledgerBalanceCorrectionColumnIndexes,
  XledgerRentCase,
  XledgerRentCaseColumnIndexes,
  RentInvoice,
  EnrichedXledgerBalanceCorrection,
} from '../common/types'
import {
  AdapterResult,
  InvoiceDeliveryMethod,
  XpandContact,
} from '@src/common/types'
import {
  Contact,
  Invoice,
  InvoiceRow,
  Lease,
  LeaseType,
  RentalProperty,
  RentInvoiceRow,
} from '@onecore/types'
import {
  extractLeaseIdsFromInvoiceRows,
  getObjectCodeFromRentalId,
  getRentalIdFromLeaseId,
  XPAND_HEADER_ROW_TYPE,
  XPAND_LEASE_ID_REGEX,
} from '../common/helpers'
import {
  getContactByContactCode,
  getInvoiceByOcr,
  getLease,
  getRentalProperty,
} from '@src/common/adapters/tenfast/tenfast-adapter'

export { CsvError }

const OCR_COLUMN_HEADER = 'OCR'
// Sergel's OCR field in post 130 is 25 characters. An OCR is digits only.
const OCR_REGEX = /^\d{1,25}$/
const INVOICE_CSV_COLUMN_COUNT = Object.keys(
  XledgerRentCaseColumnIndexes
).length

/**
 * Reads the rent and ströfaktura files from Xledger.
 *
 * Xledger adds an OCR column after Fakturanr to the ströfaktura file
 * (EKO-105). The column is found by its header, so a file is read the same
 * way with and without it. With `readOcr`, every row must have a valid OCR.
 * Without it (rent invoices, whose invoice number is the OCR), the column is
 * dropped if it is there.
 *
 * Errors name the line number, not the row, so that no customer data ends
 * up in the run mail.
 */
export const importInvoicesFromCsv = (
  csv: string,
  separator = ',',
  { readOcr = false }: { readOcr?: boolean } = {}
): XledgerRentCase[] => {
  // Xledger may send CRLF. A CR left in the comment would end up inside
  // post 130 when the comment is padded before the OCR.
  const lines = csv.trim().split(/\r?\n/)
  const headerColumns = lines[0].split(separator)
  const numColumns = headerColumns.length
  const ocrIndex = headerColumns.findIndex(
    (column) => column.trim() === OCR_COLUMN_HEADER
  )

  // Only for the ströfaktura file: without this check, an OCR header spelled
  // differently would shift the columns read by index without any error.
  // The rent file is not checked, since we haven't seen a real one yet.
  if (readOcr) {
    const dataColumnCount = numColumns - (ocrIndex === -1 ? 0 : 1)
    if (dataColumnCount !== INVOICE_CSV_COLUMN_COUNT) {
      throw new CsvError(
        `Expected ${INVOICE_CSV_COLUMN_COUNT} columns${
          ocrIndex === -1 ? '' : ' besides OCR'
        }, found ${dataColumnCount} in the header`
      )
    }
  }

  return lines.slice(1).map((row, index) => {
    // The header is line 1
    const lineNumber = index + 2
    const allColumns = row.split(separator)
    if (allColumns.length !== numColumns) {
      throw new CsvError(`Invalid number of columns on line ${lineNumber}`)
    }

    let ocr: string | undefined
    let columns = allColumns
    if (ocrIndex !== -1) {
      columns = allColumns.filter((_, i) => i !== ocrIndex)
      if (readOcr) {
        ocr = allColumns[ocrIndex].trim()
        // Every ströfaktura has an OCR that payers use, so a missing one is
        // an error in the file, not a missing value.
        if (!ocr) {
          throw new CsvError(`Missing OCR on line ${lineNumber}`)
        }
        if (!OCR_REGEX.test(ocr)) {
          throw new CsvError(
            `Invalid OCR on line ${lineNumber}: must be 1-25 digits`
          )
        }
      }
    }

    return {
      ...(ocr !== undefined && { ocr }),
      contactCode: columns[XledgerRentCaseColumnIndexes.contactCode],
      invoiceNumber: columns[XledgerRentCaseColumnIndexes.invoiceNumber],
      invoiceDate: new Date(columns[XledgerRentCaseColumnIndexes.invoiceDate]),
      expiryDate: new Date(columns[XledgerRentCaseColumnIndexes.expiryDate]),
      totalAmount: parseFloat(
        columns[XledgerRentCaseColumnIndexes.totalAmount]
      ),
      remainingAmount: parseFloat(
        columns[XledgerRentCaseColumnIndexes.remainingAmount]
      ),
      comment: columns[XledgerRentCaseColumnIndexes.comment] || undefined,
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

const transformXledgerCustomerToXpandContact = (
  xledgerCustomer: XledgerCustomer
): XpandContact => {
  return {
    contactCode: xledgerCustomer.contactCode,
    address: {
      street: xledgerCustomer.address.street,
      city: xledgerCustomer.address.city,
      postalCode: xledgerCustomer.address.postalCode,
      number: '',
    },
    fullName: xledgerCustomer.fullName,
    nationalRegistrationNumber: xledgerCustomer.nationalRegistrationNumber,
    phoneNumbers: [
      {
        phoneNumber: xledgerCustomer.phoneNumber ?? '',
        type: '',
        isMainNumber: true,
      },
    ],
    // TODO These properties are only here to satisfy the Contact type, should refactor to use some other type
    contactKey: '',
    birthDate: new Date(),
    firstName: '',
    lastName: '',
    isTenant: false,
    autogiro: false,
    invoiceDeliveryMethod: InvoiceDeliveryMethod.Other,
    protectedIdentity: false,
    deceased: false,
    emigrated: false,
    noAdvertising: false,
  }
}

export type EnrichResponse =
  | {
      ok: true
      file: string
    }
  | { ok: false; error: Error }

const TENFAST_CONCURRENCY = 10

/**
 * Looks up each id in Tenfast. Ids Tenfast doesn't know (null) are returned in
 * missingIds so the caller can look for them in Xpand. A failed lookup throws:
 * an unknown result must not be treated as "not in Tenfast".
 */
const getFromTenfast = async <T>(
  ids: string[],
  fetch: (id: string) => Promise<AdapterResult<T | null, string>>
): Promise<{ found: T[]; missingIds: string[] }> => {
  const uniqueIds = [...new Set(ids)]
  const results = await runWithConcurrency(
    uniqueIds,
    async (id) => ({ id, result: await fetch(id) }),
    TENFAST_CONCURRENCY
  )

  const found: T[] = []
  const missingIds: string[] = []
  for (const { id, result } of results) {
    if (!result.ok) {
      throw new Error(result.err)
    }
    if (result.data === null) {
      missingIds.push(id)
    } else {
      found.push(result.data)
    }
  }

  return { found, missingIds }
}

/** Contacts from Tenfast, falling back to Xpand for codes Tenfast lacks. */
const getContactsFromTenfastAndXpand = async (
  contactCodes: string[]
): Promise<Contact[]> => {
  const tenfast = await getFromTenfast(contactCodes, getContactByContactCode)
  const xpandContacts = await getXpandContacts(tenfast.missingIds)

  return [...tenfast.found, ...xpandContacts]
}

/**
 * Rental properties from Tenfast, falling back to Xpand for ids Tenfast
 * lacks.
 */
const getRentalPropertiesFromTenfastAndXpand = async (
  rentalPropertyIds: string[]
): Promise<RentalProperty[]> => {
  const tenfast = await getFromTenfast(rentalPropertyIds, getRentalProperty)
  const xpandRentalProperties = await getXpandRentalProperties(
    tenfast.missingIds
  )

  return [...tenfast.found, ...xpandRentalProperties]
}

// Xpand ids are space-padded and compared ignoring case in SQL
const normaliseRentalId = (rentalId: string) => rentalId.trim().toUpperCase()

/**
 * Sets each rental property's type to its Xpand type caption (e.g. "3 rum
 * och kök"), which Sergel shows as the object description in post 130. The
 * caption is only kept in Xpand; Tenfast's type is just "bostad",
 * "parkering" etc. A property without a caption stops the file, as the
 * object description would otherwise be wrong or missing.
 */
const withXpandTypes = async (
  rentalProperties: RentalProperty[]
): Promise<RentalProperty[]> => {
  const types = await getXpandRentalPropertyTypes([
    ...new Set(rentalProperties.map((r) => r.rentalPropertyId)),
  ])

  return rentalProperties.map((rentalProperty) => ({
    ...rentalProperty,
    type: getTypeCaption(
      rentalProperty.rentalPropertyId,
      types.filter(
        (t) =>
          normaliseRentalId(t.rentalId) ===
          normaliseRentalId(rentalProperty.rentalPropertyId)
      )
    ),
  }))
}

/**
 * Rows that are not delete-marked win over delete-marked ones. If they
 * still disagree on the caption, the file is stopped rather than guessing.
 */
const getTypeCaption = (
  rentalPropertyId: string,
  rows: XpandRentalPropertyType[]
): string => {
  const currentRows = rows.filter((row) => !row.isDeleted)
  const candidates = currentRows.length > 0 ? currentRows : rows
  const captions = [
    ...new Set(
      candidates.flatMap((row) => (row.typeCaption ? [row.typeCaption] : []))
    ),
  ]

  if (rows.length === 0) {
    throw new Error(
      `Rental property ${rentalPropertyId} not found in Xpand company 001`
    )
  }
  if (captions.length === 0) {
    throw new Error(
      `No object type in Xpand for rental property ${rentalPropertyId}`
    )
  }
  if (captions.length > 1) {
    throw new Error(
      `More than one object type in Xpand for rental property ${rentalPropertyId}`
    )
  }

  return captions[0]
}

type RentInvoiceLookup = {
  tenfastInvoices: Invoice[]
  xpandInvoices: RentInvoice[]
  xpandInvoiceRows: RentInvoiceRow[]
  leases: Lease[]
  rentalProperties: RentalProperty[]
}

/**
 * Finds each invoice in Tenfast, falling back to Xpand. Then fetches the
 * leases and rental properties those invoices refer to. Leases only come from
 * Tenfast (Xpand invoices carry their lease ids in their rows); rental
 * properties fall back to Xpand.
 */
const getRentInvoicesFromTenfastAndXpand = async (
  invoiceNumbers: string[]
): Promise<RentInvoiceLookup> => {
  const tenfast = await getFromTenfast(invoiceNumbers, async (ocr) => {
    const result = await getInvoiceByOcr(ocr)
    return result.ok
      ? { ok: true, data: result.data?.invoice ?? null }
      : { ok: false, err: result.err }
  })

  const [xpandInvoices, xpandInvoiceRows, tenfastLeases] = await Promise.all([
    getXpandInvoices(tenfast.missingIds),
    getXpandInvoiceRows(tenfast.missingIds),
    getFromTenfast(
      tenfast.found.flatMap((i) => i.leaseIds),
      getLease
    ),
  ])

  const rentalPropertyIds = [
    ...tenfast.found.flatMap((invoice) =>
      getRentalPropertyIdsForTenfastInvoice(invoice, tenfastLeases.found)
    ),
    ...extractLeaseIdsFromInvoiceRows(xpandInvoiceRows).map(
      getRentalIdFromLeaseId
    ),
  ]
  const rentalProperties =
    await getRentalPropertiesFromTenfastAndXpand(rentalPropertyIds)

  return {
    tenfastInvoices: tenfast.found,
    xpandInvoices,
    xpandInvoiceRows,
    leases: tenfastLeases.found,
    rentalProperties,
  }
}

/**
 * The rental property of each of the invoice's leases. A lease missing from
 * Tenfast falls back to the rental id in its lease id.
 */
const getRentalPropertyIdsForTenfastInvoice = (
  invoice: Invoice,
  leases: Lease[]
): string[] =>
  invoice.leaseIds.map(
    (leaseId) =>
      leases.find((l) => l.leaseId === leaseId)?.rentalPropertyId ??
      getRentalIdFromLeaseId(leaseId)
  )

/** Last debit date of the invoice's main lease, if any lease is in Tenfast. */
const getLastDebitDateForTenfastInvoice = (
  invoice: Invoice,
  leases: Lease[]
): Date | undefined => {
  const leasesForInvoice = leases.filter((l) =>
    invoice.leaseIds.includes(l.leaseId)
  )

  return leasesForInvoice.length > 0
    ? getMainLease(leasesForInvoice).lastDebitDate
    : undefined
}

/** The Xpand invoice's rows, lease ids, rental properties and reference. */
const getXpandInvoiceDetails = (
  invoice: RentInvoice,
  lookup: RentInvoiceLookup
) => {
  const invoiceRows = lookup.xpandInvoiceRows.filter(
    (ir) => ir.invoiceNumber === invoice.invoiceNumber
  )
  const leaseIds = extractLeaseIdsFromInvoiceRows(invoiceRows)
  const rentalIds = leaseIds.map(getRentalIdFromLeaseId)
  const rentalProperties = lookup.rentalProperties.filter((r) =>
    rentalIds.includes(r.rentalPropertyId)
  )

  if (rentalProperties.length === 0) {
    throw new Error(
      `Rental properties not found for invoice ${invoice.invoiceNumber}`
    )
  }

  return {
    invoiceRows,
    rentalProperties,
    reference: getReferenceForInvoice(leaseIds, rentalProperties),
  }
}

export const enrichRentInvoices = async (
  csv: string
): Promise<EnrichResponse> => {
  try {
    const rows = importInvoicesFromCsv(csv, ';')

    const [contacts, invoiceLookup] = await Promise.all([
      getContactsFromTenfastAndXpand(rows.map((row) => row.contactCode)),
      getRentInvoicesFromTenfastAndXpand(rows.map((row) => row.invoiceNumber)),
    ])
    // Only the rent file shows the object description, so balance
    // corrections don't need (or fail on) the Xpand type caption
    const lookup: RentInvoiceLookup = {
      ...invoiceLookup,
      rentalProperties: await withXpandTypes(invoiceLookup.rentalProperties),
    }

    const enrichedInvoices = rows.map((row): EnrichedXledgerRentCase => {
      const contact = contacts.find((c) => c.contactCode === row.contactCode)
      if (!contact) {
        // TODO how to handle this?
        throw new Error(
          `Contact not found for contact code '${row.contactCode}'`
        )
      }
      const amountPaid = row.totalAmount - row.remainingAmount

      const xpandInvoice = lookup.xpandInvoices.find(
        (i) => i.invoiceNumber === row.invoiceNumber
      )
      if (xpandInvoice) {
        const { invoiceRows, rentalProperties, reference } =
          getXpandInvoiceDetails(xpandInvoice, lookup)

        return {
          ...row,
          contact,
          invoice: createInvoiceFromRentInvoiceWithRentalProperties(
            { ...xpandInvoice, reference },
            rentalProperties,
            addRoundoffToRentRow(
              aggregateXpandRows(invoiceRows).map(toInvoiceRow),
              xpandInvoice.roundoff ?? 0
            ),
            amountPaid
          ),
        }
      }

      const invoice = lookup.tenfastInvoices.find(
        (i) => i.invoiceId === row.invoiceNumber
      )
      if (!invoice) {
        // TODO how to handle this?
        throw new Error(
          `Invoice not found for invoice number '${row.invoiceNumber}'`
        )
      }
      if (!invoice.expirationDate) {
        throw new Error(
          `Invoice ${invoice.invoiceId} does not have an expiration date`
        )
      }

      const rentalPropertyIds = getRentalPropertyIdsForTenfastInvoice(
        invoice,
        lookup.leases
      )
      const rentalPropertiesForInvoice = lookup.rentalProperties.filter((r) =>
        rentalPropertyIds.includes(r.rentalPropertyId)
      )
      if (rentalPropertiesForInvoice.length === 0) {
        throw new Error(
          `Rental properties not found for invoice ${invoice.invoiceId}`
        )
      }

      return {
        ...row,
        contact,
        invoice: createInvoiceFromRentInvoiceWithRentalProperties(
          {
            invoiceNumber: invoice.invoiceId,
            // The lease id (e.g. 123-456-78-9012/01), as for Xpand invoices
            // and balance corrections. The Tenfast invoice's own reference
            // is its OCR number, which is shorter and would shift the rest
            // of posts 130 and 140.
            reference: getReferenceForInvoice(
              invoice.leaseIds,
              rentalPropertiesForInvoice
            ),
            fromDate: new Date(invoice.fromDate),
            toDate: new Date(invoice.toDate),
            invoiceDate: new Date(invoice.invoiceDate),
            expiryDate: invoice.expirationDate,
            lastDebitDate: getLastDebitDateForTenfastInvoice(
              invoice,
              lookup.leases
            ),
            careOf: contact.careOf ?? undefined,
          },
          rentalPropertiesForInvoice,
          addTenfastRoundoff(
            aggregateRows(invoice.invoiceRows),
            invoice.amount
          ),
          amountPaid
        ),
      }
    })

    // TODO which date?
    const file = generateInkassoSergelFile(enrichedInvoices, new Date())

    return { ok: true, file }
  } catch (err: unknown) {
    return { ok: false, error: err as Error }
  }
}

export const enrichOtherInvoices = async (
  csv: string
): Promise<EnrichResponse> => {
  try {
    const rows = importInvoicesFromCsv(csv, ';', { readOcr: true })
    const contactCodes = rows.map((row) => row.contactCode)

    const [contacts, xledgerCustomers] = await Promise.all([
      getContactsFromTenfastAndXpand(contactCodes),
      getXledgerCustomers(contactCodes),
    ])
    const allContacts = contacts.concat(
      xledgerCustomers.map(transformXledgerCustomerToXpandContact)
    )

    const enrichedInvoices = rows.map((row): EnrichedXledgerRentCase => {
      const contact = allContacts.find((c) => c.contactCode === row.contactCode)
      if (!contact) {
        // TODO how to handle this?
        throw new Error(
          `Contact not found for contact code '${row.contactCode}'`
        )
      }
      const invoice: OtherInvoice = {
        invoiceNumber: row.invoiceNumber,
        invoiceDate: row.invoiceDate,
        expiryDate: row.expiryDate,
        totalAmount: row.totalAmount,
        remainingAmount: row.remainingAmount,
        careOf: contact.careOf,
        comment: row.comment,
        ocr: row.ocr,
      }

      return {
        ...row,
        contact,
        invoice: createInvoiceFromOtherInvoice(invoice),
      }
    })

    // TODO which date?
    const file = generateInkassoSergelFile(enrichedInvoices, new Date())

    return { ok: true, file }
  } catch (err: unknown) {
    return { ok: false, error: err as Error }
  }
}

export const enrichBalanceCorrections = async (
  csv: string
): Promise<EnrichResponse> => {
  try {
    const rows = importBalanceCorrectionsFromCsv(csv, ';')

    const lookup = await getRentInvoicesFromTenfastAndXpand(
      rows.map((row) => row.invoiceNumber)
    )

    const enrichedBalanceCorrections = rows.map(
      (row): EnrichedXledgerBalanceCorrection => {
        const xpandInvoice = lookup.xpandInvoices.find(
          (i) => i.invoiceNumber === row.invoiceNumber
        )
        if (xpandInvoice) {
          const { rentalProperties, reference } = getXpandInvoiceDetails(
            xpandInvoice,
            lookup
          )

          return {
            ...row,
            hasInvoice: true,
            reference,
            lastDebitDate: xpandInvoice.lastDebitDate,
            rentalProperty: getMainRentalProperty(rentalProperties),
          }
        }

        const invoice = lookup.tenfastInvoices.find(
          (i) => i.invoiceId === row.invoiceNumber
        )

        if (invoice) {
          const rentalPropertiesForInvoice = lookup.rentalProperties.filter(
            (rentalProperty) =>
              invoice.leaseIds
                .map(getRentalIdFromLeaseId)
                .includes(rentalProperty.rentalPropertyId)
          )

          if (rentalPropertiesForInvoice.length === 0) {
            throw new Error(
              `Rental properties not found for invoice ${invoice.invoiceId}`
            )
          }

          const reference = getReferenceForInvoice(
            invoice.leaseIds,
            rentalPropertiesForInvoice
          )

          return {
            ...row,
            hasInvoice: true,
            reference: reference,
            lastDebitDate: getLastDebitDateForTenfastInvoice(
              invoice,
              lookup.leases
            ),
            rentalProperty: getMainRentalProperty(rentalPropertiesForInvoice),
          }
        }

        return {
          ...row,
          hasInvoice: false,
        }
      }
    )

    // TODO which date?
    const file = generateBalanceCorrectionFile(
      enrichedBalanceCorrections,
      new Date()
    )

    return { ok: true, file }
  } catch (err: unknown) {
    return { ok: false, error: err as Error }
  }
}

export const aggregateRows = (rows: InvoiceRow[]): InvoiceRow[] => {
  const groups: InvoiceRow[][] = []

  rows.forEach((row) => {
    if (!row.printGroup) {
      groups.push([row])
      return
    }

    const existingGroup = groups.find((g) => g[0].printGroup === row.printGroup)

    if (existingGroup) {
      existingGroup.push(row)
    } else {
      groups.push([row])
    }
  })

  const getMainRow = (groupRows: InvoiceRow[]) => {
    return (
      groupRows.find((row) => isRentRowText(row.invoiceRowText)) ?? groupRows[0]
    )
  }

  return groups.reduce((acc, group) => {
    acc.push({
      ...getMainRow(group),
      amount: group.reduce(
        (sum, row) => sum + (row.amount + row.deduction) * (1 + row.vat),
        0
      ),
    })

    return acc
  }, [])
}

/**
 * Aggregates Xpand invoice rows. A header row (rowType 3, text starts with a
 * lease id) is followed by the rows of its print group; each group becomes one
 * row. Other rows stay as they are. Amounts include reduction and VAT, which
 * Xpand stores as amounts.
 */
export const aggregateXpandRows = (
  rows: RentInvoiceRow[]
): RentInvoiceRow[] => {
  const groups: RentInvoiceRow[][] = []

  let i = 0
  while (i < rows.length) {
    const row = rows[i]

    if (row.rowType !== XPAND_HEADER_ROW_TYPE) {
      groups.push([row])
      i++
      continue
    }

    if (!XPAND_LEASE_ID_REGEX.test(row.text)) {
      throw new Error(
        `${row.text} does not match regular expression for lease ids`
      )
    }

    // Skip the header and group the following rows that share its first
    // row's print group
    i++
    if (i >= rows.length) {
      break
    }
    const currentGroup: RentInvoiceRow[] = [rows[i]]
    const printGroup = rows[i].printGroup
    i++

    while (
      i < rows.length &&
      rows[i].rowType !== XPAND_HEADER_ROW_TYPE &&
      rows[i].printGroup === printGroup
    ) {
      currentGroup.push(rows[i])
      i++
    }

    groups.push(currentGroup)
  }

  return groups.map((group) => ({
    ...(group.find((row) => isRentRowText(row.text)) ?? group[0]),
    amount: group.reduce(
      (sum, row) => sum + row.amount + row.reduction + row.vat,
      0
    ),
  }))
}

/** The rent row of a residence or parking space, the main row of an invoice. */
const isRentRowText = (text: string | null | undefined) =>
  text === 'Hyra bostad' || text === 'Hyra p-plats'

/**
 * Puts the invoice's roundoff on its rent row, or on the first row if it has
 * none, so the other rows (e.g. home insurance) keep their own amounts.
 */
export const addRoundoffToRentRow = (
  rows: InvoiceRow[],
  roundoff: number
): InvoiceRow[] => {
  if (rows.length === 0) {
    return rows
  }

  const rentRowIndex = rows.findIndex((row) =>
    isRentRowText(row.invoiceRowText)
  )
  const index = rentRowIndex === -1 ? 0 : rentRowIndex

  return rows.map((row, i) =>
    i === index ? { ...row, amount: row.amount + roundoff } : row
  )
}

/**
 * Tenfast's invoice rows keep their öre while the invoice amount is rounded to
 * whole kronor, and the rows carry no roundoff. Puts the difference on the
 * rent row, as Xpand's roundoff is, so the rows add up to the invoice amount.
 * A difference of a krona or more is not rounding and is left alone.
 */
export const addTenfastRoundoff = (
  rows: InvoiceRow[],
  invoiceAmount: number
): InvoiceRow[] => {
  // Rows with VAT can have fractions of an öre. Round each row first, as the
  // file prints it, so the rows and the invoice total agree to the öre.
  const roundedRows = rows.map((row) => ({
    ...row,
    amount: roundCurrency(row.amount),
  }))
  const rowsTotal = roundedRows.reduce((sum, row) => sum + row.amount, 0)
  const roundoff = roundCurrency(invoiceAmount - rowsTotal)

  return Math.abs(roundoff) < 1
    ? addRoundoffToRentRow(roundedRows, roundoff)
    : roundedRows
}

/**
 * Maps an aggregated Xpand row to the Tenfast row shape the converters use.
 * Its amount already includes reduction and VAT, so those are zero.
 */
export const toInvoiceRow = (row: RentInvoiceRow): InvoiceRow => ({
  amount: row.amount,
  deduction: 0,
  vat: 0,
  roundoff: 0,
  totalAmount: row.amount,
  fromDate: row.fromDate.toISOString(),
  toDate: row.toDate.toISOString(),
  // Not used by the debt collection files
  invoiceDate: '',
  invoiceDueDate: '',
  invoiceNumber: row.invoiceNumber,
  invoiceRowText: row.text,
  printGroup: row.printGroup,
  rentArticle: row.code,
  rowType: row.rowType,
})

const getMainLease = (leases: Lease[]) => {
  if (leases.length === 0) {
    throw new Error('getMainLease requires at least one lease')
  }

  return leases.find((l) => l.type === LeaseType.HousingContract) ?? leases[0]
}

const getMainRentalProperty = (rentalProperties: RentalProperty[]) => {
  return (
    rentalProperties.find(
      (property) => property.rentalPropertyType === 'bostad'
    ) ?? rentalProperties[0]
  )
}

/**
 * The lease id of the invoice's main rental property. Throws when none of the
 * invoice's lease ids is for it: without a lease id the invoice would go to
 * Sergel as F with an empty lease id in posts 129, 130 and 140. Only a
 * Tenfast invoice can get there, since its rental properties come from the
 * leases' rental objects rather than from the lease ids (in Tenfast test the
 * two always agree).
 */
const getReferenceForInvoice = (
  leaseIds: string[],
  rentalProperties: RentalProperty[]
) => {
  const mainRentalProperty = getMainRentalProperty(rentalProperties)
  const reference = leaseIds.find(
    (leaseId) =>
      getRentalIdFromLeaseId(leaseId) === mainRentalProperty.rentalPropertyId
  )

  if (!reference) {
    throw new Error(
      `No lease id for rental property ${mainRentalProperty.rentalPropertyId}`
    )
  }

  return reference
}

const createInvoiceFromOtherInvoice = (
  invoice: OtherInvoice
): DebtCollectionInvoice => {
  return {
    invoiceNumber: invoice.invoiceNumber,
    invoiceDate: invoice.invoiceDate,
    expiryDate: invoice.expiryDate,
    amount: invoice.remainingAmount,
    comment: invoice.comment ? `       -        Avser: ${invoice.comment}` : '',
    careOf: invoice.careOf,
    ocr: invoice.ocr,
    rows: [],
    rentalProperties: [],
  }
}

const createInvoiceFromRentInvoiceWithRentalProperties = (
  invoice: RentInvoice,
  rentalProperties: RentalProperty[],
  rows: InvoiceRow[],
  amountPaid: number
): DebtCollectionInvoice => {
  /*
    If the invoice is partially paid, we need to subtract the paid amount from the invoice row amounts.
    If an invoice row is fully paid this way, it is removed.
    Invoice rows for "Hyra bostad" (residence) should be paid first, and rows for "Mimers hemförsäkring" (home insurance) last.
    Other invoice rows can be in any order.
  */
  const removePaidAmountFromInvoiceRows = (
    rows: InvoiceRow[],
    paid: number
  ): InvoiceRow[] => {
    if (paid === 0 || rows.length === 0) {
      return rows
    }

    /*
      Put "Hyra bostad"-rows first and "Mimers hemförsäkring"-rows last.
    */
    const sorted = rows.sort((a, b) => {
      const aInvoiceRowLowerCase = a.invoiceRowText?.toLowerCase()
      const bInvoiceRowLowerCase = b.invoiceRowText?.toLowerCase()

      if (aInvoiceRowLowerCase === 'mimers hemförsäkring') {
        return 1
      }

      if (bInvoiceRowLowerCase === 'mimers hemförsäkring') {
        return -1
      }

      if (aInvoiceRowLowerCase === 'hyra bostad') {
        return -1
      }

      if (bInvoiceRowLowerCase === 'hyra bostad') {
        return 1
      }

      return 0
    })

    const remainingRows: InvoiceRow[] = []

    let i = 0
    while (i < sorted.length) {
      const invoiceRow = sorted[i]

      if (paid === 0) {
        remainingRows.push(invoiceRow)
      } else if (invoiceRow.amount <= paid) {
        paid -= invoiceRow.amount
      } else if (invoiceRow.amount > paid) {
        remainingRows.push({
          ...invoiceRow,
          amount: invoiceRow.amount - paid,
        })

        paid = 0
      }

      i++
    }

    return remainingRows
  }

  const unpaidRows = removePaidAmountFromInvoiceRows(rows, amountPaid)

  return {
    invoiceNumber: invoice.invoiceNumber,
    reference: invoice.reference,
    amount: unpaidRows.reduce((sum, row) => sum + row.amount, 0),
    rentalProperties: rentalProperties,
    fromDate: invoice.fromDate,
    toDate: invoice.toDate,
    invoiceDate: invoice.invoiceDate,
    expiryDate: invoice.expiryDate,
    comment: createRentInvoiceComment(
      invoice,
      getMainRentalProperty(rentalProperties)
    ),
    careOf: invoice.careOf,
    lastDebitDate: invoice.lastDebitDate,
    rows: unpaidRows,
  }
}

const createRentInvoiceComment = (
  invoice: RentInvoice,
  rentalProperty: RentalProperty
) => {
  return joinStrings([
    toLeaseReferenceField(invoice.reference),
    ' ',
    `${getDateString(invoice.fromDate)}-${getDateString(invoice.toDate)}`,
    ' Enhet:',
    rightPad(
      rentalProperty.address?.postalCode?.replaceAll(' ', '') ?? '',
      6,
      ' '
    ),
    ' ',
    // The object's 4-digit number, as in Xpand's own file. The whole rental
    // id cut to 4 gave its first part (e.g. "924-") instead.
    rightPad(
      getObjectCodeFromRentalId(rentalProperty.rentalPropertyId),
      4,
      ' '
    ),
    ' ',
    rightPad(rentalProperty.address?.street ?? '', 32, ' '),
    rightPad(rentalProperty.type, 30, ' '),
    rightPad(
      `Area: ${rentalProperty.size?.toFixed(1).replace('.', ',') ?? '0,0'}`,
      20,
      ' '
    ),
    rentalProperty.rentalPropertyType === 'bostad'
      ? 'Vid ev avhysning, måste förråd tömmas!'
      : '',
  ])
}
