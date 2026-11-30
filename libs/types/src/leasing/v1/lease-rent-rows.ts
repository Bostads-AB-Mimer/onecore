import { z } from 'zod'

import { LeaseStatus } from '../../enums'
import { GetLeasesStatusSchema } from './leases'

/**
 * Narrows the rent row list to one kind of row.
 * - homeInsurance: rows with the home insurance article
 * - sameDate: rows whose from and to are the same day
 */
export const LeaseRentRowFilterSchema = z.enum(['homeInsurance', 'sameDate'])

export type LeaseRentRowFilter = z.infer<typeof LeaseRentRowFilterSchema>

/** What kind of rental object a lease is for. */
export const RentalObjectCategorySchema = z.enum([
  'residence',
  'parking',
  'commercial',
  'other',
])

export type RentalObjectCategory = z.infer<typeof RentalObjectCategorySchema>

/**
 * Columns the rent row list can be sorted on. Names and personnummer are not
 * here: core adds them after leasing has sorted and paged the rows.
 */
export const LeaseRentRowSortSchema = z.enum([
  'leaseId',
  'contactCode',
  'leaseStatus',
  'category',
  'address',
  'articleCode',
  'label',
  'amount',
  'vat',
  'from',
  'to',
  'rowId',
])

export type LeaseRentRowSort = z.infer<typeof LeaseRentRowSortSchema>

const toArray = <T>(val: T | T[]): T[] => (Array.isArray(val) ? val : [val])

export const LeaseRentRowsQueryParamsSchema = z.object({
  // Free-text search on lease id, contact code, article code, label and row id.
  // Core turns a personnummer into its contact code before it gets here.
  q: z.string().trim().optional(),
  // Lease statuses to include. Leaving it out includes every status.
  status: z
    .union([GetLeasesStatusSchema, z.array(GetLeasesStatusSchema)])
    .transform(toArray)
    .optional(),
  filter: LeaseRentRowFilterSchema.optional(),
  // Kinds of rental object to include. Leaving it out includes every kind.
  category: z
    .union([RentalObjectCategorySchema, z.array(RentalObjectCategorySchema)])
    .transform(toArray)
    .optional(),
  // Column to sort the rows on. Leaving it out keeps rows grouped by lease.
  sort: LeaseRentRowSortSchema.optional(),
  dir: z.enum(['asc', 'desc']).optional(),
  // Leaving page out returns every matching row (used by the Excel export)
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
})

export type LeaseRentRowsQueryParams = z.infer<
  typeof LeaseRentRowsQueryParamsSchema
>
export type LeaseRentRowsQueryParamsInput = z.input<
  typeof LeaseRentRowsQueryParamsSchema
>

/** One rent row on a lease, together with the lease and article it belongs to. */
export const LeaseRentRowListItemSchema = z.object({
  leaseId: z.string(),
  leaseStatus: z.nativeEnum(LeaseStatus),
  // Names and personal identity numbers are not here: core adds them from
  // the contacts service, so a protected identity stays protected.
  contactCodes: z.array(z.string()),
  rentalObjectCategory: RentalObjectCategorySchema,
  // The rental object's street address, not the tenant's
  address: z.string().nullable(),
  rowId: z.string(),
  articleId: z.string().nullable(),
  articleCode: z.string().nullable(),
  label: z.string(),
  // Monthly amount
  amount: z.number(),
  // VAT rate as a decimal: 0.25 is 25 %. 0 when the row has no VAT.
  vat: z.number(),
  from: z.string().nullable(),
  to: z.string().nullable(),
  isHomeInsurance: z.boolean(),
  articleCreatedAt: z.string().nullable(),
  articleUpdatedAt: z.string().nullable(),
  // Extra article fields keyed by field name
  articleFields: z.record(
    z.union([z.string(), z.number(), z.boolean(), z.null()])
  ),
})

export type LeaseRentRowListItem = z.infer<typeof LeaseRentRowListItemSchema>

export const SetHomeInsuranceEndDateRequestSchema = z.object({
  rowId: z.string().min(1),
  // yyyy-mm-dd
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  // The T.o.m. the user saw (yyyy-mm-dd, null when open-ended). The change is
  // refused with changed-elsewhere if the row no longer has it.
  expectedTo: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
})

export type SetHomeInsuranceEndDateRequest = z.infer<
  typeof SetHomeInsuranceEndDateRequestSchema
>

/** Why a home insurance end date change was refused. */
export const SetHomeInsuranceEndDateErrorSchema = z.enum([
  'lease-not-found',
  'row-not-found',
  'not-home-insurance',
  'end-before-start',
  'unchanged',
  // Someone else changed or replaced the row since the user saw it
  'changed-elsewhere',
  // Reading the lease or saving the change failed in the leasing system
  'lease-fetch-failed',
  'update-failed',
])

export type SetHomeInsuranceEndDateError = z.infer<
  typeof SetHomeInsuranceEndDateErrorSchema
>

export const LeaseRentRowsResponseSchema = z.object({
  content: z.array(LeaseRentRowListItemSchema),
  _meta: z.object({
    totalRecords: z.number(),
    page: z.number(),
    limit: z.number(),
    count: z.number(),
    // When the lease cache last synced with the leasing system (ISO), null if never
    syncedAt: z.string().nullable(),
    // True while a background refresh of the lease cache is running
    refreshing: z.boolean(),
    // Refresh progress, null when no refresh is running
    progress: z.object({ done: z.number(), total: z.number() }).nullable(),
  }),
})

export type LeaseRentRowsResponse = z.infer<typeof LeaseRentRowsResponseSchema>

export const SetHomeInsuranceEndDateResponseSchema = z.object({
  changed: z.literal(true),
  // The lease's rent rows read back from the leasing system after the change, or null
  // if reading them back failed (the change itself went through)
  rentRows: z.array(LeaseRentRowListItemSchema).nullable(),
})

export type SetHomeInsuranceEndDateResponse = z.infer<
  typeof SetHomeInsuranceEndDateResponseSchema
>

/** Direct lookup of one lease or one contact, outside the cached list. */
export const LeaseRentRowLookupQuerySchema = z.object({
  q: z.string().trim().min(1),
})

export type LeaseRentRowLookupQuery = z.infer<
  typeof LeaseRentRowLookupQuerySchema
>

export const LeaseRentRowLookupResponseSchema = z.object({
  kind: z.enum(['lease', 'contact']),
  query: z.string(),
  leaseCount: z.number(),
  content: z.array(LeaseRentRowListItemSchema),
})

export type LeaseRentRowLookupResponse = z.infer<
  typeof LeaseRentRowLookupResponseSchema
>

export const LeaseRentRowLookupErrorSchema = z.enum([
  'not-found',
  'upstream-failed',
])

export type LeaseRentRowLookupError = z.infer<
  typeof LeaseRentRowLookupErrorSchema
>

export const LeaseRentRowsRefreshResponseSchema = z.object({
  started: z.boolean(),
  refreshing: z.boolean(),
})

export type LeaseRentRowsRefreshResponse = z.infer<
  typeof LeaseRentRowsRefreshResponseSchema
>
