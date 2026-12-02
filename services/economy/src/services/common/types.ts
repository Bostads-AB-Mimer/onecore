import { Contact, InvoiceRow, RentalProperty } from '@onecore/types'

export type XledgerRentCase = {
  contactCode: string
  invoiceNumber: string
  invoiceDate: Date
  expiryDate: Date
  totalAmount: number
  remainingAmount: number
  comment?: string
  ocrNumber?: string
}

export type XledgerBalanceCorrection = {
  contactCode: string
  type: string
  invoiceNumber: string
  date: Date
  paidAmount: number
  remainingAmount: number
}

export type EnrichedXledgerBalanceCorrection = XledgerBalanceCorrection &
  (
    | {
        hasInvoice: true
        reference: string
        rentalProperty: RentalProperty
        lastDebitDate?: Date
      }
    | {
        hasInvoice: false
      }
  )

export type RentInvoice = {
  invoiceNumber: string
  reference: string
  roundoff?: number
  fromDate: Date
  toDate: Date
  invoiceDate: Date
  expiryDate: Date
  lastDebitDate?: Date
  careOf?: string
}

export type OtherInvoice = {
  invoiceNumber: string
  ocrNumber: string
  totalAmount: number
  remainingAmount: number
  invoiceDate: Date
  expiryDate: Date
  careOf?: string
  comment?: string
}

export type DebtCollectionInvoice = {
  invoiceNumber: string
  ocrNumber?: string
  invoiceDate: Date
  expiryDate: Date
  amount: number
  rows: InvoiceRow[]
  comment: string
  reference?: string
  fromDate?: Date
  toDate?: Date
  rentalProperties: RentalProperty[]
  lastDebitDate?: Date
  careOf?: string
}

export type EnrichedXledgerRentCase = XledgerRentCase & {
  contact: Contact
  invoice: DebtCollectionInvoice
}
