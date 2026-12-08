import { Prisma } from '@prisma/client'
import { logger } from '@onecore/utilities'

import { trimStrings } from '@src/utils/data-conversion'
import { cachedBatch } from '@src/utils/promise-cache'
import { openJsonList } from '@src/utils/sql'
import type {
  RentalObjectDetails,
  RentalObjectScopeParams,
  RentalObjectSearchDetails,
  RentalObjectSearchResult,
  RentalObjectSummary,
  RentalObjectType,
  ResolvedScope,
  SearchRentalObjectsQueryParams,
} from '@src/types/rental-object'
import { RENTAL_OBJECT_TYPES } from '@src/types/rental-object'

import { operatingCompanyFilter } from './company-scope'
import { prisma } from './db'

type RentalObjectRow = {
  rentalId: string
  objectTypeId: string
  residenceCode: string | null
  residenceName: string | null
  parkingSpaceCode: string | null
  parkingSpaceName: string | null
  facilityCode: string | null
  facilityName: string | null
  rentalObjectCode: string | null
  rentalObjectName: string | null
  subtypeCode: string | null
  subtypeName: string | null
  buildingCode: string | null
  staircaseCode: string | null
  staircaseName: string | null
  parkingAreaCode: string | null
  propertyCode: string | null
  propertyName: string | null
  address: string | null
}

// The four rentable object types. babuf rows for rooms/components inherit
// their parent's hyresid, so keycmobt is the authoritative filter — not
// hyresid alone.
const TYPE_BY_KEYCMOBT: Record<string, RentalObjectType> = {
  balgh: 'residence',
  babps: 'parkingSpace',
  balok: 'facility',
  bahyr: 'other',
}

const KEYCMOBT_BY_TYPE: Record<RentalObjectType, string> = {
  residence: 'balgh',
  parkingSpace: 'babps',
  facility: 'balok',
  other: 'bahyr',
}

// Self-key form of the type test: an object ROW points at itself through its
// type's keyobj* column. Verified equivalent to cmobj.keycmobt across the
// whole stock — and the cmobj join cost ~1.2s/query at portfolio scope.
const KEYOBJ_COLUMN_BY_TYPE: Record<RentalObjectType, string> = {
  residence: 'keyobjlgh',
  parkingSpace: 'keyobjbps',
  facility: 'keyobjlok',
  other: 'keyobjhyr',
}

// keycmobt equivalent derived from the self-key, for output and subtype match.
const OBJECT_TYPE_EXPR = Prisma.raw(`CASE
    WHEN b.keycmobj = b.keyobjlgh THEN 'balgh'
    WHEN b.keycmobj = b.keyobjbps THEN 'babps'
    WHEN b.keycmobj = b.keyobjlok THEN 'balok'
    WHEN b.keycmobj = b.keyobjhyr THEN 'bahyr'
  END`)

const codeAndName = (
  type: RentalObjectType,
  row: RentalObjectRow
): { code: string | null; name: string | null } => {
  switch (type) {
    case 'residence':
      return { code: row.residenceCode, name: row.residenceName }
    case 'parkingSpace':
      return { code: row.parkingSpaceCode, name: row.parkingSpaceName }
    case 'facility':
      return { code: row.facilityCode, name: row.facilityName }
    case 'other':
      return { code: row.rentalObjectCode, name: row.rentalObjectName }
  }
}

// One rental object per babuf structure row. Kept as one definition because
// three call sites read the same columns out of the same joins. Every column
// must stay 1:1 with hyresid — see the pagination note in searchRentalObjects.
//
// The covering index below is applied BY HAND per environment (babuf is
// Xpand's table — no migration manages it). Its INCLUDE list must carry every
// babuf column the adapters read, or the queries fall back to key lookups;
// reading a new column in any adapter query means extending it. Canonical
// definition, kept in sync with the queries:
//
//   CREATE NONCLUSTERED INDEX IX_babuf_onecore_fstcode_deletemark
//   ON dbo.babuf (fstcode, deletemark)
//   INCLUDE (
//     cmpcode, hyresid, keycmobj, fstcaption,
//     lghcode, lghcaption, bpscode, bpscaption,
//     lokcode, lokcaption, hyrcode, hyrcaption,
//     bygcode, bygcaption, vancode, vancaption, ytacode, ytacaption,
//     keyobjbyg, keyobjlgh, keyobjbps, keyobjvan, keyobjlok, keyobjhyr,
//     keyobjfst)
const OBJECT_SELECT = Prisma.sql`
  SELECT DISTINCT
    b.hyresid    AS rentalId,
    ${OBJECT_TYPE_EXPR} AS objectTypeId,
    b.lghcode    AS residenceCode,
    b.lghcaption AS residenceName,
    b.bpscode    AS parkingSpaceCode,
    b.bpscaption AS parkingSpaceName,
    b.lokcode    AS facilityCode,
    b.lokcaption AS facilityName,
    b.hyrcode    AS rentalObjectCode,
    b.hyrcaption AS rentalObjectName,
    COALESCE(gt.code, pt.code, lt.code, ht.code)
                 AS subtypeCode,
    COALESCE(gt.caption, pt.caption, lt.caption, ht.caption)
                 AS subtypeName,
    b.bygcode    AS buildingCode,
    b.vancode    AS staircaseCode,
    b.vancaption AS staircaseName,
    b.ytacode    AS parkingAreaCode,
    b.fstcode    AS propertyCode,
    b.fstcaption AS propertyName,
    a.adress1    AS address
`

// The spine is babuf alone — the type test is the self-key, so no join. The
// caption/address joins are split off so slim queries can skip them.
const CORE_FROM = Prisma.sql`
  FROM dbo.babuf b
`

/**
 * What counts as a rental object row. babuf holds one row per structure
 * element and rooms/components inherit their parent's hyresid, so keycmobt is
 * the authoritative filter — filtering on hyresid alone silently returns room
 * rows whose joins are all null. Defined once so no query can forget it.
 *
 * Also cuts sold stock here (company 999): clients can name buildings and
 * rental ids directly, so the allowlist must bind on every row — not only
 * where property codes are resolved. cmpcode must sit in the index INCLUDE.
 */
const rentalObjectWhere = (
  typeColumns: readonly string[] = Object.values(KEYOBJ_COLUMN_BY_TYPE)
) =>
  Prisma.sql`
    b.deletemark = 0
    AND b.hyresid IS NOT NULL
    AND b.hyresid NOT LIKE '%X'
    AND ${operatingCompanyFilter('b.cmpcode')}
    AND b.keycmobj IN (${Prisma.raw(
      typeColumns.map((c) => `b.${c}`).join(', ')
    )})
  `

/** Property-code scope, the input both root-scoped queries take. */
const propertyCodeScope = (propertyCodes: string[]) =>
  Prisma.sql`b.fstcode IN ${openJsonList(propertyCodes)}`

/**
 * The grouping levels as SQL, OR-ed, after resolution to what babuf carries.
 * A split property's default side is the property minus its excepted
 * buildings; building-less rows (markyta stock) stay with it. Building codes
 * are unique across properties, so the excluded set is pooled.
 */
const resolvedScopes = (resolved: ResolvedScope): Prisma.Sql[] => {
  const scopes: Prisma.Sql[] = []

  if (resolved.propertyCodes.length) {
    scopes.push(propertyCodeScope(resolved.propertyCodes))
  }
  if (resolved.partialProperties.length) {
    const excluded = resolved.partialProperties.flatMap(
      (p) => p.excludedBuildingCodes
    )
    scopes.push(
      Prisma.sql`(${propertyCodeScope(
        resolved.partialProperties.map((p) => p.propertyCode)
      )} AND (b.bygcode IS NULL OR b.bygcode NOT IN ${openJsonList(excluded)}))`
    )
  }
  if (resolved.buildingCodes.length) {
    scopes.push(
      Prisma.sql`b.bygcode IN ${openJsonList(resolved.buildingCodes)}`
    )
  }

  return scopes
}

/** Composite '504-017-01' = buildingCode '504-017' + staircase '01'. */
const staircasePairs = (composites: string[]) =>
  composites.flatMap((composite) => {
    const at = composite.lastIndexOf('-')
    if (at <= 0) return []
    return [{ b: composite.slice(0, at), v: composite.slice(at + 1) }]
  })

/** The scopes babuf carries a column for, as opposed to cost centres,
 * KVV-areas and marknadsområden. */
type StructureScope = Pick<
  RentalObjectScopeParams,
  'buildingCodes' | 'parkingAreaCodes' | 'staircaseCodes' | 'rentalIds'
>

/**
 * Those scopes as SQL, OR-ed. The grouping levels are absent on purpose:
 * babuf carries no column for them, so they arrive already resolved to
 * property codes.
 *
 * Staircases are matched as (building, staircase) pairs rather than on a
 * concatenated composite: `bygcode + '-' + vancode` can't use the covering
 * index, and this access pattern reads a lot of rows.
 */
const structureScopes = (params: StructureScope): Prisma.Sql[] => {
  const scopes: Prisma.Sql[] = []

  if (params.buildingCodes?.length) {
    scopes.push(Prisma.sql`b.bygcode IN ${openJsonList(params.buildingCodes)}`)
  }
  if (params.parkingAreaCodes?.length) {
    // Bare ytacode on purpose: exactly one code in real data spans two
    // fastigheter, and selecting both halves of it is acceptable.
    scopes.push(
      Prisma.sql`b.ytacode IN ${openJsonList(params.parkingAreaCodes)}`
    )
  }
  if (params.rentalIds?.length) {
    scopes.push(Prisma.sql`b.hyresid IN ${openJsonList(params.rentalIds)}`)
  }
  if (params.staircaseCodes?.length) {
    const pairs = staircasePairs(params.staircaseCodes)
    if (pairs.length > 0) {
      scopes.push(
        Prisma.sql`EXISTS (
          SELECT 1 FROM OPENJSON(${JSON.stringify(pairs)})
          WITH (b VARCHAR(50) '$.b', v VARCHAR(50) '$.v') j
          WHERE j.b = b.bygcode AND j.v = b.vancode
        )`
      )
    }
  }

  return scopes
}

/**
 * The properties holding the objects a structure-level scope covers — the
 * step that lets the details lookup take a selection and still key its cache
 * per property. Empty when the scope names no building, trapphus,
 * parkeringsområde or object. Only operating-company stock matches —
 * rentalObjectWhere cuts company 999.
 */
export const resolveStructurePropertyCodes = async (
  params: StructureScope
): Promise<string[]> => {
  const scopes = structureScopes(params)
  if (scopes.length === 0) return []

  try {
    const rows = await prisma
      .$queryRaw<{ propertyCode: string | null }[]>(
        Prisma.sql`
          SELECT DISTINCT b.fstcode AS propertyCode
          FROM dbo.babuf b
          WHERE ${rentalObjectWhere()}
            AND (${Prisma.join(scopes, ' OR ')})
        `
      )
      .then(trimStrings)

    return rows.flatMap((row) => (row.propertyCode ? [row.propertyCode] : []))
  } catch (err) {
    logger.error({ err }, 'rental-object-adapter.resolveStructurePropertyCodes')
    throw err
  }
}

// Subtype captions per type; gt hangs off the residence row (lg).
const SUBTYPE_JOINS = Prisma.sql`
  LEFT JOIN dbo.balgh lg ON lg.keycmobj = b.keycmobj
  LEFT JOIN dbo.balgt gt ON gt.keybalgt = lg.keybalgt
  LEFT JOIN dbo.babps ps ON ps.keycmobj = b.keycmobj
  LEFT JOIN dbo.babpt pt ON pt.keybabpt = ps.keybabpt
  LEFT JOIN dbo.balok lk ON lk.keycmobj = b.keycmobj
  LEFT JOIN dbo.balot lt ON lt.keybalot = lk.keybalot
  LEFT JOIN dbo.bahyr hr ON hr.keycmobj = b.keycmobj
  LEFT JOIN dbo.bahyt ht ON ht.keybahyt = hr.keybahyt
`

const ADDRESS_APPLY = Prisma.sql`
  -- TOP 1: a second address row must not multiply rows, or paging skews.
  OUTER APPLY (
    SELECT TOP 1 adr.adress1
    FROM dbo.cmadr adr
    WHERE adr.keycode = b.keycmobj
      AND adr.keydbtbl = '_RQA11RNMA'
      AND adr.keycmtyp = 'adrpost'
  ) a
`

const OBJECT_FROM = Prisma.sql`
  ${CORE_FROM}
  ${SUBTYPE_JOINS}
  ${ADDRESS_APPLY}
`

const toSummary = (
  row: RentalObjectRow,
  type: RentalObjectType
): RentalObjectSummary => ({
  rentalId: row.rentalId,
  type,
  ...codeAndName(type, row),
  subtypeCode: row.subtypeCode ?? null,
  subtypeName: row.subtypeName ?? null,
  address: row.address ?? null,
  buildingCode: row.buildingCode ?? null,
  staircaseCode: row.staircaseCode ?? null,
  staircaseName: row.staircaseName ?? null,
  parkingAreaCode: row.parkingAreaCode ?? null,
  propertyCode: row.propertyCode ?? null,
  propertyName: row.propertyName ?? null,
})

/** Structure rows → one summary per rental id, in row order. */
const dedupeByRentalId = (rows: RentalObjectRow[]): RentalObjectSummary[] => {
  const byRentalId = new Map<string, RentalObjectSummary>()
  for (const row of rows) {
    const type = TYPE_BY_KEYCMOBT[row.objectTypeId]
    if (!type || byRentalId.has(row.rentalId)) continue
    byRentalId.set(row.rentalId, toSummary(row, type))
  }
  return [...byRentalId.values()]
}

/**
 * All rental objects of one property or one building, as flat structure rows
 * from babuf: type, code/name, subtype caption, postal address and
 * building/staircase placement.
 */
export const getRentalObjects = async (scope: {
  propertyCode?: string
  buildingCode?: string
  exclude?: RentalObjectType[]
}): Promise<RentalObjectSummary[]> => {
  try {
    const scopeSql = scope.propertyCode
      ? Prisma.sql`b.fstcode = ${scope.propertyCode}`
      : Prisma.sql`b.bygcode = ${scope.buildingCode}`

    // Inverted into the include list the WHERE takes — excluded types are
    // never fetched or shipped, rather than dropped here after the fact.
    const typeColumns = scope.exclude?.length
      ? RENTAL_OBJECT_TYPES.filter((t) => !scope.exclude?.includes(t)).map(
          (t) => KEYOBJ_COLUMN_BY_TYPE[t]
        )
      : undefined

    const rows = await prisma
      .$queryRaw<RentalObjectRow[]>(
        Prisma.sql`
          ${OBJECT_SELECT}
          ${OBJECT_FROM}
          WHERE ${rentalObjectWhere(typeColumns)}
            AND ${scopeSql}
          ORDER BY b.hyresid
        `
      )
      .then(trimStrings)

    return dedupeByRentalId(rows)
  } catch (err) {
    logger.error({ err, scope }, 'rental-object-adapter.getRentalObjects')
    throw err
  }
}

/**
 * The listing-only values for many properties' objects: grundhyra, BRA,
 * "annan information av vikt" and anläggnings-ID. Deliberately a second query
 * rather than columns on the structure rows — only the object list shows
 * these, so the tree and the picker never carry them.
 *
 * Every join here is one row per object: hyinf is 1:1 on keycmobj; the BRA
 * value and the anläggnings-ID comment are collapsed with TOP 1, so a
 * duplicate source row can never multiply details rows or flap between reads.
 */
type RentalObjectDetailsRow = {
  rentalId: string
  propertyCode: string | null
  // Decimal columns arrive as Prisma.Decimal; toDetails coerces via Number().
  baseRent: number | Prisma.Decimal | null
  area: number | Prisma.Decimal | null
  additionalInfo: string | null
  malarEnergiFacilityId: string | null
}

const DETAILS_SELECT = Prisma.sql`
  SELECT DISTINCT
    b.hyresid     AS rentalId,
    b.fstcode     AS propertyCode,
    hi.akthyratot AS baseRent,
    bra.value     AS area,
    hi.otherinfo  AS additionalInfo,
    fac.text      AS malarEnergiFacilityId
`

// Every join is one row per object: hyinf is 1:1 on keycmobj; BRA and the
// anläggnings-ID comment are collapsed with TOP 1 (duplicates would otherwise
// multiply rows, and first-row-wins would flap between cache refreshes).
const RENT_AND_AREA_JOINS = Prisma.sql`
  LEFT JOIN dbo.hyinf hi ON hi.keycmobj = b.keycmobj
  OUTER APPLY (
    SELECT TOP 1 val.value
    FROM dbo.cmval val
    WHERE val.keycode = b.keycmobj
      AND val.keycmvat = 'BRA'
  ) bra
`

const DETAILS_FROM = Prisma.sql`
  FROM dbo.babuf b
  LEFT JOIN dbo.balgh lg ON lg.keycmobj = b.keycmobj
  ${RENT_AND_AREA_JOINS}
  OUTER APPLY (
    SELECT TOP 1 tx.text
    FROM dbo.cmtex tx
    INNER JOIN dbo.cmtep tp ON tp.keycmtep = tx.keycmtep
    WHERE tx.keycode = lg.keybalgh
      AND tp.keycmtyp = 'balgh'
      AND tp.caption = 'Anläggningsid'
  ) fac
`

const toDetails = (row: RentalObjectDetailsRow): RentalObjectDetails => ({
  rentalId: row.rentalId,
  baseRent: row.baseRent == null ? null : Number(row.baseRent),
  area: row.area == null ? null : Number(row.area),
  additionalInfo: row.additionalInfo ?? null,
  malarEnergiFacilityId: row.malarEnergiFacilityId ?? null,
})

export const getRentalObjectDetailsByPropertyCodes = async (
  propertyCodes: string[]
): Promise<Map<string, RentalObjectDetails[]>> => {
  const out = new Map<string, RentalObjectDetails[]>()
  if (propertyCodes.length === 0) return out
  try {
    const rows = await prisma
      .$queryRaw<RentalObjectDetailsRow[]>(
        Prisma.sql`
          ${DETAILS_SELECT}
          ${DETAILS_FROM}
          WHERE ${rentalObjectWhere()}
            AND ${propertyCodeScope(propertyCodes)}
          ORDER BY b.hyresid
        `
      )
      .then(trimStrings)

    for (const code of propertyCodes) out.set(code, [])
    const seen = new Set<string>()
    for (const row of rows) {
      if (!row.propertyCode || seen.has(row.rentalId)) continue
      seen.add(row.rentalId)
      out.get(row.propertyCode)?.push(toDetails(row))
    }
    return out
  } catch (err) {
    logger.error(
      { err, properties: propertyCodes.length },
      'rental-object-adapter.getRentalObjectDetailsByPropertyCodes'
    )
    throw err
  }
}

// Its own cache and TTL, separate from the structure one: rent and comments
// change far more often than the hierarchy does, and only one page reads them.
const DETAILS_CACHE_TTL_MS = 10 * 60 * 1000

const detailsCache = cachedBatch<RentalObjectDetails[]>(
  DETAILS_CACHE_TTL_MS,
  getRentalObjectDetailsByPropertyCodes,
  () => []
)

// No caller yet — kept so core can grow a flush hook without a service change.
export const clearRentalObjectDetailsCache = (): void => detailsCache.clear()

/**
 * Cached details for the given properties, refreshed as one batch when any
 * entry is missing or stale (see buildPropertySubtrees for the rationale).
 * Takes the codes as given — an unknown or sold code is an empty entry.
 */
export const buildRentalObjectDetails = async (
  propertyCodes: string[]
): Promise<RentalObjectDetails[]> => {
  const uniqueCodes = Array.from(new Set(propertyCodes))
  if (uniqueCodes.length === 0) return []

  const perProperty = await detailsCache.get(uniqueCodes)
  return perProperty.flat()
}

// propertyCode is selected because SELECT DISTINCT may only ORDER BY selected
// columns; it orders the rows, it isn't returned.
type RentalObjectSearchDetailsRow = Pick<
  RentalObjectDetailsRow,
  'rentalId' | 'propertyCode' | 'baseRent' | 'area'
>

/**
 * Base rent and area for exactly these rental ids, for a search page. Reads
 * no free text: the search is open to integration roles (see
 * RentalObjectSearchDetailsSchema). Uncached; the per-property details cache
 * is an option if a whole-stock walk turns out slow.
 */
export const getRentalObjectSearchDetails = async (
  rentalIds: string[]
): Promise<Map<string, RentalObjectSearchDetails>> => {
  const out = new Map<string, RentalObjectSearchDetails>()
  if (rentalIds.length === 0) return out
  try {
    const rows = await prisma
      .$queryRaw<RentalObjectSearchDetailsRow[]>(
        Prisma.sql`
          SELECT DISTINCT
            b.hyresid     AS rentalId,
            b.fstcode     AS propertyCode,
            hi.akthyratot AS baseRent,
            bra.value     AS area
          FROM dbo.babuf b
          ${RENT_AND_AREA_JOINS}
          WHERE ${rentalObjectWhere()}
            AND b.hyresid IN ${openJsonList(rentalIds)}
          ORDER BY b.hyresid, b.fstcode
        `
      )
      .then(trimStrings)

    // In the operating companies every rental id is one object under one
    // property (checked against a recent copy of production, Dec 2026), so
    // this yields one row per id. Should an id ever get several, the first is
    // kept, and fstcode in the ORDER BY makes that the same on every call.
    for (const row of rows) {
      if (out.has(row.rentalId)) continue
      out.set(row.rentalId, {
        baseRent: row.baseRent == null ? null : Number(row.baseRent),
        area: row.area == null ? null : Number(row.area),
      })
    }
    return out
  } catch (err) {
    logger.error(
      { err, rentalIds: rentalIds.length },
      'rental-object-adapter.getRentalObjectSearchDetails'
    )
    throw err
  }
}

/**
 * Every rental object of many properties at once. Feeds the per-property cache
 * that clients read to filter and count locally, so it applies no filters of
 * its own — the caller keeps whatever it wants.
 */
export const getRentalObjectsByPropertyCodes = async (
  propertyCodes: string[]
): Promise<RentalObjectSummary[]> => {
  if (propertyCodes.length === 0) return []
  try {
    const rows = await prisma
      .$queryRaw<RentalObjectRow[]>(
        Prisma.sql`
          ${OBJECT_SELECT}
          ${OBJECT_FROM}
          WHERE ${rentalObjectWhere()}
            AND ${propertyCodeScope(propertyCodes)}
          ORDER BY b.hyresid
        `
      )
      .then(trimStrings)

    return dedupeByRentalId(rows)
  } catch (err) {
    logger.error(
      { err, properties: propertyCodes.length },
      'rental-object-adapter.getRentalObjectsByPropertyCodes'
    )
    throw err
  }
}

/**
 * Scoped search across rental objects.
 *
 * Scopes are alternatives — an object matches if it falls under any of them —
 * so one query answers "everything in this district plus this one building in
 * another". Cost centres and market areas resolve to property codes first,
 * because babuf carries neither.
 */
export const searchRentalObjects = async (
  params: SearchRentalObjectsQueryParams,
  resolved: ResolvedScope
): Promise<{ rows: RentalObjectSearchResult[]; totalCount: number }> => {
  // allProperties matches every row on purpose: rentalObjectWhere below keeps
  // it to the operating companies, so sold stock (company 999) stays out.
  const scopes = params.allProperties
    ? [Prisma.sql`1 = 1`]
    : [...resolvedScopes(resolved), ...structureScopes(params)]

  if (scopes.length === 0) return { rows: [], totalCount: 0 }

  const scopeSql = Prisma.join(scopes, ' OR ')
  const typeColumns = params.types?.length
    ? params.types.map((t) => KEYOBJ_COLUMN_BY_TYPE[t])
    : Object.values(KEYOBJ_COLUMN_BY_TYPE)

  // Subtypes arrive as 'type:code' because a code is only unique per type, and
  // they restrict per type: picking a parking subtype narrows bilplatser and
  // leaves the other types alone. A type nobody picked a subtype for passes.
  // VARCHARs sized wide: OPENJSON WITH truncates silently into a no-match.
  const subtypePairs = JSON.stringify(
    (params.subtypes ?? []).flatMap((s) => {
      const at = s.indexOf(':')
      if (at <= 0) return []
      const type = s.slice(0, at) as RentalObjectType
      const keycmobt = KEYCMOBT_BY_TYPE[type]
      if (!keycmobt) return []
      return [{ t: keycmobt, c: s.slice(at + 1) }]
    })
  )
  const subtypeSql = params.subtypes?.length
    ? Prisma.sql`AND (
        NOT EXISTS (
          SELECT 1 FROM OPENJSON(${subtypePairs})
          WITH (t VARCHAR(10) '$.t') j
          WHERE j.t = ${OBJECT_TYPE_EXPR}
        )
        OR EXISTS (
          SELECT 1 FROM OPENJSON(${subtypePairs})
          WITH (t VARCHAR(10) '$.t', c VARCHAR(50) '$.c') j
          WHERE j.t = ${OBJECT_TYPE_EXPR}
            AND j.c = COALESCE(gt.code, pt.code, lt.code, ht.code)
        )
      )`
    : Prisma.empty

  // q is taken verbatim: %, _ and [ keep their LIKE semantics on purpose —
  // power users can wildcard, and a stray _ at worst over-matches.
  const searchSql = params.q
    ? Prisma.sql`AND (b.hyresid LIKE ${'%' + params.q + '%'}
        OR a.adress1 LIKE ${'%' + params.q + '%'}
        OR b.fstcaption LIKE ${'%' + params.q + '%'})`
    : Prisma.empty

  // Count and id-page run on this slim spine, carrying only the joins an
  // ACTIVE filter reads. The heavy joins (captions, address APPLY) run in
  // phase 2 over the page's 50 ids, so their cost is flat in scope size —
  // at portfolio scope they dominated the whole request (~4s for 22k rows).
  const filteredFrom = Prisma.sql`
    ${CORE_FROM}
    ${params.subtypes?.length ? SUBTYPE_JOINS : Prisma.empty}
    ${params.q ? ADDRESS_APPLY : Prisma.empty}
    WHERE ${rentalObjectWhere(typeColumns)}
      AND (${scopeSql})
      ${subtypeSql}
      ${searchSql}
  `

  try {
    const offset = (params.page - 1) * params.limit
    // Counting and paging share the DISTINCT hyresid unit, so totalCount and
    // page boundaries can't disagree by construction.
    const [countRows, idRows] = await Promise.all([
      prisma.$queryRaw<{ total: number | bigint }[]>(
        Prisma.sql`SELECT COUNT(DISTINCT b.hyresid) AS total ${filteredFrom}`
      ),
      prisma.$queryRaw<{ rentalId: string }[]>(
        Prisma.sql`
          SELECT DISTINCT b.hyresid AS rentalId
          ${filteredFrom}
          ORDER BY b.hyresid
          OFFSET ${offset} ROWS FETCH NEXT ${params.limit} ROWS ONLY
        `
      ),
    ])

    const pageIds = idRows.map((r) => r.rentalId.trim())
    // Phase 2: hydrate the page's ids. rentalObjectWhere again on purpose —
    // rooms/components share their parent's hyresid. The scope too: an id
    // with rows under several properties must display its IN-scope placement.
    // Details are looked up by the same ids, so they run alongside it.
    const [rows, detailsById] = await Promise.all([
      pageIds.length === 0
        ? []
        : prisma
            .$queryRaw<RentalObjectRow[]>(
              Prisma.sql`
                ${OBJECT_SELECT}
                ${OBJECT_FROM}
                WHERE ${rentalObjectWhere(typeColumns)}
                  AND (${scopeSql})
                  AND b.hyresid IN ${openJsonList(pageIds)}
                ORDER BY b.hyresid
              `
            )
            .then(trimStrings),
      params.includeDetails ? getRentalObjectSearchDetails(pageIds) : null,
    ])

    const summaries = dedupeByRentalId(rows)
    return {
      rows: detailsById
        ? summaries.map((summary) => ({
            ...summary,
            details: detailsById.get(summary.rentalId),
          }))
        : summaries,
      totalCount: Number(countRows[0]?.total ?? 0),
    }
  } catch (err) {
    logger.error({ err }, 'rental-object-adapter.searchRentalObjects')
    throw err
  }
}
