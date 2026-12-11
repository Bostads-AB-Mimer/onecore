import { property } from '@onecore/types'
import { z } from 'zod'

import { PropertyGroupingSchema } from './property-tree'

// Shared vocabulary (libs/types) — re-exported so local consumers keep their
// existing imports; do not re-declare it here. The query-param schemas below
// stay local: they are this service's validation, not shared shapes.
export const {
  RENTAL_OBJECT_TYPES,
  RentalObjectTypeSchema,
  RentalObjectSummarySchema,
  RentalObjectSubtypeSchema,
} = property
export type RentalObjectType = property.RentalObjectType
export type RentalObjectSummary = property.RentalObjectSummary
export type RentalObjectSubtype = property.RentalObjectSubtype

export const GetRentalObjectsQueryParamsSchema = z
  .object({
    propertyCode: z.string().min(1).optional(),
    buildingCode: z.string().min(1).optional(),
    exclude: z
      .union([RentalObjectTypeSchema, z.array(RentalObjectTypeSchema)])
      .transform((v) => (Array.isArray(v) ? v : [v]))
      .optional(),
  })
  .refine((q) => !!q.propertyCode !== !!q.buildingCode, {
    message: 'Provide exactly one of propertyCode or buildingCode.',
  })

export type GetRentalObjectsQueryParams = z.infer<
  typeof GetRentalObjectsQueryParamsSchema
>

export const { RentalObjectDetailsSchema, RentalObjectSearchResultSchema } =
  property
export type RentalObjectDetails = property.RentalObjectDetails
export type RentalObjectSearchResult = property.RentalObjectSearchResult
export type RentalObjectSearchDetails = property.RentalObjectSearchDetails

const repeatable = <T extends z.ZodTypeAny>(schema: T) =>
  z
    .union([schema, z.array(schema)])
    .transform((v) => (Array.isArray(v) ? v : [v]) as z.infer<T>[])
    .optional()

/**
 * Where to look for rental objects. The parameters are alternatives — an
 * object matches if it falls under ANY of them — so one query can span
 * "everything in this district plus this one building elsewhere".
 *
 * Shared by the search and the details lookup, which take the same selection
 * and must therefore resolve it identically.
 */
export const RentalObjectScopeParamsSchema = z.object({
  costCenterIds: repeatable(z.string().uuid()),
  kvvAreaIds: repeatable(z.string().uuid()),
  marketAreaCodes: repeatable(z.string().min(1)),
  propertyCodes: repeatable(z.string().min(1)),
  // One KVV-area's share of a split property, as `<kvvAreaId>:<propertyCode>`:
  // the property minus its excepted buildings, or just the buildings excepted
  // into that area. A whole property is `propertyCodes`.
  propertyShares: repeatable(
    z
      .string()
      .regex(/^[^:]+:[^:]+$/)
      // Refined here so a bad id is a 400, not a uniqueidentifier error (500).
      .refine((v) => z.string().uuid().safeParse(v.split(':')[0]).success, {
        message: 'propertyShares must be <kvvAreaId uuid>:<propertyCode>',
      })
  ),
  buildingCodes: repeatable(z.string().min(1)),
  staircaseCodes: repeatable(z.string().min(1)),
  parkingAreaCodes: repeatable(z.string().min(1)),
  // Individually picked objects — a client ticking leaves in the tree sends
  // them as their own scope. Capped at 200 because they ride in the query
  // string: 500 ids is ~12KB, past nginx's default 8k header buffer. Roll-up
  // collapses full parents, so a real selection never approaches this.
  rentalIds: repeatable(z.string().min(1)).pipe(
    z.array(z.string()).max(200).optional()
  ),
})

export type RentalObjectScopeParams = z.infer<
  typeof RentalObjectScopeParamsSchema
>

/**
 * Grouping scopes resolved to what babuf can match on. Split properties
 * (building-level KVV-area exceptions) make this more than property codes: a
 * default-side share is its property MINUS the excepted buildings, an inbound
 * share is bare building codes. A property named whole anywhere wins over its
 * partial form.
 */
export type ResolvedScope = {
  propertyCodes: string[]
  partialProperties: Array<{
    propertyCode: string
    excludedBuildingCodes: string[]
  }>
  buildingCodes: string[]
}

const SCOPE_KEYS = Object.keys(
  RentalObjectScopeParamsSchema.shape
) as (keyof RentalObjectScopeParams)[]

/** Named so the refine reads the scope keys only: the search schema extends
 * this one, and `types`/`subtypes` are filters, not scopes. */
const hasAnyScope = (query: RentalObjectScopeParams): boolean =>
  SCOPE_KEYS.some((key) => (query[key]?.length ?? 0) > 0)

const NO_SCOPE = { message: 'Provide at least one scope to search within.' }
const ALL_PROPERTIES_ALONE = {
  message: 'allProperties cannot be combined with other scopes.',
}

/**
 * The listing-only values for a selection's objects. Takes the same scopes as
 * the search rather than property codes: a client shouldn't have to know which
 * fastighet a trapphus sits in, and resolving it here keeps the sold-stock
 * filter on the server.
 */
export const GetRentalObjectDetailsQueryParamsSchema =
  RentalObjectScopeParamsSchema.refine(hasAnyScope, NO_SCOPE)

export type GetRentalObjectDetailsQueryParams = z.infer<
  typeof GetRentalObjectDetailsQueryParamsSchema
>

/**
 * Scoped search across rental objects, narrowed by type and subtype.
 *
 * Subtypes are given as `type:code` pairs because a subtype code is only
 * unique within its object type.
 *
 * `allProperties=true` counts as a scope and means every object in the
 * operating companies, for an integration that pages through the whole stock.
 * Search only: /rental-objects/details does not take it.
 *
 * With `includeDetails`, the details are read from the same per-property cache
 * /rental-objects/details uses, so an `allProperties` walk fills that cache
 * with the whole stock. That is accepted: the values are at most 10 minutes
 * old, and both endpoints share one source.
 */
export const SearchRentalObjectsQueryParamsSchema =
  RentalObjectScopeParamsSchema.extend({
    allProperties: property.BooleanQueryParamSchema.optional(),
    // Adds each row's details (area and base rent) to the same response.
    includeDetails: property.BooleanQueryParamSchema.optional(),
    types: repeatable(RentalObjectTypeSchema),
    subtypes: repeatable(z.string().min(1)),
    q: z.string().trim().min(1).optional(),
    page: z.coerce.number().int().positive().optional().default(1),
    limit: z.coerce.number().int().positive().max(500).optional().default(50),
  })
    .refine(
      (query) => query.allProperties === true || hasAnyScope(query),
      NO_SCOPE
    )
    // Scopes are OR-ed, so another scope beside allProperties would be
    // silently swallowed by the whole stock; reject it rather than surprise.
    .refine(
      (query) => !(query.allProperties === true && hasAnyScope(query)),
      ALL_PROPERTIES_ALONE
    )

export type SearchRentalObjectsQueryParams = z.infer<
  typeof SearchRentalObjectsQueryParamsSchema
>
