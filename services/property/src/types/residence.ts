import { z } from 'zod'
import { createGenericResponseSchema } from './response'
import { StaircaseBaseSchema } from './staircase'

// Boolean schema for rental block active filtering
const booleanStringSchema = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((val) => val === true || val === 'true')

export const residencesQueryParamsSchema = z.object({
  buildingCode: z
    .string({
      required_error: 'buildingCode query parameter is required',
      invalid_type_error: 'buildingCode must be a string',
    })
    .min(7, { message: 'buildingCode must be at least 7 characters long.' }),
  staircaseCode: z.string().optional(),
})

export const ResidenceSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  deleted: z.boolean(),
  validityPeriod: z.object({
    fromDate: z.date(),
    toDate: z.date(),
  }),
})

export const ResidenceSummarySchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string().nullable(),
  deleted: z.boolean(),
  rentalId: z.string(),
  buildingCode: z.string(),
  buildingName: z.string(),
  staircaseCode: z.string(),
  staircaseName: z.string(),
  elevator: z.number().nullable(),
  floor: z.string(),
  hygieneFacility: z.string().nullable(),
  wheelchairAccessible: z.number(),
  validityPeriod: z.object({
    fromDate: z.date().nullable(),
    toDate: z.date().nullable(),
  }),
  residenceType: z.object({
    code: z.string(),
    name: z.string(),
    roomCount: z.number(),
    kitchen: z.number(),
  }),
  quantityValues: z.array(
    z.object({
      value: z.number(),
      quantityTypeId: z.string(),
      quantityType: z.object({
        name: z.string(),
        unitId: z.string().nullable(),
      }),
    })
  ),
})

export const ResidenceSearchResultSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string().nullable(),
  deleted: z.boolean(),
  validityPeriod: z.object({
    fromDate: z.date(),
    toDate: z.date(),
  }),
  rentalId: z.string().nullable(),
  property: z.object({
    code: z.string().nullable(),
    name: z.string().nullable(),
  }),
  building: z.object({
    code: z.string().nullable(),
    name: z.string().nullable(),
  }),
})

export const ResidenceDetailedSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string().nullable(),
  entrance: z.string().nullable(),
  location: z.string().nullable(),
  floor: z.string().nullable(),
  partNo: z.number().nullable(),
  part: z.string().nullable(),
  deleted: z.boolean(),
  validityPeriod: z.object({
    fromDate: z.date(),
    toDate: z.date(),
  }),
  accessibility: z.object({
    wheelchairAccessible: z.boolean(),
    elevator: z.boolean(),
    residenceAdapted: z.boolean(),
  }),
  features: z.object({
    hygieneFacility: z.string().nullable(),
    balcony1: z
      .object({
        location: z.string(),
        type: z.string(),
      })
      .optional(),
    balcony2: z
      .object({
        location: z.string(),
        type: z.string(),
      })
      .optional(),
    patioLocation: z.string().nullable(),
    sauna: z.boolean(),
    extraToilet: z.boolean(),
    sharedKitchen: z.boolean(),
    petAllergyFree: z.boolean(),
    electricAllergyIntolerance: z
      .boolean()
      .describe('Is the apartment checked for electric allergy intolerance?'),
    smokeFree: z.boolean(),
    asbestos: z.boolean(),
  }),
  type: z.object({
    code: z.string(),
    name: z.string().nullable(),
    roomCount: z.number().nullable(),
    kitchen: z.number(),
  }),
  residenceType: z.object({
    residenceTypeId: z.string(),
    code: z.string(),
    name: z.string().nullable(),
    roomCount: z.number().nullable(),
    kitchen: z.number(),
    systemStandard: z.number(),
    checklistId: z.string().nullable(),
    componentTypeActionId: z.string().nullable(),
    statisticsGroupSCBId: z.string().nullable(),
    statisticsGroup2Id: z.string().nullable(),
    statisticsGroup3Id: z.string().nullable(),
    statisticsGroup4Id: z.string().nullable(),
    timestamp: z.string(),
  }),
  rentalInformation: z
    .object({
      apartmentNumber: z.string().nullable(),
      rentalId: z.string().nullable(),
      type: z.object({
        code: z.string(),
        name: z.string().nullable(),
      }),
    })
    .nullable(),
  propertyObject: z.object({
    energy: z.object({
      energyClass: z.number(),
      energyRegistered: z.date().optional(),
      energyReceived: z.date().optional(),
      energyIndex: z.number().optional(),
    }),
    rentalId: z.string().nullable(),
    rentalInformation: z
      .object({
        apartmentNumber: z.string().nullable(),
        type: z.object({
          code: z.string(),
          name: z.string().nullable(),
        }),
      })
      .nullable(),
    rentalBlocks: z.array(
      z.object({
        id: z.string(),
        blockReasonId: z.string().nullable(),
        blockReason: z.string().nullable(),
        fromDate: z.date(),
        toDate: z.date().nullable(),
        amount: z.number().nullable(),
      })
    ),
  }),
  property: z.object({
    id: z.string().nullable(),
    name: z.string().nullable(),
    code: z.string().nullable(),
  }),
  building: z.object({
    id: z.string().nullable(),
    name: z.string().nullable(),
    code: z.string().nullable(),
  }),
  staircase: StaircaseBaseSchema.nullable(),
  areaSize: z.number().nullable(),
  malarEnergiFacilityId: z.string().nullable(),
})

export const GetResidenceByRentalIdResponseSchema = createGenericResponseSchema(
  ResidenceDetailedSchema
)

export const RentalBlockSchema = z.object({
  id: z.string(),
  blockReasonId: z.string().nullable(),
  blockReason: z.string().nullable(),
  fromDate: z.date(),
  toDate: z.date().nullable(),
  amount: z.number().nullable(),
})

export const RentalBlockWithRentalObjectSchema = z.object({
  id: z.string(),
  blockReasonId: z.string().nullable(),
  blockReason: z.string().nullable(),
  fromDate: z.date(),
  toDate: z.date().nullable(),
  amount: z.number().nullable(),
  distrikt: z.string().nullable(),
  rentalObject: z.object({
    code: z.string().nullable(),
    name: z.string().nullable(),
    category: z.enum(['Bostad', 'Bilplats', 'Lokal', 'Förråd', 'Övrigt']),
    address: z.string().nullable(),
    rentalId: z.string().nullable(),
    residenceId: z.string().nullable(),
    yearlyRent: z.number(),
    type: z.string().nullable(),
  }),
  building: z.object({
    code: z.string().nullable(),
    name: z.string().nullable(),
  }),
  property: z.object({
    code: z.string().nullable(),
    name: z.string().nullable(),
  }),
})

export const BlockReasonSchema = z.object({
  id: z.string(),
  caption: z.string(),
})

export const getAllRentalBlocksQueryParamsSchema = z.object({
  active: booleanStringSchema.optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(1000).optional().default(100),
})

// Coerce query params to arrays (Koa parses single values as strings)
const arrayQueryParam = z
  .preprocess((v) => (typeof v === 'string' ? [v] : v), z.array(z.string()))
  .optional()

// Rental ids whose blocks a list needs (capped to keep the URL short), and
// the day the blocks must end on or after (yyyy-mm-dd).
export const rentalBlocksForRentalIdsQueryParamsSchema = z.object({
  rentalId: z.preprocess(
    (v) => (typeof v === 'string' ? [v] : v),
    z.array(z.string().min(1)).min(1).max(500)
  ),
  endedOnOrAfter: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .transform((day) => new Date(`${day}T00:00:00.000Z`))
    .refine((date) => !Number.isNaN(date.getTime())),
})

// Base filter schema (shared between search and export)
const rentalBlocksFilterSchema = z.object({
  q: z.string().optional(),
  kategori: arrayQueryParam,
  distrikt: arrayQueryParam,
  blockReason: arrayQueryParam,
  fastighet: arrayQueryParam,
  fromDateGte: z.string().optional(),
  toDateLte: z.string().optional(),
  active: booleanStringSchema.optional(),
})

// Search adds pagination
export const searchRentalBlocksQueryParamsSchema =
  rentalBlocksFilterSchema.extend({
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(1000).optional().default(50),
  })

export type SearchRentalBlocksQueryParams = z.infer<
  typeof searchRentalBlocksQueryParamsSchema
>

// Derived from the shared filter schema so the two filters the lean endpoint
// exposes keep identical semantics to /rental-blocks/search
export const rentalIdsWithBlockQueryParamsSchema =
  rentalBlocksFilterSchema.pick({
    blockReason: true,
    active: true,
  })

export type RentalIdsWithBlockQueryParams = z.infer<
  typeof rentalIdsWithBlockQueryParamsSchema
>

// Export uses base filters only (no pagination)
export const exportRentalBlocksQueryParamsSchema = rentalBlocksFilterSchema

export type ExportRentalBlocksQueryParams = z.infer<
  typeof exportRentalBlocksQueryParamsSchema
>

export const GetRentalBlocksByRentalIdResponseSchema =
  createGenericResponseSchema(z.array(RentalBlockSchema))

export const GetRentalIdsWithBlockResponseSchema = createGenericResponseSchema(
  z.array(z.string())
)

export type ExternalResidence = z.infer<typeof ResidenceSchema>
export type Residence = ExternalResidence
export type ResidenceSearchResult = z.infer<typeof ResidenceSearchResultSchema>
export type ResidenceSummary = z.infer<typeof ResidenceSummarySchema>
export type GetResidenceByRentalIdResponse = z.infer<
  typeof GetResidenceByRentalIdResponseSchema
>
export type RentalBlock = z.infer<typeof RentalBlockSchema>
export type RentalBlockWithRentalObject = z.infer<
  typeof RentalBlockWithRentalObjectSchema
>
export type BlockReason = z.infer<typeof BlockReasonSchema>
export type GetRentalBlocksByRentalIdResponse = z.infer<
  typeof GetRentalBlocksByRentalIdResponseSchema
>
export type GetRentalIdsWithBlockResponse = z.infer<
  typeof GetRentalIdsWithBlockResponseSchema
>
