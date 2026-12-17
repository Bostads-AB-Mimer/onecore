import { z } from 'zod'
import { LeaseStatus, LeaseType } from '../../enums'

export const LeaseContactTypeSchema = z.enum(['tenant', 'subletTenant'])

export type LeaseContactType = z.infer<typeof LeaseContactTypeSchema>

/**
 * Contact info schema - reusable for lease contacts
 */
export const ContactInfoSchema = z.object({
  name: z.string(),
  contactCode: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  contactType: LeaseContactTypeSchema.optional(),
})

export type ContactInfo = z.infer<typeof ContactInfoSchema>

/**
 * A lease contact as ids only, for callers that may not see names, emails
 * or phone numbers. A narrow shape instead of ContactInfo with blank fields,
 * since a blank name would read as real data.
 */
export const LeaseContactIdSchema = ContactInfoSchema.pick({
  contactCode: true,
  contactType: true,
})

export type LeaseContactId = z.infer<typeof LeaseContactIdSchema>

/**
 * Lease search query parameters schema
 */
export const LeaseSearchQueryParamsSchema = z.object({
  // Text search
  q: z.string().optional(),

  // Explicit search fields (used by search)
  name: z.string().optional(),
  address: z.string().optional(),

  // Filters
  objectType: z
    .union([z.string(), z.array(z.string())])
    .transform((val) => (Array.isArray(val) ? val : [val]))
    .optional(),

  status: z
    .union([z.string(), z.array(z.string())])
    .transform((val) => (Array.isArray(val) ? val : [val]))
    .optional(),

  leaseType: z
    .union([z.string(), z.array(z.string())])
    .transform((val) => (Array.isArray(val) ? val : [val]))
    .optional(),

  parkingSpaceType: z
    .union([z.string(), z.array(z.string())])
    .transform((val) => (Array.isArray(val) ? val : [val]))
    .optional(),

  // Date filters
  startDateFrom: z.string().optional(),
  startDateTo: z.string().optional(),
  endDateFrom: z.string().optional(),
  endDateTo: z.string().optional(),
  // When the lease was created, compared by Swedish calendar day.
  // A real YYYY-MM-DD date only, since the filter compares days as strings.
  createdDateFrom: z.string().date().optional(),
  createdDateTo: z.string().date().optional(),

  // Property/Building/Area filters
  property: z
    .union([z.string(), z.array(z.string())])
    .transform((val) => (Array.isArray(val) ? val : [val]))
    .optional(),

  buildingCodes: z
    .union([z.string(), z.array(z.string())])
    .transform((val) => (Array.isArray(val) ? val : [val]))
    .optional(),

  areaCodes: z
    .union([z.string(), z.array(z.string())])
    .transform((val) => (Array.isArray(val) ? val : [val]))
    .optional(),

  districtNames: z
    .union([z.string(), z.array(z.string())])
    .transform((val) => (Array.isArray(val) ? val : [val]))
    .optional(),

  kvvAreaCodes: z
    .union([z.string(), z.array(z.string())])
    .transform((val) => (Array.isArray(val) ? val : [val]))
    .optional(),

  buildingManager: z
    .union([z.string(), z.array(z.string())])
    .transform((val) => (Array.isArray(val) ? val : [val]))
    .optional(),

  // Pagination
  page: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : 1))
    .refine((val) => !isNaN(val), { message: 'page must be a valid number' }),
  limit: z
    .string()
    .optional()
    .transform((val) => (val ? Math.min(parseInt(val, 10), 500) : 20))
    .refine((val) => !isNaN(val), { message: 'limit must be a valid number' }),

  // When false (default), Upphört (status 3) is excluded. When true, all statuses are returned.
  includeEnded: z
    .union([z.string(), z.boolean()])
    .transform((val) => val === true || val === 'true')
    .optional(),

  // When true, joins district + parking-type tables and always includes property/building/area fields
  // regardless of which filters were used. Use when consuming the result for export-like purposes.
  forExport: z
    .union([z.string(), z.boolean()])
    .transform((val) => val === true || val === 'true')
    .optional(),

  // 'none' returns each contact as contactCode and contactType only, with no
  // contact lookup. Read by core's /leases/search; the export ignores it.
  contactDetails: z.enum(['none']).optional(),

  sortBy: z
    .enum([
      'leaseStartDate',
      'lastDebitDate',
      'leaseId',
      'address',
      'objectType',
      'rentalObjectCode',
      'tenantName',
      'createdAt',
    ])
    .optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
})

export type LeaseSearchQueryParams = z.infer<
  typeof LeaseSearchQueryParamsSchema
>

/** Raw input type (before Zod transforms) — matches Koa ctx.query shape */
export type LeaseSearchQueryParamsInput = z.input<
  typeof LeaseSearchQueryParamsSchema
>

/**
 * Lease search result item schema
 */
export const LeaseSearchResultSchema = z.object({
  // Core lease fields (always returned)
  leaseId: z.string(),
  // Link to the lease in the source leasing system's web UI, when available
  externalUrl: z.string().url().optional(),
  objectTypeCode: z.string(),
  leaseType: z.nativeEnum(LeaseType),
  contacts: z.array(ContactInfoSchema),
  address: z.string().nullable(),
  postalCode: z.string().nullable(),
  city: z.string().nullable(),
  startDate: z.date().nullable(),
  endDate: z.date().nullable(),
  lastDebitDate: z.date().nullable(),
  signedAt: z.date().nullable(),
  createdAt: z.date().nullable(),
  // When the notice of termination was confirmed: Tenfast cancellation.handledAt,
  // Xpand hyobj.uppsdatum. Null while the notice is only preliminary, after it
  // was withdrawn, or when there is none.
  noticeDate: z.date().nullable().optional(),
  status: z.nativeEnum(LeaseStatus),

  // Rental object code (objektnummer) - always included
  rentalObjectCode: z.string().nullable(),

  // Property/Building/Area fields - optional (only included when filter used)
  // nullable().optional() = omit when not queried, null when queried but empty in DB
  property: z.string().nullable().optional(),
  buildingCode: z.string().nullable().optional(),
  area: z.string().nullable().optional(),
  buildingManager: z.string().nullable().optional(),
  districtName: z.string().nullable().optional(),
  parkingSpaceType: z.string().nullable().optional(),

  // Rent aggregate (only included when forExport=true triggers the join)
  totalYearRent: z.number().nullable().optional(),
})

export type LeaseSearchResult = z.infer<typeof LeaseSearchResultSchema>
