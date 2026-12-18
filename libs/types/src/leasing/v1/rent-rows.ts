import { z } from 'zod'

// Rent rows for at most one page of the rental-object search, which pages by
// at most 500 objects. Tenfast's batch-get also takes 500 codes per call.
export const RENT_ROWS_MAX_CODES = 500

export const RentRowsRequestSchema = z.object({
  rentalObjectCodes: z.array(z.string().min(1)).min(1).max(RENT_ROWS_MAX_CODES),
})

export type RentRowsRequest = z.infer<typeof RentRowsRequestSchema>

// One of a rental object's own rent rows in Tenfast, such as the base rent or
// an add-on. The row belongs to the object, not to a lease, so vacant objects
// have rows too.
export const RentRowSchema = z.object({
  // The article code, such as HYRAG or HYRAGM. Null when the row's article is
  // not in Tenfast's article catalog.
  code: z.string().nullable(),
  description: z.string().nullable(),
  // The row's amount per year, excluding VAT.
  yearlyAmount: z.number(),
  // The VAT rate as a decimal: 0.25 is 25 %. Read it here rather than from a
  // trailing M on the article code, which doesn't always mean VAT.
  vatRate: z.number(),
  // yyyy-mm-dd. fromDate null means the row has no start date. toDate null
  // means the row applies until further notice.
  fromDate: z.string().date().nullable(),
  toDate: z.string().date().nullable(),
  // False for a row that is not part of the rent total, such as an optional
  // add-on the tenant chooses when signing.
  includedInRent: z.boolean(),
})

export type RentRow = z.infer<typeof RentRowSchema>

export const RentalObjectRentRowsSchema = z.object({
  rentalObjectCode: z.string(),
  rows: z.array(RentRowSchema),
})

export type RentalObjectRentRows = z.infer<typeof RentalObjectRentRowsSchema>
