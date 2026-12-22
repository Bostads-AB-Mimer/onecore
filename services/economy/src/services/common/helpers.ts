import { RentInvoiceRow } from '@onecore/types'

export const getRentalIdFromLeaseId = (leaseId: string) => {
  return leaseId.split('/')[0]
}

// The rental object's own number, the last part of its rental id
// ("0102" in 924-002-01-0102). Xpand keeps it as the object's code.
export const getObjectCodeFromRentalId = (rentalId: string) =>
  rentalId.split('-').pop() ?? rentalId

// Matches a lease id at the start of an Xpand header row, e.g.
// "306-001-01-0101/01". A few lease numbers have a suffix ("/03T", "/04T4",
// "/141", "/02Ö"), so the id takes every letter and digit after the slash;
// in the row it is followed by a space or a comma.
export const XPAND_LEASE_ID_REGEX =
  /^[A-Z\d]{3}-[A-Z\d]{3}-[A-Z\d]{2}-[A-Z\d]{4}\/\d{2}[\p{L}\d]*/iu
// Xpand row type for a header row that starts a print group
export const XPAND_HEADER_ROW_TYPE = 3

export const extractLeaseIdsFromInvoiceRows = (rows: RentInvoiceRow[]) => {
  return rows.reduce<string[]>((leaseIds, row) => {
    if (row.rowType === XPAND_HEADER_ROW_TYPE) {
      const match = row.text.match(XPAND_LEASE_ID_REGEX)

      if (match) {
        leaseIds.push(match[0])
      }
    }

    return leaseIds
  }, [])
}
