import { format } from 'date-fns'
import { z } from 'zod'

export const YearMonthDayStringSchema = z.string().brand<'yyyy-mm-dd'>()

export type YearMonthDayString = z.infer<typeof YearMonthDayStringSchema>

export function toYearMonthDayString(date: Date): YearMonthDayString {
  return YearMonthDayStringSchema.parse(format(date, 'yyyy-MM-dd'))
}

// TODO: Add explanation
export const TenfastInvoiceRowSchema = z.object({
  amount: z.number(),
  vat: z.number(), //moms, percentage in decimal form 0.25 = 25%
  from: YearMonthDayStringSchema.optional().nullable(),
  to: YearMonthDayStringSchema.optional().nullable(),
  article: z.string().nullable(),
  label: z.string().nullable(),
  // False for a row left out of Tenfast's rent total (hyra) and of new
  // leases by default, such as the optional home insurance.
  includeInContract: z.boolean().nullish(),
  // Merges rows into one line on the invoice ("Summarad" in Tenfast). Doesn't
  // affect the rent total. Copied to the lease's rows when a lease is created.
  consolidationLabel: z.string().nullish(),
  _id: z.string(),
})

export const TenfastTenantSchema = z.object({
  name: z.object({
    first: z.string(),
    last: z.string(),
  }),
  moms: z.number(),
  alternatePhones: z.array(z.any()),
  comments: z.array(z.any()),
  onlineInboxes: z.record(z.any()).optional(),
  signeringsMetod: z.string(),
  _id: z.string(),
  hyresvard: z.string(),
  isCompany: z.boolean(),
  phone: z.string(),
  idbeteckning: z.string().optional().nullable(),
  postadress: z.string(),
  postnummer: z.string(),
  stad: z.string(),
  externalId: z.string(),
  borgenarer: z.array(z.any()),
  firmatecknare: z.array(z.any()),
  displayName: z.string().optional(),
  invoiceEmail: z.string().optional().nullable(),
})

export const TenfastRentalObjectSchema = z.object({
  _id: z.string(),
  externalId: z.string(),
  hyra: z.number().optional(), //total hyra inklusive moms
  hyraVat: z.number().optional(), // total moms pa hyran
  hyraExcludingVat: z.number().optional(), // hyran exklusive moms
  hyror: z.array(TenfastInvoiceRowSchema).optional(),
  contractTemplate: z.string().optional().nullable(),
  postadress: z.string().nullish(),
  postnummer: z.string().nullish(),
  stad: z.string().nullish(),
  stadsdel: z.string().nullish(),
  typ: z.string().optional(), // 'parkering', 'bostad', 'lokal'
  subType: z.string().optional(),
  category: z.object({
    code: z.string(),
    label: z.string(),
  }),
  tags: z.array(z.string()).optional(),
  kvm: z.number().nullish(),
  roomCount: z.number().nullish(),
  avtal: z
    .array(
      z.lazy((): z.ZodTypeAny =>
        TenfastLeaseSchema.partial().omit({
          hyresgaster: true,
          hyresobjekt: true,
        })
      )
    )
    .optional(), // We omit tenants and rental objects to avoid circular reference, also we don't need them in the context of rental object
  displayName: z.string().optional(),
})

export const TenfastRentalObjectWithEstateSchema =
  TenfastRentalObjectSchema.extend({
    fastighet: z
      .object({
        _id: z.string(),
        fastighetsbeteckning: z.string(),
        stadsdel: z.string().optional(),
      })
      .optional(),
  })

export const TenfastRentalObjectByRentalObjectCodeResponseSchema = z.object({
  records: z.array(TenfastRentalObjectSchema),
  prev: z.string().nullable(),
  next: z.string().nullable(),
  totalCount: z.number(),
})

export type TenfastInvoiceRow = z.infer<typeof TenfastInvoiceRowSchema>
export type TenfastTenant = z.infer<typeof TenfastTenantSchema>
export const TenfastTagSchema = z.object({
  _id: z.string(),
  code: z.string(),
  name: z.string(),
})

export type TenfastTag = z.infer<typeof TenfastTagSchema>

export const TenfastArticleSchema = z
  .object({
    _id: z.string(),
    code: z.string(),
    vat: z.number(),
    // ISO timestamps of when the article was created/last changed in Tenfast
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
    // Other article fields are passed on to the rent row list as-is
  })
  .passthrough()

export type TenfastArticle = z.infer<typeof TenfastArticleSchema>
export type TenfastRentalObject = z.infer<typeof TenfastRentalObjectSchema>

export const TenfastSubletTenantSchema = z.object({
  startDate: z.coerce.date().optional().nullable(),
  endDate: z.coerce.date().optional().nullable(),
  externalId: z.string().optional().nullable(),
  name: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  idbeteckning: z.string().nullable().optional(),
  reason: z.string().nullable().optional(),
})

export type TenfastSubletTenant = z.infer<typeof TenfastSubletTenantSchema>

export const TenfastContactRelationsSchema = z.object({
  relationsTo: z
    .object({
      andraHandHyresgast: z
        .array(
          z.object({
            avtal: z.object({ externalId: z.string().nullable().optional() }),
          })
        )
        .optional()
        .default([]),
    })
    .optional()
    .default({}),
})

// TODO byt namn
export const TenfastContractSchema = z.object({
  _id: z.string(),
  hyresgaster: z.array(
    z.object({
      name: z.object({
        first: z.string(),
        last: z.string(),
      }),
      _id: z.string(),
      isCompany: z.boolean(),
      displayName: z.string(),
    })
  ),
  hyresobjekt: z.array(
    z.object({
      _id: z.string(),
      nummer: z.string(),
      postadress: z.string(),
      skvNummer: z.string().nullable(),
      displayName: z.string(),
      subType: z.string(),
      states: z.array(z.any()),
    })
  ),
  reference: z.number(),
  stage: z.string(),
  invitationsToRegister: z.array(z.any()),
  canDelete: z.boolean(),
  depositState: z.array(z.any()),
  id: z.string(),
})

export type TenfastContract = z.infer<typeof TenfastContractSchema>

export interface PreliminaryTerminationResponse {
  message: string
}
export const NotificationTypeSchema = z.enum([
  'physicalmail',
  'kivra',
  'email',
  'post',
  'none',
  'stralfors',
  'svefaktura',
  'external',
])

// Helper to handle optional date fields that might be empty strings, null, undefined, or Date objects
const optionalDateField = z
  .union([z.string(), z.date(), z.null(), z.undefined()])
  .transform((val) => {
    if (!val || val === '') return null
    return val
  })
  .pipe(z.coerce.date().nullable())

/**
 * This schema is a combination of what was found here:
 * https://tenfast-test-api.mimer.nu/docs -> schema "Avtal"
 * and what was found in the actual responses from Tenfast API.
 *
 * Currently there are several discrepancies between data model and actual response.
 * Some fields that I considered irrelevant at the time of writing are typed as unknown
 */
export const TenfastLeaseSchema = z.object({
  externalId: z.string(), // This is Onecore canonical lease id
  reference: z.number(),
  version: z.number(),
  originalData: z.unknown().optional(),
  hyror: z.array(TenfastInvoiceRowSchema),
  simpleHyra: z.boolean(),
  startDate: z.coerce.date(),
  endDate: optionalDateField,
  aviseringsTyp: NotificationTypeSchema,
  uppsagningstid: z.string(),
  aviseringsFrekvens: z.string(),
  forskottAvisering: z.string(),
  betalningsOffset: z.string(),
  betalasForskott: z.boolean(),
  vatEnabled: z.boolean(),
  method: z.string(),
  signed: z.boolean(),
  file: z
    .object({
      key: z.string(),
      location: z.string(),
      originalName: z.string(),
    })
    .optional()
    .nullable(),
  bankidSigningEnabled: z.boolean(),
  bankidSignatures: z.array(z.string()),
  cancellation: z.object({
    cancelled: z.boolean(),
    requested: z.boolean().optional().nullable(), // Whether termination notice has been given (not withdrawn)
    doneAutomatically: z.boolean(),
    receivedCancellationAt: optionalDateField, // When TenFAST received the cancellation
    notifiedAt: optionalDateField, // When TenFAST notified the tenant about the cancellation
    handledAt: optionalDateField, // When TenFAST handled the cancellation i.e termination date
    handledBy: z.string().optional().nullable(), // Which TenFAST user handled the cancellation
    preferredMoveOutDate: optionalDateField, // When the tenant prefers to move out
    cancelledByType: z.string().optional().nullable(), // Who cancelled the lease, tenant or landlord
  }),
  deposit: z.object({
    ekoNotifications: z.array(z.any()),
  }),
  simplesignTermination: z
    .object({
      signatures: z.array(z.any()),
      allSigned: z.boolean().optional(),
      docId: z.string().optional(),
      sentAt: optionalDateField,
      signedAt: optionalDateField,
      preliminaryEndDate: optionalDateField, // End date until the tenant has signed the notice
    })
    .optional(),
  id: z.string(),
  _id: z.string(),
  hyresvard: z.string(),
  hyresgaster: z.array(TenfastTenantSchema),
  // Filter out incomplete/invalid rental objects (e.g. test data with missing fields)
  hyresobjekt: z.array(z.unknown()).transform((items) =>
    items.flatMap((item) => {
      const result = TenfastRentalObjectWithEstateSchema.safeParse(item)
      return result.success ? [result.data] : []
    })
  ),
  invitations: z.array(
    z.object({
      _id: z.string(),
      email: z.string(),
      signedUpAt: z.string(),
      hyresgast: z.string(),
    })
  ),
  confirmedHyresgastInfo: z.array(z.string()),
  acceptedByHyresgast: z.boolean(),
  comments: z.array(z.string()),
  files: z.array(
    z.object({
      key: z.string(),
      location: z.string(),
      originalName: z.string(),
    })
  ),
  andraHandHG: TenfastSubletTenantSchema.optional().nullable(),
  versions: z.unknown().optional(),
  createdAt: optionalDateField,
  updatedAt: optionalDateField,
  startInvoicingFrom: optionalDateField,
  signedAt: optionalDateField, // When the lease was finalized as in tenant signed it or manually marked by mimer if offline sign.
  stage: z.string(),
  tags: z.array(z.unknown()),
})

export type TenfastLease = z.infer<typeof TenfastLeaseSchema>

// TODO: I'd like to scope all these under "tenfast" instead, i.e tenfast.Lease, tenfast.Tenant etc

export const TenfastLeaseTemplateResponseSchema = z.object({
  records: z.array(TenfastLeaseSchema),
})

export const TenfastPaginatedLeaseResponseSchema = z.object({
  records: z.array(TenfastLeaseSchema),
  prev: z.string().nullable(),
  next: z.string().nullable(),
  totalCount: z.number(),
})

// A lease read only for its stage and end. Parsed partially so an incomplete
// draft can't fail the parse. An end date or cancellation that can't be read
// is dropped rather than failing the list: the lease then counts as having no
// end, so the object is not shown as vacant.
const TenfastLeaseStageSchema = z.object({
  externalId: z.string().optional(),
  stage: z.string().optional(),
  endDate: optionalDateField.catch(null),
  cancellation: z
    .object({
      requested: z.boolean().optional().nullable(),
      cancelled: z.boolean().optional(),
      // The day the tenant asked to move out (Önskad avflyttning).
      preferredMoveOutDate: z.string().nullish().catch(null),
    })
    .optional()
    .catch(undefined),
})

// Every parking space with what a list of them shows: code, street address,
// type (subType, e.g. Besöksparkering), stadsdel and Tenfast's states, plus
// the leases that decide when it is vacant. Lenient: one odd record must not
// fail the whole list.
const ParkingSpaceListRecordSchema = z.object({
  externalId: z.string(),
  postadress: z.string().nullish(),
  subType: z.string().nullish(),
  stadsdel: z.string().nullish(),
  states: z.array(z.string()).nullish().catch(null),
  // An object when populate=fastighet resolves it, otherwise an id.
  fastighet: z
    .object({
      stadsdel: z.string().nullish(),
      fastighetsbeteckning: z.string().nullish(),
    })
    .nullish()
    .catch(null),
  kvm: z.number().nullish().catch(null),
  // Only the code is used; lenient so an odd category can't fail the list.
  category: z.object({ code: z.string() }).nullish().catch(null),
  avtal: z.array(TenfastLeaseStageSchema).nullish(),
})

export const TenfastParkingSpaceListResponseSchema = z.object({
  records: z.array(ParkingSpaceListRecordSchema),
  next: z.string().nullable(),
  totalCount: z.number(),
})

// Every apartment with what a list of them shows: code, street address, type
// (subType), property designation, area and category (e.g. STUD), plus the
// leases that decide when it is vacant. Lenient like the parking space list.
const ApartmentListRecordSchema = z.object({
  externalId: z.string(),
  postadress: z.string().nullish(),
  subType: z.string().nullish(),
  // An object when populate=fastighet resolves it, otherwise an id.
  fastighet: z
    .object({ fastighetsbeteckning: z.string().nullish() })
    .nullish()
    .catch(null),
  kvm: z.number().nullish().catch(null),
  category: z.object({ code: z.string() }).nullish().catch(null),
  avtal: z.array(TenfastLeaseStageSchema).nullish(),
})

export const TenfastApartmentListResponseSchema = z.object({
  records: z.array(ApartmentListRecordSchema),
  next: z.string().nullable(),
  totalCount: z.number(),
})

// Leases given notice (terminationScheduled) with the objects they are on,
// each object as a list reads it. Tenfast keeps such an object `occupied`
// until the lease ends, so a list of vacant objects adds these.
const terminatingLeasesResponse = <T extends z.ZodTypeAny>(record: T) =>
  z.object({
    records: z.array(
      TenfastLeaseStageSchema.extend({
        hyresobjekt: z.array(record).nullish(),
      })
    ),
    next: z.string().nullable(),
    totalCount: z.number(),
  })

export const TenfastTerminatingParkingSpaceLeasesResponseSchema =
  terminatingLeasesResponse(ParkingSpaceListRecordSchema.omit({ avtal: true }))

export const TenfastTerminatingApartmentLeasesResponseSchema =
  terminatingLeasesResponse(ApartmentListRecordSchema.omit({ avtal: true }))

// Leases with their stage and end, and which rental objects each is on.
// Lenient on purpose: draft leases can lack fields TenfastLeaseSchema
// requires, and one unparseable lease must not fail the whole list.
export const TenfastPaginatedLeaseRentalObjectsResponseSchema = z.object({
  records: z.array(
    TenfastLeaseStageSchema.extend({
      hyresobjekt: z
        .array(z.object({ externalId: z.string().optional() }))
        .optional(),
    })
  ),
  prev: z.string().nullable(),
  next: z.string().nullable(),
  totalCount: z.number(),
})

// Leases of one rental object, parsed partially so an incomplete draft can't
// block a lease being created on a free object.
export const TenfastPaginatedLeaseStagesResponseSchema = z.object({
  records: z.array(TenfastLeaseStageSchema),
  prev: z.string().nullable(),
  next: z.string().nullable(),
  totalCount: z.number(),
})

export type TenfastPaginatedLeaseResponse = z.infer<
  typeof TenfastPaginatedLeaseResponseSchema
>
