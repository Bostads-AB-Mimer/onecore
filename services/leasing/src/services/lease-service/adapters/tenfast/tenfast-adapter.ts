import { logger } from '@onecore/utilities'
import { decodeTenfastQueryString } from './tenfast-helpers'
import { Contact, RentalObjectAvailabilityInfo, leasing } from '@onecore/types'
import { isAxiosError } from 'axios'
import z from 'zod'

import {
  TenfastTenant,
  TenfastRentalObject,
  TenfastTenantSchema,
  PreliminaryTerminationResponse,
  TenfastLease,
  TenfastLeaseSchema,
  TenfastInvoiceRow,
  TenfastRentalObjectSchema,
  TenfastPaginatedLeaseResponseSchema,
  TenfastPaginatedLeaseRentalObjectsResponseSchema,
  TenfastPaginatedLeaseStagesResponseSchema,
  TenfastRentalObjectByRentalObjectCodeResponseSchema,
  TenfastApartmentListResponseSchema,
  TenfastParkingSpaceListResponseSchema,
  TenfastTerminatingApartmentLeasesResponseSchema,
  TenfastTerminatingParkingSpaceLeasesResponseSchema,
  TenfastTagSchema,
  TenfastTag,
  TenfastArticleSchema,
  TenfastArticle,
  TenfastContactRelationsSchema,
  NotificationTypeSchema,
} from './schemas'
import config from '../../../../common/config'
import { AdapterResult } from '../../adapters/types'
import * as tenfastApi from './tenfast-api'
import { filterByStatus, GetLeasesFilters } from './filters'
import {
  CLAIMING_STAGES,
  getVacantFrom,
  isClaimingLease,
  LeaseStageInfo,
  mapTenfastRentalObjectToAvailabilityInfo,
  toSwedishDay,
} from './tenfast-rental-object-helpers'

const tenfastBaseUrl = config.tenfast.baseUrl
const tenfastCompanyId = config.tenfast.companyId

// Every lease we create or import in Tenfast is invoiced through Strålfors
// (print/distribution). Without it Tenfast defaults to "Aviseras ej".
const NEW_LEASE_NOTIFICATION_TYPE: z.infer<typeof NotificationTypeSchema> =
  'stralfors'

type SchemaError = { tag: 'schema-error'; error: z.ZodError }

/** A non-2xx Tenfast response, keeping the status and Tenfast's error body for logging. */
export class TenfastHttpError extends Error {
  constructor(
    readonly status: number,
    readonly data: unknown
  ) {
    super(`Tenfast responded with status ${status}`)
    this.name = 'TenfastHttpError'
  }
}

/**
 * Fetches all pages from a paginated Tenfast endpoint.
 *
 * @param buildUrl - Called with the cursor string for subsequent pages, or
 *                   null on the first request (no paginate param).
 * @param schema   - Zod schema for the paginated response. Must have
 *                   `records`, `next`, and `totalCount` fields.
 * @returns        - All records across all pages combined, typed as the
 *                   schema's own output type (preserving branded strings etc.)
 * @throws         - TenfastHttpError on non-200/201 responses, ZodError on
 *                   schema parse failures.
 */
// Tenfast's page size: 100 unless limit is given, at most 500 (tested
// 2026-12-09; 1000 gave 500). Bigger pages cut the round trips of full lists.
const TENFAST_MAX_PAGE_SIZE = 500

const fetchAllPages = async <
  S extends z.ZodType<{
    records: unknown[]
    next: string | null
    totalCount: number
  }>,
>(
  buildUrl: (paginate: string | null) => string,
  schema: S,
  onProgress?: (done: number, total: number) => void
): Promise<z.output<S>['records']> => {
  const MAX_PAGES = 1000

  let next: string | null = null
  let totalCount = Infinity
  let records: z.output<S>['records'] = []
  let page = 0

  while (page === 0 || (next !== null && records.length < totalCount)) {
    if (page >= MAX_PAGES) {
      throw new Error(
        `fetchAllPages: exceeded ${MAX_PAGES} pages (${records.length} records fetched, totalCount=${totalCount})`
      )
    }

    const response = await tenfastApi.request({
      method: 'get',
      url: buildUrl(next),
    })

    if (response.status !== 200 && response.status !== 201) {
      throw new TenfastHttpError(response.status, response.data)
    }

    const parsed = schema.safeParse(response.data)
    if (!parsed.success) throw parsed.error

    records.push(...parsed.data.records)
    next = parsed.data.next
    totalCount = parsed.data.totalCount
    onProgress?.(records.length, totalCount)
    page++
  }

  return records
}

export const createLease = async (
  contact: Contact,
  rentalObjectCode: string,
  fromDate: Date,
  includeVAT: boolean
): Promise<
  AdapterResult<
    string,
    | 'could-not-retrieve-tenant'
    | 'could-not-create-tenant'
    | 'could-not-find-rental-object'
    | 'lease-could-not-be-created'
    | 'create-lease-bad-request'
    | 'rent-article-is-missing'
    | 'could-not-parse-lease'
    | 'could-not-fetch-articles'
    | 'rental-object-not-available'
    | 'could-not-find-leases'
    | 'unknown'
  >
> => {
  // Checked first so nothing is written (such as importing the tenant) for a
  // lease that won't be created. Not atomic with the create below: Tenfast
  // has no conditional create, so two leases started at the same moment can
  // both pass.
  const leasesResult = await getLeaseStagesForRentalObject(rentalObjectCode)
  if (!leasesResult.ok) return leasesResult
  const vacantFrom = getVacantFrom(leasesResult.data)
  if (!vacantFrom || fromDate < vacantFrom) {
    logger.warn(
      { rentalObjectCode, fromDate, vacantFrom },
      'tenfast-adapter.createLease: rental object is not available from the lease start date'
    )
    return { ok: false, err: 'rental-object-not-available' }
  }

  const tenantResult = await getOrImportContact(contact.contactCode)
  if (!tenantResult.ok) return { ok: false, err: tenantResult.err }

  const rentalObjectResponse = await getRentalObject(rentalObjectCode)
  if (!rentalObjectResponse.ok || !rentalObjectResponse.data)
    return { ok: false, err: 'could-not-find-rental-object' }
  if (
    !rentalObjectResponse.data.hyror ||
    rentalObjectResponse.data.hyror.length === 0
  )
    return { ok: false, err: 'rent-article-is-missing' }

  // VAT correctness takes priority over availability here: if the article
  // catalog can't be fetched, fail the lease rather than silently creating
  // one with vatEnabled:true but no rows actually switched to their VAT
  // article (see applyVatToRentRows).
  let articles: TenfastArticle[] = []
  if (includeVAT) {
    try {
      articles = await getArticles()
    } catch (err) {
      logger.error(
        { err: JSON.stringify(err) },
        'tenfast-adapter.createLease: failed to fetch article catalog for VAT lookup'
      )
      return { ok: false, err: 'could-not-fetch-articles' }
    }
  }

  try {
    const createLeaseRequestData = buildLeaseRequestData(
      tenantResult.data,
      rentalObjectResponse.data,
      fromDate,
      includeVAT,
      articles
    )

    const leaseResponse = await tenfastApi.request({
      method: 'post',
      url: `${tenfastBaseUrl}/v1/hyresvard/avtal?hyresvard=${tenfastCompanyId}`,
      data: createLeaseRequestData,
    })
    if (leaseResponse.status === 400)
      return handleTenfastError(
        leaseResponse.data.error,
        'create-lease-bad-request'
      )
    else if (leaseResponse.status !== 200 && leaseResponse.status !== 201)
      return handleTenfastError(
        { error: leaseResponse.data.error, status: leaseResponse.status },
        'lease-could-not-be-created'
      )

    // Only the id is needed by callers (see leases.ts route docs: response
    // is { LeaseId: string }) — no need to parse the full lease shape, which
    // would require populate=hyresobjekt,hyresgaster on this POST to avoid
    // failing TenfastLeaseSchema's strict hyresgaster parse.
    const leaseId = leaseResponse.data?.externalId
    if (typeof leaseId !== 'string' || !leaseId)
      return handleTenfastError(leaseResponse.data, 'could-not-parse-lease')

    return { ok: true, data: leaseId }
  } catch (err) {
    const responseData = isAxiosError(err) ? err.response?.data : undefined
    logger.error(
      { err, responseData },
      'tenfast-adapter.createLease: caught exception'
    )
    return handleTenfastError(err, 'lease-could-not-be-created')
  }
}

/**
 * Creates a Tenfast lease as an externally-signed import — no template, no
 * generated PDF, no rent rows. The lease is linked to a Tenfast rental
 * object and tenant; Tenfast derives rent from the rental object's own
 * configuration. Used by the xpand → Tenfast sync flow on `Undertecknat`
 * cmlog events. The signed PDF from xpand should be attached separately via
 * `POST /v1/hyresvard/avtal/{id}/upload-file`.
 */
export const importLease = async (
  leaseId: string,
  contactCode: string,
  rentalObjectCode: string,
  fromDate: Date
): Promise<
  AdapterResult<
    { _id: string; hasContractFile: boolean },
    | 'could-not-retrieve-tenant'
    | 'could-not-create-tenant'
    | 'could-not-find-rental-object'
    | 'lease-could-not-be-created'
    | 'unknown'
  >
> => {
  // Idempotency guard: a retry (e.g. after a network error on a previous
  // attempt that Tenfast actually committed) must not import the same lease
  // twice. Tenfast's import endpoint doesn't reject/upsert cleanly on a
  // repeat externalId — it appends to hyror instead of replacing it, so a
  // second call produces duplicate rent rows on the same avtal. Mirrors the
  // same check already used by terminateLease/voidLease.
  const existing = await getLeaseByExternalId(leaseId)
  if (existing.ok) {
    logger.info(
      { leaseId },
      'tenfast-adapter.importLease: lease already exists, skipping import'
    )
    return {
      ok: true,
      data: { _id: existing.data._id, hasContractFile: !!existing.data.file },
    }
  }
  if (existing.err !== 'not-found') {
    logger.error(
      { leaseId, err: existing.err },
      'tenfast-adapter.importLease: failed to check for existing lease'
    )
    return { ok: false, err: 'unknown' }
  }

  try {
    logger.info(
      { leaseId, contactCode, rentalObjectCode },
      'tenfast-adapter.importLease: starting import'
    )
    const tenantResult = await getOrImportContact(contactCode)
    if (!tenantResult.ok) return { ok: false, err: tenantResult.err }
    const tenant = tenantResult.data

    const rentalObjectResponse = await getRentalObject(rentalObjectCode)
    if (!rentalObjectResponse.ok || !rentalObjectResponse.data)
      return { ok: false, err: 'could-not-find-rental-object' }
    const rentalObject = rentalObjectResponse.data
    const body = {
      // Pass the xpand leaseId as externalId so terminate/void can later look
      // up this lease via GET /extras/avtal/{externalId} (see
      // getLeaseByExternalId, used by terminateLease and voidLease).
      externalId: leaseId,
      hyresgaster: [tenant._id],
      hyresobjekt: [rentalObject._id],
      startDate: fromDate.toISOString(),
      avtalsbyggare: false,
      aviseringsTyp: NEW_LEASE_NOTIFICATION_TYPE,
      aviseringsFrekvens: '1m',
      forskottAvisering: '2v',
      betalningsOffset: '1d',
      betalasForskott: true,
      // this might be changed later to just pass entire rentalObject.hyror
      hyror: (rentalObject.hyror ?? []).map(
        // includeInContract is read for the rent total only and is not sent
        // back, so Tenfast keeps deciding it for the lease's rows.
        ({ _id, includeInContract: _includeInContract, ...rest }) => ({
          ...rest,
          hyresobjekt: rentalObject._id,
        })
      ),
      method: 'import',
      signed: true,
    }

    const response = await tenfastApi.request({
      method: 'post',
      url: `${tenfastBaseUrl}/v1/hyresvard/avtal?hyresvard=${tenfastCompanyId}`,
      data: body,
    })

    if (response.status === 200 || response.status === 201) {
      return {
        ok: true,
        data: { _id: response.data?._id, hasContractFile: false },
      }
    }

    logger.error(
      { status: response.status, error: response.data },
      'tenfast-adapter.importLease'
    )
    return { ok: false, err: 'lease-could-not-be-created' }
  } catch (err) {
    const responseData = isAxiosError(err) ? err.response?.data : undefined
    const requestUrl = isAxiosError(err) ? err.config?.url : undefined
    logger.error(
      { err, requestUrl, responseData },
      'tenfast-adapter.importLease: caught exception'
    )
    return { ok: false, err: 'unknown' }
  }
}

export const hasTerminationFile = async (
  tenfastLeaseId: string
): Promise<AdapterResult<boolean, 'lookup-failed' | 'unknown'>> => {
  try {
    const response = await tenfastApi.request({
      method: 'get',
      url: `${tenfastBaseUrl}/v1/hyresvard/avtal/${tenfastLeaseId}/termination-file-url?hyresvard=${tenfastCompanyId}`,
    })

    if (response.status === 200) return { ok: true, data: true }
    if (response.status === 404) return { ok: true, data: false }

    logger.error(
      { status: response.status, tenfastLeaseId },
      'tenfast-adapter.hasTerminationFile'
    )
    return { ok: false, err: 'lookup-failed' }
  } catch (err) {
    logger.error({ err, tenfastLeaseId }, 'tenfast-adapter.hasTerminationFile')
    return { ok: false, err: 'unknown' }
  }
}

const UPLOAD_TIMEOUT_MS = 60_000

export const uploadTerminationFile = async (
  tenfastLeaseId: string,
  content: Buffer,
  filename: string
): Promise<AdapterResult<undefined, 'upload-failed' | 'unknown'>> => {
  try {
    // eslint-disable-next-line n/no-unsupported-features/node-builtins
    const form = new FormData()
    form.append(
      'file',
      new Blob([content], { type: 'application/pdf' }),
      filename
    )

    const response = await tenfastApi.request(
      {
        method: 'post',
        url: `${tenfastBaseUrl}/v1/hyresvard/avtal/${tenfastLeaseId}/upload-termination-file?hyresvard=${tenfastCompanyId}`,
        data: form,
        timeout: UPLOAD_TIMEOUT_MS,
      },
      { contentType: false }
    )

    if (response.status >= 200 && response.status < 300) {
      return { ok: true, data: undefined }
    }

    logger.error(
      { status: response.status, error: response.data, tenfastLeaseId },
      'tenfast-adapter.uploadTerminationFile'
    )
    return { ok: false, err: 'upload-failed' }
  } catch (err) {
    logger.error(
      { err, tenfastLeaseId },
      'tenfast-adapter.uploadTerminationFile: caught exception'
    )
    return { ok: false, err: 'unknown' }
  }
}

/**
 * Uploads a PDF as the main contract document for an existing Tenfast lease.
 */
export const uploadLeaseFile = async (
  tenfastLeaseId: string,
  content: Buffer,
  filename: string
): Promise<AdapterResult<undefined, 'upload-failed' | 'unknown'>> => {
  try {
    // eslint-disable-next-line n/no-unsupported-features/node-builtins
    const form = new FormData()
    form.append(
      'file',
      new Blob([content], { type: 'application/pdf' }),
      filename
    )

    const response = await tenfastApi.request(
      {
        method: 'post',
        url: `${tenfastBaseUrl}/v1/hyresvard/avtal/${tenfastLeaseId}/upload-file?hyresvard=${tenfastCompanyId}`,
        data: form,
        timeout: UPLOAD_TIMEOUT_MS,
      },
      { contentType: false }
    )

    if (response.status >= 200 && response.status < 300) {
      return { ok: true, data: undefined }
    }

    logger.error(
      { status: response.status, error: response.data, tenfastLeaseId },
      'tenfast-adapter.uploadLeaseFile'
    )
    return { ok: false, err: 'upload-failed' }
  } catch (err) {
    logger.error(
      { err, tenfastLeaseId },
      'tenfast-adapter.uploadLeaseFile: caught exception'
    )
    return { ok: false, err: 'unknown' }
  }
}

// Uses search endpoint (not list) — only search supports filter[isArchived], needed to include preTermination leases.
export async function getAllLeases(
  onProgress?: (done: number, total: number) => void
): Promise<AdapterResult<TenfastLease[], 'unknown'>> {
  try {
    const qs = decodeTenfastQueryString(
      new URLSearchParams({
        populate: 'hyresobjekt,hyresgaster',
        'filter[isArchived]': 'false',
      })
    )
    const baseUrl = `${tenfastBaseUrl}/v1/hyresvard/avtal/search?hyresvard=${tenfastCompanyId}&${qs}`
    const records = await fetchAllPages(
      (cursor) => (cursor ? `${baseUrl}&paginate=${cursor}` : baseUrl),
      TenfastPaginatedLeaseResponseSchema,
      onProgress
    )
    return { ok: true, data: records }
  } catch (err: unknown) {
    return handleTenfastError(err, 'unknown')
  }
}

// Archived leases (not in the lease cache). One archived before its end date is still in force until then.
export async function getArchivedLeases(): Promise<
  AdapterResult<TenfastLease[], 'unknown'>
> {
  try {
    const qs = decodeTenfastQueryString(
      new URLSearchParams({
        populate: 'hyresgaster',
        'filter[stage]': 'archived',
      })
    )
    const baseUrl = `${tenfastBaseUrl}/v1/hyresvard/avtal/search?hyresvard=${tenfastCompanyId}&${qs}`
    const records = await fetchAllPages(
      (cursor) => (cursor ? `${baseUrl}&paginate=${cursor}` : baseUrl),
      TenfastPaginatedLeaseResponseSchema
    )
    return { ok: true, data: records }
  } catch (err: unknown) {
    return handleTenfastError(err, 'unknown')
  }
}

// Uses list endpoint — only list supports updatedAtSince. Pass since - 30s to guard against clock skew.
export async function getLeasesUpdatedSince(
  since: Date
): Promise<AdapterResult<TenfastLease[], 'unknown'>> {
  try {
    const params = new URLSearchParams({
      populate: 'hyresobjekt,hyresgaster',
      updatedAtSince: since.toISOString(),
    })
    const records = await fetchAllPages(
      (cursor) =>
        cursor
          ? `${tenfastBaseUrl}/v1/hyresvard/avtal?${params}&paginate=${cursor}`
          : `${tenfastBaseUrl}/v1/hyresvard/avtal?${params}`,
      TenfastPaginatedLeaseResponseSchema
    )
    return { ok: true, data: records }
  } catch (err: unknown) {
    return handleTenfastError(err, 'unknown')
  }
}

/**
 * Looks up one rental object by its code. An object Tenfast does not have is
 * `{ ok: true, data: null }`; `could-not-fetch-rental-object` means the lookup
 * itself failed (timeout, 5xx, network), so the object may well exist.
 */
export const getRentalObject = async (
  rentalObjectCode: string
): Promise<
  AdapterResult<
    TenfastRentalObject | null,
    'could-not-fetch-rental-object' | 'could-not-parse-rental-object'
  >
> => {
  try {
    const rentalObjectResponse = await tenfastApi.request({
      method: 'get',
      url: `${tenfastBaseUrl}/v1/hyresvard/extras/hyresobjekt/${encodeURIComponent(rentalObjectCode)}?hyresvard=${tenfastCompanyId}`,
    })

    if (rentalObjectResponse.status === 404) return { ok: true, data: null }

    if (rentalObjectResponse.status !== 200)
      return handleTenfastError(
        {
          error: rentalObjectResponse.data.error,
          status: rentalObjectResponse.status,
        },
        'could-not-fetch-rental-object'
      )

    const parsed = TenfastRentalObjectSchema.safeParse(
      rentalObjectResponse.data
    )
    if (!parsed.success)
      return handleTenfastError(parsed.error, 'could-not-parse-rental-object')

    return { ok: true, data: parsed.data }
  } catch (err: unknown) {
    return handleTenfastError(err, 'could-not-fetch-rental-object')
  }
}

export const updateRentalObjectCategory = async (
  tenfastRentalObjectId: string,
  category: { code: string; label: string }
): Promise<AdapterResult<null, 'update-rejected' | 'update-failed'>> => {
  try {
    const response = await tenfastApi.request({
      method: 'patch',
      url: `${tenfastBaseUrl}/v1/hyresvard/hyresobjekt/${encodeURIComponent(tenfastRentalObjectId)}?hyresvard=${tenfastCompanyId}`,
      data: { category },
    })

    if (response.status >= 200 && response.status < 300)
      return { ok: true, data: null }

    logger.error(
      { tenfastRentalObjectId, status: response.status, error: response.data },
      'tenfast-adapter.updateRentalObjectCategory'
    )
    if (response.status === 400 || response.status === 422)
      return { ok: false, err: 'update-rejected' }
    return { ok: false, err: 'update-failed' }
  } catch (err) {
    logger.error(
      {
        tenfastRentalObjectId,
        status: (err as { response?: { status?: number } }).response?.status,
        message: err instanceof Error ? err.message : String(err),
      },
      'tenfast-adapter.updateRentalObjectCategory'
    )
    return { ok: false, err: 'update-failed' }
  }
}

export enum RentalObjectType {
  ParkingSpace = 'parkering',
  Apartment = 'lägenhet',
  Storage = 'förråd',
}

const TAGS_CACHE_TTL_MS = 5 * 60 * 1000
let tagsCache: Promise<Map<string, TenfastTag>> | null = null
let tagsCachedAt = 0

const getTags = (): Promise<Map<string, TenfastTag>> => {
  if (tagsCache && Date.now() - tagsCachedAt < TAGS_CACHE_TTL_MS) {
    return tagsCache
  }
  tagsCachedAt = Date.now()
  tagsCache = (async () => {
    try {
      const res = await tenfastApi.request({
        method: 'get',
        url: `${tenfastBaseUrl}/v1/hyresvard/tags?hyresvard=${tenfastCompanyId}`,
      })
      if (res.status !== 200) {
        tagsCache = null
        tagsCachedAt = 0
        return new Map()
      }
      const tags = z.array(TenfastTagSchema).safeParse(res.data)
      if (!tags.success) {
        tagsCache = null
        tagsCachedAt = 0
        return new Map()
      }
      return new Map(tags.data.map((t) => [t._id, t]))
    } catch (err) {
      logger.error(
        { err: JSON.stringify(err) },
        'Failed to fetch tags from Tenfast '
      )
      tagsCache = null
      tagsCachedAt = 0
      return new Map()
    }
  })()
  return tagsCache
}

const ARTICLES_CACHE_TTL_MS = 5 * 60 * 1000
let articlesCache: Promise<TenfastArticle[]> | null = null
let articlesCachedAt = 0

// Fetches the hyresvard's full article catalog. Used to find the VAT
// counterpart of a rent row's article when building a lease with VAT
// included — see applyVatToRentRows below — and to show article codes in
// the rent row list.
// Unlike getTags (where an empty fallback on failure only degrades display
// info), a silently-empty article list here would make createLease build a
// lease with vatEnabled:true but no row actually switched to its VAT
// article — wrong and undetectable by the caller. So failures are
// re-thrown rather than swallowed; the caller (createLease) decides how to
// handle them.
export const getArticles = (): Promise<TenfastArticle[]> => {
  if (articlesCache && Date.now() - articlesCachedAt < ARTICLES_CACHE_TTL_MS) {
    return articlesCache
  }
  articlesCachedAt = Date.now()
  articlesCache = (async () => {
    try {
      const res = await tenfastApi.request({
        method: 'get',
        url: `${tenfastBaseUrl}/v1/hyresvard/articles?hyresvard=${tenfastCompanyId}`,
      })
      if (res.status !== 200) {
        throw new Error(
          `Tenfast responded with status ${res.status} for articles`
        )
      }
      const articles = z.array(TenfastArticleSchema).safeParse(res.data)
      if (!articles.success) {
        throw articles.error
      }
      return articles.data
    } catch (err) {
      articlesCache = null
      articlesCachedAt = 0
      throw err
    }
  })()
  return articlesCache
}

// Rent articles with VAT are separate articles from their VAT-free
// counterpart, always named with a trailing "M" (e.g. HYRAG -> HYRAGM).
// Rows whose article has no such VAT counterpart are left untouched.
function applyVatToRentRows(
  hyror: TenfastInvoiceRow[],
  articles: TenfastArticle[]
): TenfastInvoiceRow[] {
  const articleById = new Map(articles.map((article) => [article._id, article]))
  const articleByCode = new Map(
    articles.map((article) => [article.code, article])
  )

  return hyror.map((hyra) => {
    const currentArticle = hyra.article
      ? articleById.get(hyra.article)
      : undefined
    const vatArticle = currentArticle
      ? articleByCode.get(`${currentArticle.code}M`)
      : undefined

    if (!vatArticle) {
      logger.warn(
        { article: hyra.article, code: currentArticle?.code },
        'tenfast-adapter.applyVatToRentRows: no VAT counterpart article found, leaving rent row unchanged'
      )
      return hyra
    }

    return { ...hyra, article: vatArticle._id, vat: vatArticle.vat }
  })
}

type VacantRentalObjectsError =
  | 'could-not-find-rental-object'
  | 'could-not-parse-rental-object'
  | 'get-rental-object-bad-request'
  | 'could-not-find-terminating-leases'
  | 'could-not-find-claimed-leases'

type VacantRentalObjectRecord = z.output<typeof TenfastRentalObjectSchema>

// A lease as the list endpoints read it (stage, end and cancellation).
type ListLease = NonNullable<
  z.infer<
    typeof TenfastParkingSpaceListResponseSchema
  >['records'][number]['avtal']
>[number]

// Signed leases still in force, and ones that have ended. Voided, rejected
// and unsigned leases never held the object.
const IN_FORCE_LEASE_STAGES = new Set([
  'active',
  'terminationScheduled',
  'preTermination',
  'terminationSigningInProgress',
  'upcoming',
])
const ENDED_LEASE_STAGES = new Set(['terminated', 'archived'])

const toDay = (value: Date | string) =>
  new Date(value).toISOString().split('T')[0]

// When the lease ends, if it does. For a lease in force a withdrawn notice
// (requested and cancelled) means no end, as in getVacantFrom; an ended lease
// keeps its end whatever its cancellation says.
const leaseEnd = (lease: ListLease): Date | null => {
  if (!lease.stage || !lease.endDate) return null
  if (ENDED_LEASE_STAGES.has(lease.stage)) return new Date(lease.endDate)
  if (!IN_FORCE_LEASE_STAGES.has(lease.stage)) return null
  const withdrawn =
    lease.cancellation?.requested && lease.cancellation?.cancelled
  return withdrawn ? null : new Date(lease.endDate)
}

/** The lease that ends last, with its end; null if none has an end. */
const getLastEndingLease = (
  leases: ListLease[]
): { lease: ListLease; end: Date } | null =>
  leases.reduce<{ lease: ListLease; end: Date } | null>((last, lease) => {
    const end = leaseEnd(lease)
    return end && (!last || end > last.end) ? { lease, end } : last
  }, null)

/** End and wished move-out (yyyy-mm-dd) of the lease that ends last. */
const getLastLeaseDays = (
  leases: ListLease[]
): { lastLeaseEnd: string | null; preferredMoveOut: string | null } => {
  const last = getLastEndingLease(leases)
  const preferredMoveOut = last?.lease.cancellation?.preferredMoveOutDate
  return {
    lastLeaseEnd: last ? toDay(last.end) : null,
    preferredMoveOut: preferredMoveOut ? toDay(preferredMoveOut) : null,
  }
}

export type ParkingSpaceListItem = {
  rentalObjectCode: string
  address: string
  type: string
  district: string
  states: string[]
  // Tenfast's category code (e.g. STD), '' if missing.
  category: string
  // Property designation (fastighetsbeteckning), '' if missing.
  estate: string
  // Area in square metres, often 0 for a parking space.
  area: number | null
  // First day free for a new lease (yyyy-mm-dd), null if not vacant at all.
  vacantFrom: string | null
  // End (yyyy-mm-dd) of the lease that ends last, also one already ended.
  lastLeaseEnd: string | null
  // The day that lease's tenant asked to move out (yyyy-mm-dd).
  preferredMoveOut: string | null
}

type NextLeases = {
  claimedIds: Set<string>
  endingLeasesByRentalObjectId: Map<string, LeaseStageInfo[]>
}

/**
 * The leases a next tenant has for a rental object (CLAIMING_STAGES: signed
 * and upcoming, or still a draft or out for signing), split in two. Those
 * that claim the object (isClaimingLease) give the objects which must not be
 * offered as vacant. An upcoming lease that already has an end doesn't claim
 * the object but moves its vacantFrom, so those are kept per object.
 * Searched for directly rather than read from each object's own leases: a
 * terminationScheduled lease's record has no visibility into other leases on
 * the object, and includeAvtal only returns an object's 10 latest. Tenfast's
 * `reserved` state isn't used: it isn't always recomputed when a lease
 * changes, and voided leases count as reserved (both confirmed by Tenfast as
 * bugs, 2026-11). Without a type, the leases on every type of object.
 */
const fetchNextLeases = async (
  type?: RentalObjectType
): Promise<AdapterResult<NextLeases, 'could-not-find-claimed-leases'>> => {
  try {
    // filter[stage] takes a comma-separated list.
    const typeFilter = type ? `&filter[hyresobjekt][typ]=${type}` : ''
    const leases = await fetchAllPages(
      (paginate) =>
        `${tenfastBaseUrl}/v1/hyresvard/avtal/search?hyresvard=${tenfastCompanyId}&filter[stage]=${CLAIMING_STAGES.join(',')}${typeFilter}&populate=hyresobjekt&paginate=${paginate}`,
      TenfastPaginatedLeaseRentalObjectsResponseSchema
    )
    const claimedIds = new Set<string>()
    const endingLeasesByRentalObjectId = new Map<string, LeaseStageInfo[]>()
    for (const { hyresobjekt, ...lease } of leases) {
      const claiming = isClaimingLease(lease)
      for (const { externalId } of hyresobjekt ?? []) {
        if (!externalId) continue
        if (claiming) {
          claimedIds.add(externalId)
          continue
        }
        const endingLeases = endingLeasesByRentalObjectId.get(externalId)
        if (endingLeases) endingLeases.push(lease)
        else endingLeasesByRentalObjectId.set(externalId, [lease])
      }
    }
    return { ok: true, data: { claimedIds, endingLeasesByRentalObjectId } }
  } catch (err) {
    return handleTenfastError(err, 'could-not-find-claimed-leases')
  }
}

/**
 * When an object on a list is vacant (yyyy-mm-dd), null if not at all.
 * Decided as the vacant list does: an object a next tenant has claimed is not
 * vacant, also when that lease isn't among the object's own, and an upcoming
 * lease that already has an end moves the day.
 */
const listVacantFrom = (
  rentalObjectCode: string,
  leases: LeaseStageInfo[],
  nextLeases: NextLeases
): string | null => {
  if (nextLeases.claimedIds.has(rentalObjectCode)) return null
  const vacantFrom = getVacantFrom([
    ...leases,
    ...(nextLeases.endingLeasesByRentalObjectId.get(rentalObjectCode) ?? []),
  ])
  return vacantFrom ? toDay(vacantFrom) : null
}

export type ListFetchOptions = {
  // Only the objects that are vacant now or later: those Tenfast marks vacant
  // or soon vacant, and those whose lease has been given notice. A few pages
  // instead of every object. Objects with no vacantFrom can still come along.
  onlyVacant?: boolean
}

/**
 * The objects of a list from Tenfast: every object of the type, or with
 * onlyVacant those vacant or soon vacant plus those on a lease given notice.
 * Tenfast keeps the latter `occupied` until the lease ends, as
 * getVacantRentalObjectRecords also finds. Such an object comes with that
 * lease as its leases; one in both sources is kept once, its own record
 * first.
 */
const fetchListRecords = async <
  RecordsSchema extends
    | typeof TenfastParkingSpaceListResponseSchema
    | typeof TenfastApartmentListResponseSchema,
>(
  typ: string,
  recordsSchema: RecordsSchema,
  terminatingSchema:
    | typeof TenfastTerminatingParkingSpaceLeasesResponseSchema
    | typeof TenfastTerminatingApartmentLeasesResponseSchema,
  onlyVacant: boolean
): Promise<z.output<RecordsSchema>['records']> => {
  type ListRecord = z.output<RecordsSchema>['records'][number]
  const objectsUrl = (states: string) => (paginate: string | null) =>
    `${tenfastBaseUrl}/v1/hyresvard/hyresobjekt?hyresvard=${tenfastCompanyId}&typ=${typ}${states}&includeAvtal=all&populate=fastighet&limit=${TENFAST_MAX_PAGE_SIZE}&paginate=${paginate}`
  if (!onlyVacant)
    return (await fetchAllPages(objectsUrl(''), recordsSchema)) as ListRecord[]

  const [vacant, terminating] = await Promise.all([
    fetchAllPages(
      objectsUrl('&states=vacant,soon-vacant'),
      recordsSchema
    ) as Promise<ListRecord[]>,
    fetchAllPages(
      (paginate) =>
        `${tenfastBaseUrl}/v1/hyresvard/avtal/search?hyresvard=${tenfastCompanyId}&filter[stage]=terminationScheduled&filter[hyresobjekt][typ]=${typ}&populate=hyresobjekt&paginate=${paginate}`,
      terminatingSchema
    ),
  ])
  const seen = new Set(vacant.map((record) => record.externalId))
  const given = terminating.flatMap(({ hyresobjekt, ...lease }) =>
    (hyresobjekt ?? []).flatMap((object: { externalId: string }) => {
      if (seen.has(object.externalId)) return []
      seen.add(object.externalId)
      return [{ ...object, avtal: [lease] } as ListRecord]
    })
  )
  return [...vacant, ...given]
}

/**
 * Every parking space straight from Tenfast, vacant or not, with when each
 * is vacant (listVacantFrom, the vacant list's rule, next tenants included)
 * and the end and wished move-out of its last lease. Nothing is left out for
 * blocks: a list takes what it needs.
 */
export const getParkingSpaceList = async ({
  onlyVacant = false,
}: ListFetchOptions = {}): Promise<
  AdapterResult<ParkingSpaceListItem[], 'could-not-get-parking-space-list'>
> => {
  try {
    const [records, nextLeases] = await Promise.all([
      fetchListRecords(
        RentalObjectType.ParkingSpace,
        TenfastParkingSpaceListResponseSchema,
        TenfastTerminatingParkingSpaceLeasesResponseSchema,
        onlyVacant
      ),
      fetchNextLeases(RentalObjectType.ParkingSpace),
    ])
    // Already logged; without it a claimed space could be listed as vacant.
    if (!nextLeases.ok)
      return { ok: false, err: 'could-not-get-parking-space-list' }

    return {
      ok: true,
      data: records.map((record) => {
        const leases = record.avtal ?? []
        return {
          rentalObjectCode: record.externalId,
          address: record.postadress ?? '',
          type: record.subType ?? '',
          district: record.stadsdel || record.fastighet?.stadsdel || '',
          states: record.states ?? [],
          category: record.category?.code ?? '',
          estate: record.fastighet?.fastighetsbeteckning ?? '',
          area: record.kvm ?? null,
          vacantFrom: listVacantFrom(
            record.externalId,
            leases,
            nextLeases.data
          ),
          ...getLastLeaseDays(leases),
        }
      }),
    }
  } catch (err) {
    return handleTenfastError(err, 'could-not-get-parking-space-list')
  }
}

export type ApartmentListItem = {
  rentalObjectCode: string
  address: string
  // Tenfast's subType, e.g. "1 rum-och-kokvrå".
  type: string
  // Property designation (fastighetsbeteckning), '' if missing.
  estate: string
  // Living area in square metres (BOA).
  area: number | null
  // Tenfast's category code (e.g. STUD for student apartments), '' if missing.
  category: string
  // First day free for a new lease (yyyy-mm-dd), null if not vacant at all.
  vacantFrom: string | null
  // End (yyyy-mm-dd) of the lease that ends last, also one already ended.
  lastLeaseEnd: string | null
  // The day that lease's tenant asked to move out (yyyy-mm-dd).
  preferredMoveOut: string | null
}

/**
 * Every apartment straight from Tenfast, with when each is vacant
 * (listVacantFrom), like getParkingSpaceList, and the end and wished move-out
 * of its last lease. That end comes from the object's own leases, of which
 * includeAvtal gives only the 10 latest.
 */
export const getApartmentList = async ({
  onlyVacant = false,
}: ListFetchOptions = {}): Promise<
  AdapterResult<ApartmentListItem[], 'could-not-get-apartment-list'>
> => {
  try {
    // Tenfast's type for apartments here is 'bostad': this endpoint answers
    // 400 to RentalObjectType.Apartment ('lägenhet').
    const [records, nextLeases] = await Promise.all([
      fetchListRecords(
        'bostad',
        TenfastApartmentListResponseSchema,
        TenfastTerminatingApartmentLeasesResponseSchema,
        onlyVacant
      ),
      // No type filter: which type the lease search takes for apartments
      // ('lägenhet' or 'bostad') is not known, and leases on other objects
      // only add codes no apartment has.
      fetchNextLeases(),
    ])
    // Already logged; without it a claimed apartment could be listed as vacant.
    if (!nextLeases.ok)
      return { ok: false, err: 'could-not-get-apartment-list' }

    return {
      ok: true,
      data: records.map((record) => {
        const leases = record.avtal ?? []
        return {
          rentalObjectCode: record.externalId,
          address: record.postadress ?? '',
          type: record.subType ?? '',
          estate: record.fastighet?.fastighetsbeteckning ?? '',
          area: record.kvm ?? null,
          category: record.category?.code ?? '',
          vacantFrom: listVacantFrom(
            record.externalId,
            leases,
            nextLeases.data
          ),
          ...getLastLeaseDays(leases),
        }
      }),
    }
  } catch (err) {
    return handleTenfastError(err, 'could-not-get-apartment-list')
  }
}

/**
 * The rental objects of a type that are vacant or soon vacant, each with the
 * leases that decide its vacantFrom (see getVacantFrom), and Tenfast's tags.
 * Objects claimed by a next tenant are left out. Shared by the vacant list
 * and the lists of vacant objects, so both pick the same objects.
 */
const getVacantRentalObjectRecords = async (
  type: RentalObjectType
): Promise<
  AdapterResult<
    {
      records: VacantRentalObjectRecord[]
      tagsById: Map<string, TenfastTag>
    },
    VacantRentalObjectsError
  >
> => {
  type VacantOrSoonVacantResult =
    | { ok: true; records: VacantRentalObjectRecord[] }
    | {
        ok: false
        err:
          | 'could-not-find-rental-object'
          | 'could-not-parse-rental-object'
          | 'get-rental-object-bad-request'
      }

  // This endpoint is slow (multiple seconds) for large portfolios: Tenfast
  // caps every paginated endpoint at 100 records per page regardless of the
  // `limit` requested (tried up to 1000), and pagination is cursor-based so
  // pages must be fetched sequentially, not in parallel. With ~2000+ vacant/
  // soon-vacant parking spaces, that's 20+ sequential round trips just for
  // this loop. No workaround found on our side — raised with Tenfast to ask
  // for a higher page size cap. The three fetches below at least run
  // concurrently with each other rather than one after another.
  const fetchVacantOrSoonVacant =
    async (): Promise<VacantOrSoonVacantResult> => {
      let page = ''
      let allRecords: VacantRentalObjectRecord[] = []
      let totalCount = 0
      let first = true

      do {
        const rentalObjectResponse = await tenfastApi.request({
          method: 'get',
          // includeAvtal must be signed|open|all — Tenfast rejects the legacy `true`.
          // `all` is required here: the claimed-lease filter below has to see
          // unsigned leases too, or an object with a draft or a lease out for
          // signing would wrongly be listed as vacant.
          url: `${tenfastBaseUrl}/v1/hyresvard/hyresobjekt?hyresvard=${tenfastCompanyId}&states=vacant,soon-vacant&typ=${type}&includeAvtal=all&paginate=${page}`,
        })
        if (rentalObjectResponse.status === 400)
          return handleTenfastError(
            rentalObjectResponse.data.error,
            'get-rental-object-bad-request'
          )
        else if (
          rentalObjectResponse.status !== 200 &&
          rentalObjectResponse.status !== 201
        )
          return handleTenfastError(
            {
              error: rentalObjectResponse.data.error,
              status: rentalObjectResponse.status,
            },
            'could-not-find-rental-object'
          )

        const parsedRentalObjectResponse =
          TenfastRentalObjectByRentalObjectCodeResponseSchema.safeParse(
            rentalObjectResponse.data
          )
        if (!parsedRentalObjectResponse.success)
          return handleTenfastError(
            parsedRentalObjectResponse.error,
            'could-not-parse-rental-object'
          )

        if (first) {
          totalCount = parsedRentalObjectResponse.data.totalCount || 0
          first = false
        }
        allRecords = allRecords.concat(parsedRentalObjectResponse.data.records)
        page = parsedRentalObjectResponse.data.next ?? ''
      } while (allRecords.length < totalCount)

      return { ok: true, records: allRecords }
    }

  type TerminatingLeasesResult =
    | { ok: true; leases: TenfastLease[] }
    | { ok: false; err: 'could-not-find-terminating-leases' }

  // Rental objects whose current lease has been given notice (stage
  // terminationScheduled) stay `occupied` in Tenfast until the lease
  // actually ends, so the states query above never returns them. Query
  // those leases directly instead of broadening the states filter to
  // `occupied` — that would mean scanning every occupied rental object in
  // the whole portfolio just to find the small number given notice.
  const fetchTerminatingLeases = async (): Promise<TerminatingLeasesResult> => {
    try {
      const leases = await fetchAllPages(
        (paginate) =>
          `${tenfastBaseUrl}/v1/hyresvard/avtal/search?hyresvard=${tenfastCompanyId}&filter[stage]=terminationScheduled&filter[hyresobjekt][typ]=${type}&populate=hyresobjekt,hyresgaster&paginate=${paginate}`,
        TenfastPaginatedLeaseResponseSchema
      )
      return { ok: true, leases }
    } catch (err) {
      return handleTenfastError(err, 'could-not-find-terminating-leases')
    }
  }

  try {
    const [
      tagsById,
      vacantOrSoonVacantResult,
      terminatingLeasesResult,
      nextLeasesResult,
    ] = await Promise.all([
      getTags(),
      fetchVacantOrSoonVacant(),
      fetchTerminatingLeases(),
      fetchNextLeases(type),
    ])

    if (!vacantOrSoonVacantResult.ok) return vacantOrSoonVacantResult
    if (!terminatingLeasesResult.ok) return terminatingLeasesResult
    if (!nextLeasesResult.ok) return nextLeasesResult
    const { claimedIds, endingLeasesByRentalObjectId } = nextLeasesResult.data

    // Exclude records already claimed by a next tenant. Hidden rather than
    // flagged, as decided with the product owner (AVTAL-215): leasing watches
    // the leases it sends out. The object's own leases are checked as well,
    // so one with a lease we can't read is never offered (isClaimingLease).
    const availableRecords = vacantOrSoonVacantResult.records.filter(
      (record) =>
        !claimedIds.has(record.externalId) &&
        !(record.avtal ?? []).some(isClaimingLease)
    )

    const recordsFromTerminatingLeases = terminatingLeasesResult.leases.flatMap(
      (lease) =>
        (lease.hyresobjekt ?? [])
          .filter((rentalObject) => !claimedIds.has(rentalObject.externalId))
          .map((rentalObject) => ({
            ...rentalObject,
            avtal: [lease],
          }))
    )

    // Guard against the same rental object appearing in both sources (e.g. if
    // Tenfast's own `soon-vacant` state can ever coexist with a
    // terminationScheduled lease) — dedupe by code, keeping the first.
    const seen = new Set<string>()
    const combinedRecords = [
      ...availableRecords,
      ...recordsFromTerminatingLeases,
    ].filter((record) => {
      if (seen.has(record.externalId)) return false
      seen.add(record.externalId)
      return true
    })

    // An upcoming lease that already has an end is added to the object's
    // leases, so vacantFrom is the day after the latest end (AVTAL-517). It
    // may be there already from includeAvtal, which doesn't change the date.
    return {
      ok: true,
      data: {
        records: combinedRecords.map((record) => ({
          ...record,
          avtal: [
            ...(record.avtal ?? []),
            ...(endingLeasesByRentalObjectId.get(record.externalId) ?? []),
          ],
        })),
        tagsById,
      },
    }
  } catch (err: unknown) {
    return handleTenfastError(err, 'could-not-find-rental-object')
  }
}

export const getAvailabilityForVacantRentalObjects = async (
  type: RentalObjectType
): Promise<
  AdapterResult<RentalObjectAvailabilityInfo[] | null, VacantRentalObjectsError>
> => {
  const result = await getVacantRentalObjectRecords(type)
  if (!result.ok) return result

  const { records, tagsById } = result.data
  return {
    ok: true,
    data: records.map((record) =>
      mapTenfastRentalObjectToAvailabilityInfo(false, record, tagsById)
    ),
  }
}

/**
 * The parking spaces vacant on or before the given day (yyyy-mm-dd), with
 * street address and type (Tenfast subType). Picked by lease the same way as
 * the vacant list (getAvailabilityForVacantRentalObjects). Blocks are not in
 * Tenfast: core leaves out spaces with a block without an end, as the vacant
 * list does. A space without a type or address is left out and logged: core
 * could not tell whether its type is excluded (e.g. visitor parking), and
 * Securitas could not find it.
 */
export const getVacantParkingSpaceList = async (
  vacantBy: string
): Promise<
  AdapterResult<leasing.VacantParkingSpaceListItem[], VacantRentalObjectsError>
> => {
  const result = await getVacantRentalObjectRecords(
    RentalObjectType.ParkingSpace
  )
  if (!result.ok) return result

  return {
    ok: true,
    data: result.data.records.flatMap((record) => {
      const vacantFrom = getVacantFrom(record.avtal ?? [])
      if (!vacantFrom) return []

      // getVacantFrom gives UTC midnight, so the ISO date is that day.
      const vacantFromDay = vacantFrom.toISOString().split('T')[0]
      if (vacantFromDay > vacantBy) return []

      const type = record.subType?.trim()
      const address = record.postadress?.trim()
      if (!type || !address) {
        logger.warn(
          {
            rentalObjectCode: record.externalId,
            missing: !type ? 'subType' : 'postadress',
          },
          'getVacantParkingSpaceList: space left out, Tenfast has no type or address'
        )
        return []
      }

      return [
        {
          rentalObjectCode: record.externalId,
          address,
          type,
          vacantFrom: vacantFromDay,
        },
      ]
    }),
  }
}

/**
 * Every lease on a rental object, whatever its stage, read only for what
 * decides whether the object is vacant (see getVacantFrom). Searched rather
 * than included on the rental object, which only carries its 10 latest leases.
 */
export const getLeaseStagesForRentalObject = async (
  rentalObjectCode: string
): Promise<AdapterResult<LeaseStageInfo[], 'could-not-find-leases'>> => {
  try {
    const leases = await fetchAllPages(
      (paginate) =>
        `${tenfastBaseUrl}/v1/hyresvard/avtal/search?hyresvard=${tenfastCompanyId}&filter[hyresobjekt][externalId]=${encodeURIComponent(rentalObjectCode)}&paginate=${paginate ?? ''}`,
      TenfastPaginatedLeaseStagesResponseSchema
    )
    return { ok: true, data: leases }
  } catch (err) {
    return handleTenfastError(err, 'could-not-find-leases')
  }
}

/**
 * A rental object with its signed leases, which vacantFrom is computed from.
 * Goes through batch-get: per Tenfast's API docs only batch-get and the list
 * endpoint take includeAvtal, and the single-object GET has no leases in its
 * schema. At most the 10 latest leases are included.
 */
export const getRentalObjectWithLeases = async (
  rentalObjectCode: string
): Promise<
  AdapterResult<
    TenfastRentalObject | null,
    'could-not-find-rental-object' | 'could-not-parse-rental-object'
  >
> => {
  try {
    const rentalObjectResponse = await tenfastApi.request({
      method: 'post',
      url: `${tenfastBaseUrl}/v1/hyresvard/extras/hyresobjekt/batch-get?hyresvard=${tenfastCompanyId}&includeAvtal=signed`,
      data: { externalIds: [rentalObjectCode] },
    })

    if (
      rentalObjectResponse.status !== 200 &&
      rentalObjectResponse.status !== 201
    )
      return handleTenfastError(
        {
          error: rentalObjectResponse.data.error,
          status: rentalObjectResponse.status,
        },
        'could-not-find-rental-object'
      )

    // Unknown codes are left out of the response rather than answered 404.
    const [rentalObjectData] = rentalObjectResponse.data ?? []
    if (!rentalObjectData) return { ok: true, data: null }

    const parsed = TenfastRentalObjectSchema.safeParse(rentalObjectData)
    if (!parsed.success)
      return handleTenfastError(parsed.error, 'could-not-parse-rental-object')

    return { ok: true, data: parsed.data }
  } catch (err: any) {
    return handleTenfastError(err, 'could-not-find-rental-object')
  }
}

export const getAvailabilityForRentalObject = async (
  rentalObjectCode: string,
  includeVAT: boolean
): Promise<
  AdapterResult<
    RentalObjectAvailabilityInfo,
    | 'could-not-find-rental-object'
    | 'could-not-parse-rental-object'
    | 'could-not-find-leases'
  >
> => {
  const [rentalObjectResult, leasesResult, tagsById] = await Promise.all([
    getRentalObjectWithLeases(rentalObjectCode),
    getLeaseStagesForRentalObject(rentalObjectCode),
    getTags(),
  ])

  if (!rentalObjectResult.ok) {
    return {
      ok: false,
      err: rentalObjectResult.err,
    }
  }
  if (!leasesResult.ok) return leasesResult

  if (!rentalObjectResult.data) {
    return {
      ok: false,
      err: 'could-not-find-rental-object',
    }
  }

  const availability: RentalObjectAvailabilityInfo =
    mapTenfastRentalObjectToAvailabilityInfo(
      includeVAT,
      // Every lease, not just the signed ones batch-get includes: a draft or a
      // lease out for signing claims the object, and batch-get only carries
      // the 10 latest leases.
      { ...rentalObjectResult.data, avtal: leasesResult.data },
      tagsById
    )

  return {
    ok: true,
    data: availability,
  }
}

export const getRentalObjectAvailabilityInfo = async (
  rentalObjectCodes: Array<string>,
  includeVAT: boolean
): Promise<
  AdapterResult<
    Array<RentalObjectAvailabilityInfo>,
    | 'could-not-find-rental-objects'
    | 'could-not-parse-rental-objects'
    | 'get-rental-objects-bad-request'
    | 'unknown'
  >
> => {
  try {
    const tagsById = await getTags()

    const batchSize = 500
    const batches: Array<Array<string>> = []
    for (let i = 0; i < rentalObjectCodes.length; i += batchSize) {
      batches.push(rentalObjectCodes.slice(i, i + batchSize))
    }

    let allParsedRentalObjects: RentalObjectAvailabilityInfo[] = []

    for (const batch of batches) {
      const rentalObjectResponse = await tenfastApi.request({
        method: 'post',
        url: `${tenfastBaseUrl}/v1/hyresvard/extras/hyresobjekt/batch-get?hyresvard=${tenfastCompanyId}&includeAvtal=signed`,
        data: {
          externalIds: batch,
        },
      })

      if (rentalObjectResponse.status === 400)
        return handleTenfastError(
          rentalObjectResponse.data.error,
          'get-rental-objects-bad-request'
        )
      else if (
        rentalObjectResponse.status !== 200 &&
        rentalObjectResponse.status !== 201
      )
        return handleTenfastError(
          {
            error: rentalObjectResponse.data.error,
            status: rentalObjectResponse.status,
          },
          'could-not-find-rental-objects'
        )

      const parsedRentalObjects = rentalObjectResponse.data.map(
        (rentalObjectData: any) => {
          const parsedRentalObject =
            TenfastRentalObjectSchema.safeParse(rentalObjectData)
          if (!parsedRentalObject.success) throw parsedRentalObject.error

          return mapTenfastRentalObjectToAvailabilityInfo(
            includeVAT,
            parsedRentalObject.data,
            tagsById
          )
        }
      )
      allParsedRentalObjects =
        allParsedRentalObjects.concat(parsedRentalObjects)
    }

    return {
      ok: true,
      data: allParsedRentalObjects,
    }
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return handleTenfastError(err, 'could-not-parse-rental-objects')
    }

    return handleTenfastError(err, 'unknown')
  }
}

export const getTenantByContactCode = async (
  contactCode: string
): Promise<
  AdapterResult<
    TenfastTenant | null,
    'could-not-retrieve-tenant' | 'could-not-parse-tenant-response'
  >
> => {
  try {
    const tenantResponse = await tenfastApi.request({
      method: 'get',
      url: `${tenfastBaseUrl}/v1/hyresvard/extras/hyresgaster/${encodeURIComponent(contactCode)}?hyresvard=${tenfastCompanyId}`,
    })

    if (tenantResponse.status === 404) return { ok: true, data: null }

    if (tenantResponse.status !== 200)
      return handleTenfastError(
        {
          error: tenantResponse.data.error,
          status: tenantResponse.status,
        },
        'could-not-retrieve-tenant'
      )

    const parsed = TenfastTenantSchema.safeParse(tenantResponse.data)
    if (!parsed.success)
      return handleTenfastError(parsed.error, 'could-not-parse-tenant-response')

    return { ok: true, data: parsed.data }
  } catch (err: any) {
    return handleTenfastError(err, 'could-not-retrieve-tenant')
  }
}

export const importContact = async (
  contactCode: string
): Promise<
  AdapterResult<
    TenfastTenant,
    | 'tenant-could-not-be-created'
    | 'tenant-could-not-be-parsed'
    | 'import-contact-bad-request'
    | 'unknown'
  >
> => {
  try {
    const response = await tenfastApi.request({
      method: 'post',
      url: `${tenfastBaseUrl}/v1/hyresvard/hyresgaster/import-contact?hyresvard=${tenfastCompanyId}`,
      data: { contactCode },
    })

    if (response.status === 400)
      return handleTenfastError(
        response.data?.error,
        'import-contact-bad-request'
      )

    if (response.status !== 200 && response.status !== 201)
      return handleTenfastError(
        { error: response.data?.error, status: response.status },
        'tenant-could-not-be-created'
      )

    const parsed = TenfastTenantSchema.safeParse(response.data)
    if (!parsed.success)
      return handleTenfastError(parsed.error, 'tenant-could-not-be-parsed')

    return { ok: true, data: parsed.data }
  } catch (err: unknown) {
    return handleTenfastError(err, 'unknown')
  }
}

async function getOrImportContact(
  contactCode: string
): Promise<
  AdapterResult<
    TenfastTenant,
    'could-not-retrieve-tenant' | 'could-not-create-tenant'
  >
> {
  const tenantResponse = await getTenantByContactCode(contactCode)
  if (!tenantResponse.ok) {
    return { ok: false, err: 'could-not-retrieve-tenant' }
  }
  if (tenantResponse.data) {
    return { ok: true, data: tenantResponse.data }
  }

  const importResult = await importContact(contactCode)
  if (!importResult.ok) {
    return { ok: false, err: 'could-not-create-tenant' }
  }
  return { ok: true, data: importResult.data }
}

// Structured log fields for a failed Tenfast call. JSON.stringify drops an
// Error's message and stack, and a raw AxiosError must not be logged.
export const tenfastErrorLogFields = (err: unknown) => {
  if (err instanceof TenfastHttpError) {
    return { status: err.status, error: err.data }
  }
  if (isAxiosError(err)) {
    return {
      status: err.response?.status,
      error: err.response?.data ?? err.message,
      code: err.code,
    }
  }
  if (err instanceof Error) return { err }
  return { error: err }
}

function handleTenfastError<E extends string>(
  errorObj: unknown,
  errorLiteral: E
) {
  logger.error(tenfastErrorLogFields(errorObj), errorLiteral)
  return { ok: false, err: errorLiteral } as const
}

function buildLeaseRequestData(
  tenant: TenfastTenant,
  rentalObject: TenfastRentalObject,
  fromDate: Date,
  includeVAT: boolean,
  articles: TenfastArticle[]
) {
  // When includeVAT is false, rows are passed through exactly as configured
  // on the rental object in Tenfast — deliberately not force-zeroed.
  // Confirmed with product (AVTAL-326, 2026-10): existing VAT on a rental
  // object's own rows must not be stripped just because this particular
  // lease doesn't itself require VAT.
  // includeInContract is read for the rent total only and is not sent back,
  // so Tenfast keeps deciding it for the lease's rows.
  const rentalObjectRows = (rentalObject.hyror ?? []).map(
    ({ includeInContract: _includeInContract, ...row }) => row
  )
  const hyror = includeVAT
    ? applyVatToRentRows(rentalObjectRows, articles)
    : rentalObjectRows

  return {
    hyresgaster: [tenant?._id],
    hyresobjekt: [rentalObject._id],
    avtalsbyggare: true,
    hyror,
    startDate: fromDate.toISOString(),
    aviseringsTyp: NEW_LEASE_NOTIFICATION_TYPE,
    uppsagningstid: '3m',
    aviseringsFrekvens: '1m',
    forskottAvisering: '2v', //specifies how far in advance the rent invoice should be created
    betalningsOffset: '1d', //specifies the due date for the rent in relation to the start date of the rental period
    betalasForskott: true, //specifies whether the rent should be paid in advance or arrears
    vatEnabled: includeVAT,
    method: 'simplesign',
  }
}

export const syncTenant = async (
  contactCode: string
): Promise<
  AdapterResult<
    { updatedCount: number } | null,
    'could-not-update-tenant' | 'unknown'
  >
> => {
  try {
    const response = await tenfastApi.request({
      method: 'post',
      url: `${tenfastBaseUrl}/v1/hyresvard/extras/contacts/${encodeURIComponent(contactCode)}`,
    })

    if (response.status === 404) {
      logger.warn(
        { contactCode },
        'tenfast-adapter.syncTenant: tenant not found in Tenfast, skipping'
      )
      return { ok: true, data: null }
    }

    if (response.status !== 200 && response.status !== 201) {
      return handleTenfastError(
        { error: response.data?.error, status: response.status },
        'could-not-update-tenant'
      )
    }

    const updatedCount =
      typeof response.data?.updatedCount === 'number'
        ? response.data.updatedCount
        : 0
    return { ok: true, data: { updatedCount } }
  } catch (err: unknown) {
    return handleTenfastError(err, 'unknown')
  }
}

export const preliminaryTerminateLease = async (
  leaseId: string,
  contactCode: string,
  lastDebitDate: Date,
  desiredMoveDate: Date,
  reason: string
): Promise<
  AdapterResult<
    PreliminaryTerminationResponse,
    | 'lease-not-found'
    | 'tenant-email-missing'
    | 'termination-not-required'
    | 'termination-failed'
    | 'unknown'
  >
> => {
  try {
    // Get the lease from tenfast using our leaseId (externalId)
    const leaseResponse = await tenfastApi.request({
      method: 'get',
      url: `${tenfastBaseUrl}/v1/hyresvard/extras/avtal/${encodeURIComponent(leaseId)}?hyresvard=${tenfastCompanyId}`,
    })

    if (leaseResponse.status === 404) {
      logger.error({ leaseId }, 'Lease not found in tenfast')
      return { ok: false, err: 'lease-not-found' }
    }

    if (leaseResponse.status !== 200) {
      logger.error(
        { leaseId, status: leaseResponse.status },
        'Failed to retrieve lease from tenfast'
      )
      return { ok: false, err: 'termination-failed' }
    }
    // TODO: Handle error when email is missing in Tenfast, when this is implemented in Tenfast API

    const tenfastLeaseId = leaseResponse.data._id

    // Format dates to YYYY-MM-DD format as required by tenfast API
    const requestData = {
      endDate: toSwedishDay(lastDebitDate),
      cancelledByType: 'hyresgast',
      reason,
      preferredMoveOutDate: toSwedishDay(desiredMoveDate),
    }

    const terminationResponse = await tenfastApi.request({
      method: 'patch',
      url: `${tenfastBaseUrl}/v1/hyresvard/avtal/${tenfastLeaseId}/send-simplesign-termination?hyresvard=${tenfastCompanyId}`,
      data: requestData,
    })

    // Handle success
    if (terminationResponse.status === 200) {
      return { ok: true, data: { message: 'Signerings begäran skickad' } }
    }

    // Handle errors - use shared error mapping logic
    return handleTerminationError(terminationResponse, leaseId)
  } catch (err: any) {
    // Handle Axios errors specifically to get status codes
    if (err.response) {
      return handleTerminationError(err.response, leaseId)
    }

    return handleTenfastError(err, 'termination-failed')
  }

  function handleTerminationError(
    response: { status: number; data: any },
    leaseId: string
  ): AdapterResult<
    PreliminaryTerminationResponse,
    | 'lease-not-found'
    | 'tenant-email-missing'
    | 'termination-not-required'
    | 'termination-failed'
    | 'unknown'
  > {
    const errorMessage = response.data?.error
    if (
      errorMessage ===
      'En eller flera hyresgäster saknar en giltig e-postadress'
    ) {
      logger.error(
        { leaseId, status: response.status, error: response.data },
        'Tenant missing valid email address'
      )
      return { ok: false, err: 'tenant-email-missing' }
    }

    if (
      errorMessage ===
      'Avtalet kommer löpa ut inom uppsägningstiden. Ingen uppsägning krävs.'
    ) {
      logger.info(
        { leaseId, status: response.status },
        'Lease expires within notice period, no termination required'
      )
      return { ok: false, err: 'termination-not-required' }
    }

    const errorMap: Record<
      number,
      {
        err:
          | 'lease-not-found'
          | 'tenant-email-missing'
          | 'termination-failed'
          | 'unknown'
        message: string
      }
    > = {
      400: {
        err: 'termination-failed',
        message: 'Invalid termination request data',
      },
      404: { err: 'lease-not-found', message: 'Lease not found in tenfast' },
      500: {
        err: 'termination-failed',
        message: 'Tenfast server error during termination',
      },
    }

    const error = errorMap[response.status] || {
      err: 'unknown' as const,
      message: 'Unexpected response from tenfast termination endpoint',
    }

    logger.error(
      {
        leaseId,
        status: response.status,
        error: response.data,
      },
      error.message
    )
    return { ok: false, err: error.err }
  }
}
const defaultFilters: GetLeasesFilters = {
  status: [
    'current',
    'upcoming',
    'about-to-end',
    'ended',
    'preliminary-terminated',
    'pending-signature',
    'not-sent',
  ],
}

export async function getLeasesByTenantId(
  tenantId: string,
  filters: GetLeasesFilters = defaultFilters
): Promise<AdapterResult<TenfastLease[], 'unknown'>> {
  try {
    const params = new URLSearchParams({
      hyresgast: tenantId,
      populate: 'hyresobjekt,hyresgaster',
    })

    const leases = await fetchAllPages(
      (cursor) =>
        cursor
          ? `${tenfastBaseUrl}/v1/hyresvard/avtal?${params}&paginate=${cursor}`
          : `${tenfastBaseUrl}/v1/hyresvard/avtal?${params}`,
      TenfastPaginatedLeaseResponseSchema
    )

    return {
      ok: true,
      data: filterByStatus(leases, filters.status),
    }
  } catch (err: any) {
    return handleTenfastError(err, 'unknown')
  }
}

export async function getLeasesByRentalPropertyId(
  rentalPropertyId: string,
  filters: GetLeasesFilters = defaultFilters
): Promise<AdapterResult<TenfastLease[], 'unknown' | SchemaError>> {
  try {
    const res = await tenfastApi.request({
      method: 'get',
      url: `${tenfastBaseUrl}/v1/hyresvard/hyresobjekt/${rentalPropertyId}/avtal?populate=hyresobjekt,hyresgaster`,
    })

    // Not sure we want to fail completely here if parsing fails
    const leases = TenfastLeaseSchema.array().safeParse(res.data)

    if (!leases.success) {
      logger.error(
        { error: JSON.stringify(leases.error, null, 2) },
        'getLeasesByRentalPropertyId: Failed to parse Tenfast response'
      )

      return { ok: false, err: { tag: 'schema-error', error: leases.error } }
    }

    return {
      ok: true,
      data: filterByStatus(leases.data, filters.status),
    }
  } catch (err) {
    logger.error(
      mapHttpError(err),
      'tenfast-adapter.getLeasesByRentalPropertyId'
    )
    return { ok: false, err: 'unknown' }
  }
}

export async function getLeaseByLeaseId(
  leaseId: string
): Promise<AdapterResult<TenfastLease, 'unknown' | 'not-found' | SchemaError>> {
  try {
    const res = await tenfastApi.request({
      url: `${tenfastBaseUrl}/v1/hyresvard/extras/avtal/${encodeURIComponent(leaseId)}?hyresvard=${tenfastCompanyId}&populate=hyresobjekt,hyresgaster`,
      method: 'get',
    })

    if (res.status !== 200) {
      if (res.status === 404) {
        return { ok: false, err: 'not-found' }
      }

      return { ok: false, err: 'unknown' }
    }

    // Not sure we want to fail completely here if parsing fails
    const lease = TenfastLeaseSchema.safeParse(res.data)

    if (!lease.success) {
      logger.error(
        { error: JSON.stringify(lease.error, null, 2) },
        'getLeaseByLeaseId: Failed to parse Tenfast response'
      )

      return { ok: false, err: { tag: 'schema-error', error: lease.error } }
    }

    return {
      ok: true,
      data: lease.data,
    }
  } catch (err) {
    logger.error(mapHttpError(err), 'tenfast-adapter.getLeaseByLeaseId')
    return { ok: false, err: 'unknown' }
  }
}

export const getLeaseByExternalId = async (
  externalId: string
): Promise<
  AdapterResult<TenfastLease, 'unknown' | 'not-found' | SchemaError>
> => {
  try {
    const res = await tenfastApi.request({
      method: 'get',
      url: `${tenfastBaseUrl}/v1/hyresvard/extras/avtal/${encodeURIComponent(externalId)}?hyresvard=${tenfastCompanyId}&populate=hyresgaster,hyresobjekt`,
    })

    if (res.status !== 200) {
      if (res.status === 404) {
        logger.error({ error: mapHttpError(res.data) }, 'Lease not found')

        return { ok: false, err: 'not-found' }
      }

      logger.error({ error: mapHttpError(res.data) }, 'Unknown error')
      return { ok: false, err: 'unknown' }
    }

    const lease = TenfastLeaseSchema.safeParse(res.data)

    if (!lease.success) {
      logger.error(
        { error: JSON.stringify(lease.error, null, 2) },
        'getLeaseByExternalId: Failed to parse Tenfast response'
      )

      return { ok: false, err: { tag: 'schema-error', error: lease.error } }
    }

    return {
      ok: true,
      data: lease.data,
    }
  } catch (err) {
    logger.error(mapHttpError(err), 'tenfast-adapter.getLeaseByExternalId')
    return { ok: false, err: 'unknown' }
  }
}

const hasEnded = (endDate: Date | null | undefined, now: Date) =>
  !!endDate && toSwedishDay(endDate) < toSwedishDay(now)

const isCurrentSubletOf = (
  lease: TenfastLease,
  contactCode: string,
  now: Date
) =>
  lease.andraHandHG?.externalId === contactCode &&
  !hasEnded(lease.andraHandHG.endDate, now) &&
  !hasEnded(lease.endDate, now)

export const getSubletLeases = async (
  contactCode: string,
  filters: GetLeasesFilters = defaultFilters
): Promise<AdapterResult<TenfastLease[], 'unknown' | SchemaError>> => {
  try {
    const res = await tenfastApi.request({
      method: 'get',
      url: `${tenfastBaseUrl}/v1/hyresvard/extras/contacts/${encodeURIComponent(contactCode)}/relations?hyresvard=${tenfastCompanyId}`,
    })

    if (res.status === 404) {
      return { ok: true, data: [] }
    }

    if (res.status !== 200) {
      logger.error(
        { error: mapHttpError(res.data), contactCode },
        'getSubletLeases: Unknown error'
      )
      return { ok: false, err: 'unknown' }
    }

    const relations = TenfastContactRelationsSchema.safeParse(res.data)

    if (!relations.success) {
      logger.error(
        { error: JSON.stringify(relations.error, null, 2) },
        'getSubletLeases: Failed to parse Tenfast response'
      )
      return {
        ok: false,
        err: { tag: 'schema-error', error: relations.error },
      }
    }

    const leaseIds = relations.data.relationsTo.andraHandHyresgast.flatMap(
      ({ avtal }) => (avtal.externalId ? [avtal.externalId] : [])
    )

    const results = await Promise.all(
      leaseIds.map((leaseId) =>
        getLeaseByExternalId(leaseId).then((result) => ({ leaseId, result }))
      )
    )

    const now = new Date()
    const leases: TenfastLease[] = []
    for (const { leaseId, result } of results) {
      if (!result.ok) {
        if (result.err === 'not-found') {
          logger.warn(
            { leaseId, contactCode },
            'getSubletLeases: Sublet lease not found, skipping it'
          )
          continue
        }
        logger.error(
          { error: result.err, leaseId, contactCode },
          'getSubletLeases: Failed to fetch sublet lease'
        )
        return { ok: false, err: 'unknown' }
      }
      if (isCurrentSubletOf(result.data, contactCode, now)) {
        leases.push(result.data)
      }
    }

    return { ok: true, data: filterByStatus(leases, filters.status) }
  } catch (err) {
    logger.error(mapHttpError(err), 'tenfast-adapter.getSubletLeases')
    return { ok: false, err: 'unknown' }
  }
}

// not-found: Tenfast has no such lease. bad-request: Tenfast refused the rows
// (400), which includes a row in rowsToDelete that is no longer on the lease;
// the whole write is then refused. upstream-failed: any other answer, or no
// answer.
export type UpdateLeaseInvoiceRowsError =
  'not-found' | 'bad-request' | 'upstream-failed'

export async function updateLeaseInvoiceRows(params: {
  leaseId: string
  rowsToDelete: string[]
  rowsToAdd: Omit<TenfastInvoiceRow, '_id'>[]
}): Promise<AdapterResult<null, UpdateLeaseInvoiceRowsError>> {
  try {
    const res = await tenfastApi.request({
      method: 'patch',
      url: `${tenfastBaseUrl}/v1/hyresvard/extras/avtal/${encodeURIComponent(params.leaseId)}/rows?hyresvard=${tenfastCompanyId}`,
      data: {
        // TODO: How to handle vatEnabled?
        vatEnabled: true,
        rowsToDelete: params.rowsToDelete,
        rowsToAdd: params.rowsToAdd,
      },
    })

    if (res.status === 200) {
      return { ok: true, data: null }
    }

    if (res.status === 404) {
      logger.warn(
        { leaseId: params.leaseId, status: res.status },
        'tenfast-adapter.updateLeaseInvoiceRows: lease not found'
      )
      return { ok: false, err: 'not-found' }
    }

    const error = new TenfastHttpError(res.status, res.data)
    if (res.status === 400) {
      // Tenfast also answers 400 when a row to delete is already gone, which
      // a write at the same time causes. The caller finds out which it is and
      // logs a real failure.
      logger.warn(
        { leaseId: params.leaseId, ...tenfastErrorLogFields(error) },
        'tenfast-adapter.updateLeaseInvoiceRows: rows refused'
      )
      return { ok: false, err: 'bad-request' }
    }

    logger.error(
      { leaseId: params.leaseId, ...tenfastErrorLogFields(error) },
      'tenfast-adapter.updateLeaseInvoiceRows'
    )
    return { ok: false, err: 'upstream-failed' }
  } catch (err: unknown) {
    logger.error(
      { leaseId: params.leaseId, ...tenfastErrorLogFields(err) },
      'tenfast-adapter.updateLeaseInvoiceRows'
    )
    return { ok: false, err: 'upstream-failed' }
  }
}

// The lease stages getLeasesWithHomeInsurance reads: the only values Tenfast's
// articles endpoint accepts, as any other state gives a 400.
export const HOME_INSURANCE_LEASE_STAGES = [
  'active',
  'upcoming',
  'preTermination',
  'terminationScheduled',
] as const

// articleId is the resolved home insurance article (see
// resolveHomeInsuranceArticleId); null means there is none, so no lease has
// home insurance.
export const getLeasesWithHomeInsurance = async (
  articleId: string | null
): Promise<AdapterResult<TenfastLease[], 'unknown'>> => {
  if (!articleId) return { ok: true, data: [] }
  try {
    logger.info(
      { articleId },
      'Fetching leases with home insurance from Tenfast'
    )
    const params = new URLSearchParams({
      hyresvard: tenfastCompanyId,
      populate: 'hyresgaster,hyresobjekt',
      states: HOME_INSURANCE_LEASE_STAGES.join(','),
    })

    const records = await fetchAllPages(
      (cursor) =>
        cursor
          ? `${tenfastBaseUrl}/v1/hyresvard/extras/avtal/articles/${encodeURIComponent(articleId)}?${params}&paginate=${cursor}`
          : `${tenfastBaseUrl}/v1/hyresvard/extras/avtal/articles/${encodeURIComponent(articleId)}?${params}`,
      TenfastPaginatedLeaseResponseSchema
    )

    return { ok: true, data: records }
  } catch (err: unknown) {
    return handleTenfastError(err, 'unknown')
  }
}

export type TerminateLeaseBody = {
  endDate: Date
  reason: string
  notifyHg: boolean
  supplementaryAgreements: boolean
  handled: boolean
}

export const terminateLease = async (
  leaseId: string,
  body: TerminateLeaseBody
): Promise<
  | AdapterResult<
      {
        action: 'terminated' | 'skipped'
        leaseId: string
        tenfastLeaseId: string
        skipReason?: 'already-terminated' | 'not-required'
      },
      'lease-not-found' | 'terminate-failed' | 'unknown'
    >
  | {
      ok: false
      err: 'end-date-mismatch'
      tenfastEndDate: string | null
      endDate: string
    }
> => {
  const existing = await getLeaseByExternalId(leaseId)
  if (!existing.ok) {
    if (existing.err === 'not-found') {
      return { ok: false, err: 'lease-not-found' }
    }
    return { ok: false, err: 'unknown' }
  }
  const tenfastLeaseId = existing.data._id

  try {
    const endDate = toSwedishDay(body.endDate)
    const tenfastEndDate = existing.data.endDate
      ? toSwedishDay(existing.data.endDate)
      : null

    const skip = (skipReason: 'already-terminated' | 'not-required') => {
      if (tenfastEndDate !== endDate) {
        logger.error(
          { leaseId, tenfastEndDate, endDate, skipReason },
          'Tenfast terminate skipped — lease ends on another date in Tenfast'
        )
        return {
          ok: false,
          err: 'end-date-mismatch',
          tenfastEndDate,
          endDate,
        } as const
      }
      logger.info(
        { leaseId, skipReason },
        'Tenfast terminate skipped — lease already terminated or termination not required'
      )
      return {
        ok: true,
        data: { action: 'skipped', leaseId, tenfastLeaseId, skipReason },
      } as const
    }

    const { cancellation } = existing.data
    if (
      cancellation.requested &&
      !cancellation.cancelled &&
      cancellation.handledAt
    ) {
      return skip('already-terminated')
    }

    const response = await tenfastApi.request({
      method: 'post',
      url: `${tenfastBaseUrl}/v1/hyresvard/avtal/${tenfastLeaseId}/terminate?hyresvard=${tenfastCompanyId}`,
      data: { ...body, endDate },
    })

    if (response.status === 200) {
      return {
        ok: true,
        data: { action: 'terminated', leaseId, tenfastLeaseId },
      }
    }

    const skipReasons: Record<string, 'already-terminated' | 'not-required'> = {
      'Avtalet kan inte sägas upp': 'already-terminated',
      'Avtalet kommer löpa ut inom uppsägningstiden. Ingen uppsägning krävs.':
        'not-required',
    }
    const skipReason =
      response.status === 400 ? skipReasons[response.data?.error] : undefined
    if (skipReason) {
      return skip(skipReason)
    }

    logger.error(
      { status: response.status, error: response.data },
      'tenfast-adapter.terminateLease'
    )
    return { ok: false, err: 'terminate-failed' }
  } catch (err) {
    logger.error({ err }, 'tenfast-adapter.terminateLease')
    return { ok: false, err: 'unknown' }
  }
}

export const voidLease = async (
  leaseId: string
): Promise<
  AdapterResult<
    { action: 'voided'; leaseId: string },
    'lease-not-found' | 'void-failed' | 'unknown'
  >
> => {
  const existing = await getLeaseByExternalId(leaseId)
  if (!existing.ok) {
    if (existing.err === 'not-found') {
      return { ok: false, err: 'lease-not-found' }
    }
    return { ok: false, err: 'unknown' }
  }

  try {
    const response = await tenfastApi.request({
      method: 'patch',
      url: `${tenfastBaseUrl}/v1/hyresvard/avtal/${existing.data._id}/void?hyresvard=${tenfastCompanyId}`,
      data: { reason: 'Synced from xpand' },
    })

    if (response.status === 200) {
      return { ok: true, data: { action: 'voided', leaseId } }
    }

    logger.error(
      { leaseId, status: response.status, error: response.data },
      'tenfast-adapter.voidLease'
    )
    return { ok: false, err: 'void-failed' }
  } catch (err) {
    logger.error({ err }, 'tenfast-adapter.voidLease')
    return { ok: false, err: 'unknown' }
  }
}

// TODO: maybe move to utilities and rework
function mapHttpError(err: unknown): { err: string } {
  if (isAxiosError(err)) {
    return {
      err: JSON.stringify(
        {
          statusCode: err.status,
          statusText: err.response?.statusText,
          data: err.response?.data,
        },
        null,
        2
      ),
    }
  } else {
    return { err: JSON.stringify(err, null, 2) }
  }
}
