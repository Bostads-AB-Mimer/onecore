import { logger } from '@onecore/utilities'
import { decodeTenfastQueryString } from './tenfast-helpers'
import { Contact, leasing, RentalObjectAvailabilityInfo } from '@onecore/types'
import { isAxiosError } from 'axios'
import z from 'zod'

import {
  TenfastTenant,
  TenfastRentalObject,
  TenfastRentalObjectByRentalObjectCodeResponseSchema,
  TenfastTenantSchema,
  PreliminaryTerminationResponse,
  TenfastLease,
  TenfastLeaseSchema,
  TenfastInvoiceRow,
  TenfastRentalObjectSchema,
  TenfastRentalObjectRentRowsSchema,
  TenfastPaginatedLeaseResponseSchema,
  TenfastPaginatedLeaseRentalObjectsResponseSchema,
  TenfastPaginatedLeaseStagesResponseSchema,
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
import { toSwedishDay } from '../../helpers/swedish-day'
import {
  CLAIMING_STAGES,
  getNextLeaseId,
  getVacantFrom,
  isClaimingLease,
  LeaseStageInfo,
  mapTenfastInvoiceRowToRentRow,
  mapTenfastRentalObjectToAvailabilityInfo,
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

// Tenfast's default page size is 100; 500 is the highest it accepts
// (AVTAL-550), confirmed in both test and production.
const TENFAST_PAGE_SIZE = 500

/**
 * Fetches all pages from a paginated Tenfast endpoint.
 *
 * @param buildUrl - Called with the cursor string for subsequent pages, or
 *                   null on the first request (no paginate param). Every
 *                   call site already has a query string, so `&limit=...`
 *                   always lands correctly.
 * @param schema   - Zod schema for the paginated response. Must have
 *                   `records`, `next`, and `totalCount` fields.
 * @returns        - All records across all pages combined, typed as the
 *                   schema's own output type (preserving branded strings etc.)
 * @throws         - TenfastHttpError on non-200/201 responses, ZodError on
 *                   schema parse failures.
 */
const fetchAllPages = async <
  S extends z.ZodType<{
    records: unknown[]
    next: string | null
    totalCount: number
  }>,
>(
  buildUrl: (paginate: string | null) => string,
  schema: S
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
      url: `${buildUrl(next)}&limit=${TENFAST_PAGE_SIZE}`,
    })

    if (response.status !== 200 && response.status !== 201) {
      throw new TenfastHttpError(response.status, response.data)
    }

    const parsed = schema.safeParse(response.data)
    if (!parsed.success) throw parsed.error

    records.push(...parsed.data.records)
    next = parsed.data.next
    totalCount = parsed.data.totalCount
    page++
  }

  return records
}

/**
 * Creates a lease on the rental object and returns its id. The id continues
 * from the highest number among the object's Tenfast leases (voided ones
 * included) and `earlierLeaseIds`, the object's leases in Xpand: leases that
 * ended before the migration exist only there (AVTAL-612).
 */
export const createLease = async (
  contact: Contact,
  rentalObjectCode: string,
  fromDate: Date,
  includeVAT: boolean,
  earlierLeaseIds: string[]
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

  // Not atomic either, like the availability check: two leases created on the
  // object at the same moment get the same id. Whether Tenfast refuses an id
  // it already has, and with what error, is unknown, so a failed create is
  // logged with the id rather than retried with the next one.
  const newLeaseId = getNextLeaseId(rentalObjectCode, [
    ...earlierLeaseIds,
    ...leasesResult.data.flatMap((lease) =>
      lease.externalId ? [lease.externalId] : []
    ),
  ])

  try {
    const createLeaseRequestData = buildLeaseRequestData(
      newLeaseId,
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
    if (leaseResponse.status !== 200 && leaseResponse.status !== 201) {
      logger.error(
        {
          externalId: newLeaseId,
          status: leaseResponse.status,
          error: leaseResponse.data?.error,
        },
        'tenfast-adapter.createLease: Tenfast did not create the lease with this id'
      )
      return {
        ok: false,
        err:
          leaseResponse.status === 400
            ? 'create-lease-bad-request'
            : 'lease-could-not-be-created',
      }
    }

    // Only the id is needed by callers (see leases.ts route docs: response
    // is { LeaseId: string }) — no need to parse the full lease shape, which
    // would require populate=hyresobjekt,hyresgaster on this POST to avoid
    // failing TenfastLeaseSchema's strict hyresgaster parse.
    const leaseId = leaseResponse.data?.externalId
    if (typeof leaseId !== 'string' || !leaseId)
      return handleTenfastError(leaseResponse.data, 'could-not-parse-lease')

    // The lease was created, so its id is returned whichever it is, but an id
    // other than ours means Tenfast numbered it and it can clash with Xpand.
    if (leaseId !== newLeaseId)
      logger.error(
        { sentExternalId: newLeaseId, externalId: leaseId },
        'tenfast-adapter.createLease: Tenfast created the lease with another id than the one sent'
      )

    return { ok: true, data: leaseId }
  } catch (err) {
    // A 5xx reply, a timeout or a network error lands here. Tenfast may still
    // have created the lease, so the id it would have is logged too.
    const responseData = isAxiosError(err) ? err.response?.data : undefined
    logger.error(
      { err, responseData, externalId: newLeaseId },
      'tenfast-adapter.createLease: caught exception'
    )
    return { ok: false, err: 'lease-could-not-be-created' }
  }
}

const TENFAST_REJECTION_TEXT_MAX_LENGTH = 300

/** Why Tenfast refused a request, as text, whatever shape its error body has. */
const tenfastRejectionText = (data: unknown): string => {
  const withError = z.object({ error: z.string() }).safeParse(data)
  const body = z.record(z.string(), z.unknown()).safeParse(data)

  let text = typeof data === 'string' ? data : ''
  if (withError.success) {
    text = withError.data.error
  } else if (body.success) {
    text = Object.entries(body.data)
      .map(([key, value]) => {
        const shown =
          typeof value === 'object' ? JSON.stringify(value) : String(value)
        return `${key}=${shown}`
      })
      .join(', ')
  }

  return text.slice(0, TENFAST_REJECTION_TEXT_MAX_LENGTH) || 'no error body'
}

// Stages of a lease that has ended or is ending. One of these holding the number
// with another start date is an older lease, which can be renamed. In any other
// stage it may be the same lease with its start date moved.
const ENDED_OR_ENDING_STAGES = new Set([
  'terminated',
  'archived',
  'terminationScheduled',
])

/**
 * Creates a Tenfast lease as an externally-signed import — no template, no
 * generated PDF, no rent rows. The lease is linked to a Tenfast rental
 * object and tenant; Tenfast derives rent from the rental object's own
 * configuration. Used by the xpand → Tenfast sync flow on `Undertecknat`
 * cmlog events. The signed PDF from xpand should be attached separately via
 * `POST /v1/hyresvard/avtal/{id}/upload-file`.
 *
 * Fails with `lease-number-taken` when another Tenfast lease holds the lease
 * number, with `lease-start-date-mismatch` when a lease that has neither ended
 * nor is ending has the number but another start date, and with
 * `lease-rejected` when Tenfast refuses the import for any other reason.
 */
export const importLease = async (
  leaseId: string,
  contactCode: string,
  rentalObjectCode: string,
  fromDate: Date
): Promise<
  | AdapterResult<
      { _id: string; hasContractFile: boolean },
      | 'could-not-retrieve-tenant'
      | 'could-not-create-tenant'
      | 'could-not-find-rental-object'
      | 'unknown'
    >
  | { ok: false; err: 'lease-rejected'; status: number; tenfastError: string }
  | {
      ok: false
      err: 'lease-number-taken' | 'lease-start-date-mismatch'
      detail: string
    }
> => {
  // Idempotency guard: a retry (e.g. after a network error on a previous
  // attempt that Tenfast actually committed) must not import the same lease
  // twice. Tenfast's import endpoint doesn't reject/upsert cleanly on a
  // repeat externalId — it appends to hyror instead of replacing it, so a
  // second call produces duplicate rent rows on the same avtal. Mirrors the
  // same check already used by terminateLease/voidLease.
  const existing = await getLeaseByExternalId(leaseId)
  if (existing.ok) {
    // A voided lease is never this one, even on the same start day: Xpand
    // reuses the number of a voided contract.
    if (existing.data.stage === 'voided') {
      return {
        ok: false,
        err: 'lease-number-taken',
        detail: `${leaseId} is held by a voided lease in Tenfast`,
      }
    }
    // Another start date means the lease cannot be taken as already imported.
    const tenfastStart = toSwedishDay(existing.data.startDate)
    const xpandStart = toSwedishDay(fromDate)
    if (tenfastStart !== xpandStart) {
      return {
        ok: false,
        err: ENDED_OR_ENDING_STAGES.has(existing.data.stage)
          ? 'lease-number-taken'
          : 'lease-start-date-mismatch',
        detail: `${leaseId} in Tenfast is ${existing.data.stage} from ${tenfastStart}, Xpand starts ${xpandStart}`,
      }
    }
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
      forskottAvisering: '12d',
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

    // The caller logs the failure as an error; this keeps Tenfast's raw body.
    logger.warn(
      { leaseId, status: response.status, error: response.data },
      'tenfast-adapter.importLease: Tenfast refused the import'
    )

    // The lookup by external id above found nothing, but the number can still
    // be held, so search all the object's leases for it.
    const leases = await getLeaseStagesForRentalObject(rentalObjectCode)
    const holder = leases.ok
      ? leases.data.find((lease) => lease.externalId?.trim() === leaseId.trim())
      : undefined
    if (holder) {
      return {
        ok: false,
        err: 'lease-number-taken',
        detail: `${leaseId} is held by a ${holder.stage ?? 'stage-less'} lease in Tenfast`,
      }
    }

    return {
      ok: false,
      err: 'lease-rejected',
      status: response.status,
      tenfastError: tenfastRejectionText(response.data),
    }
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
export async function getAllLeases(): Promise<
  AdapterResult<TenfastLease[], 'unknown'>
> {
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
// included — see applyVatToRentRows below.
// Unlike getTags (where an empty fallback on failure only degrades display
// info), a silently-empty article list here would make createLease build a
// lease with vatEnabled:true but no row actually switched to its VAT
// article — wrong and undetectable by the caller. So failures are
// re-thrown rather than swallowed; the caller (createLease) decides how to
// handle them.
const getArticles = (): Promise<TenfastArticle[]> => {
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

export const getAvailabilityForVacantRentalObjects = async (
  type: RentalObjectType
): Promise<
  AdapterResult<
    RentalObjectAvailabilityInfo[] | null,
    | 'could-not-find-rental-object'
    | 'could-not-parse-rental-object'
    | 'get-rental-object-bad-request'
    | 'could-not-find-terminating-leases'
    | 'could-not-find-claimed-leases'
  >
> => {
  type VacantOrSoonVacantResult =
    | { ok: true; records: any[] }
    | {
        ok: false
        err:
          | 'could-not-find-rental-object'
          | 'could-not-parse-rental-object'
          | 'get-rental-object-bad-request'
      }

  // Pagination is cursor-based, so pages must be fetched sequentially, not
  // in parallel. Tenfast's default page size is 100; 500 is the highest it
  // accepts (AVTAL-550, confirmed in both test and production), cutting the
  // ~20+ sequential round trips this loop needed for ~2000+ vacant/
  // soon-vacant parking spaces down to a handful. The three fetches below
  // also run concurrently with each other rather than one after another.
  const fetchVacantOrSoonVacant =
    async (): Promise<VacantOrSoonVacantResult> => {
      let page = ''
      let allRecords: any[] = []
      let totalCount = 0
      let first = true

      do {
        const rentalObjectResponse = await tenfastApi.request({
          method: 'get',
          // includeAvtal must be signed|open|all — Tenfast rejects the legacy `true`.
          // `all` is required here: the claimed-lease filter below has to see
          // unsigned leases too, or an object with a draft or a lease out for
          // signing would wrongly be listed as vacant.
          url: `${tenfastBaseUrl}/v1/hyresvard/hyresobjekt?hyresvard=${tenfastCompanyId}&states=vacant,soon-vacant&typ=${type}&includeAvtal=all&limit=${TENFAST_PAGE_SIZE}&paginate=${page}`,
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

  type NextLeasesResult =
    | {
        ok: true
        claimedIds: Set<string>
        endingLeasesByRentalObjectId: Map<string, LeaseStageInfo[]>
      }
    | { ok: false; err: 'could-not-find-claimed-leases' }

  // The leases a next tenant has for a rental object (CLAIMING_STAGES: signed
  // and upcoming, or still a draft or out for signing), split in two. Those
  // that claim the object (isClaimingLease) give the objects which must not be
  // published as available. An upcoming lease that already has an end doesn't
  // claim the object but moves its vacantFrom, so those are kept per object.
  // Searched for directly rather than read from each object's own leases: a
  // terminationScheduled lease's record has no visibility into other leases on
  // the object, and includeAvtal only returns an object's 10 latest. Tenfast's
  // `reserved` state isn't used: it isn't always recomputed when a lease
  // changes, and voided leases count as reserved (both confirmed by Tenfast as
  // bugs, 2026-11).
  // filter[stage] takes a comma-separated list.
  const fetchNextLeases = async (): Promise<NextLeasesResult> => {
    try {
      const leases = await fetchAllPages(
        (paginate) =>
          `${tenfastBaseUrl}/v1/hyresvard/avtal/search?hyresvard=${tenfastCompanyId}&filter[stage]=${CLAIMING_STAGES.join(',')}&filter[hyresobjekt][typ]=${type}&populate=hyresobjekt&paginate=${paginate}`,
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
      return { ok: true, claimedIds, endingLeasesByRentalObjectId }
    } catch (err) {
      return handleTenfastError(err, 'could-not-find-claimed-leases')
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
      fetchNextLeases(),
    ])

    if (!vacantOrSoonVacantResult.ok) return vacantOrSoonVacantResult
    if (!terminatingLeasesResult.ok) return terminatingLeasesResult
    if (!nextLeasesResult.ok) return nextLeasesResult
    const { claimedIds, endingLeasesByRentalObjectId } = nextLeasesResult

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
      data: combinedRecords.map((record) =>
        mapTenfastRentalObjectToAvailabilityInfo(
          false,
          {
            ...record,
            avtal: [
              ...(record.avtal ?? []),
              ...(endingLeasesByRentalObjectId.get(record.externalId) ?? []),
            ],
          },
          tagsById
        )
      ),
    }
  } catch (err: any) {
    return handleTenfastError(err, 'could-not-find-rental-object')
  }
}

/**
 * Every lease on a rental object, whatever its stage, read only for what
 * decides whether the object is vacant (see getVacantFrom) and, in
 * importLease, which lease holds a lease number. Searched rather than included
 * on the rental object, which only carries its 10 latest leases.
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
    // rental-object-not-found: Tenfast answered but doesn't have the object.
    // The other errors mean the lookup itself failed.
    | 'rental-object-not-found'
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
      err: 'rental-object-not-found',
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

/**
 * The rent rows of up to 500 rental objects, in one batch-get call. Codes
 * Tenfast doesn't have are left out of the result. The article catalog is
 * fetched alongside to give each row its article code; if it can't be
 * fetched the call fails rather than return rows without codes.
 */
export const getRentRowsByRentalObjectCodes = async (
  rentalObjectCodes: string[]
): Promise<
  AdapterResult<
    leasing.v1.RentalObjectRentRows[],
    // Tenfast could not be reached, timed out or answered 5xx: worth retrying.
    | 'could-not-find-rental-objects'
    // Tenfast answered 4xx, such as a refused payload or api token: retrying
    // won't help.
    | 'rent-rows-request-rejected'
    | 'could-not-parse-rental-objects'
    | 'could-not-fetch-articles'
  >
> => {
  try {
    const [rentalObjectResponse, articles] = await Promise.all([
      tenfastApi.request({
        method: 'post',
        url: `${tenfastBaseUrl}/v1/hyresvard/extras/hyresobjekt/batch-get?hyresvard=${tenfastCompanyId}`,
        data: { externalIds: rentalObjectCodes },
      }),
      getArticles().catch((err: unknown) => {
        logger.error(
          tenfastErrorLogFields(err),
          'tenfast-adapter.getRentRowsByRentalObjectCodes: failed to fetch article catalog'
        )
        return null
      }),
    ])

    if (
      rentalObjectResponse.status !== 200 &&
      rentalObjectResponse.status !== 201
    )
      return handleTenfastError(
        {
          error: rentalObjectResponse.data?.error,
          status: rentalObjectResponse.status,
        },
        rentalObjectResponse.status >= 400 && rentalObjectResponse.status < 500
          ? 'rent-rows-request-rejected'
          : 'could-not-find-rental-objects'
      )

    if (!articles) return { ok: false, err: 'could-not-fetch-articles' }

    const parsed = z
      .array(TenfastRentalObjectRentRowsSchema)
      .safeParse(rentalObjectResponse.data)
    if (!parsed.success)
      return handleTenfastError(parsed.error, 'could-not-parse-rental-objects')

    const articleCodeById = new Map(
      articles.map((article) => [article._id, article.code])
    )

    // An article missing from the catalog gives the row a null code. Logged
    // once per call so a null code in the integration's data can be traced;
    // the catalog is cached for 5 minutes, so a new article can be missing.
    const unknownArticleIds = new Set(
      parsed.data.flatMap((rentalObject) =>
        (rentalObject.hyror ?? [])
          .map((row) => row.article)
          .filter(
            (article): article is string =>
              !!article && !articleCodeById.has(article)
          )
      )
    )
    if (unknownArticleIds.size > 0)
      logger.warn(
        { unknownArticleIds: [...unknownArticleIds] },
        'tenfast-adapter.getRentRowsByRentalObjectCodes: rent rows with an article not in the catalog get a null code'
      )

    // Validated against the shared schema here, so a row core can't read
    // (such as a date that isn't a day) fails in the service that read it.
    const rentRows = z.array(leasing.v1.RentalObjectRentRowsSchema).safeParse(
      parsed.data.map((rentalObject) => ({
        rentalObjectCode: rentalObject.externalId,
        rows: (rentalObject.hyror ?? []).map((row) =>
          mapTenfastInvoiceRowToRentRow(row, articleCodeById)
        ),
      }))
    )
    if (!rentRows.success)
      return handleTenfastError(
        rentRows.error,
        'could-not-parse-rental-objects'
      )

    return { ok: true, data: rentRows.data }
  } catch (err: unknown) {
    // A network error or timeout: Tenfast's answer is unknown.
    return handleTenfastError(err, 'could-not-find-rental-objects')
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
  externalId: string,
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
    // `<rental object code>/NN`. Tenfast uses it as the lease number instead
    // of numbering the lease itself (confirmed by Tenfast on AVTAL-612).
    externalId,
    hyresgaster: [tenant?._id],
    hyresobjekt: [rentalObject._id],
    avtalsbyggare: true,
    hyror,
    startDate: fromDate.toISOString(),
    aviseringsTyp: NEW_LEASE_NOTIFICATION_TYPE,
    uppsagningstid: '3m',
    aviseringsFrekvens: '1m',
    forskottAvisering: '12d', //specifies how far in advance the rent invoice should be created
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

export async function updateLeaseInvoiceRows(params: {
  leaseId: string
  rowsToDelete: string[]
  rowsToAdd: Omit<TenfastInvoiceRow, '_id'>[]
}): Promise<AdapterResult<null, 'unknown'>> {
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
    } else {
      throw { status: res.status, data: res.data }
    }
  } catch (err) {
    logger.error(mapHttpError(err), 'tenfast-adapter.updateLeaseInvoiceRows')
    return { ok: false, err: 'unknown' }
  }
}

export const getLeasesWithHomeInsurance = async (): Promise<
  AdapterResult<TenfastLease[], 'unknown'>
> => {
  try {
    const articleId = config.tenfast.leaseRentRows.homeInsurance.articleId
    logger.info(
      { articleId },
      'Fetching leases with home insurance from Tenfast'
    )
    const params = new URLSearchParams({
      hyresvard: tenfastCompanyId,
      populate: 'hyresgaster,hyresobjekt',
      // The only values this endpoint accepts; any other state gives a 400.
      states: 'active,upcoming,preTermination,terminationScheduled',
    })

    const records = await fetchAllPages(
      (cursor) =>
        cursor
          ? `${tenfastBaseUrl}/v1/hyresvard/extras/avtal/articles/${encodeURIComponent(articleId)}?${params}&paginate=${cursor}`
          : `${tenfastBaseUrl}/v1/hyresvard/extras/avtal/articles/${encodeURIComponent(articleId)}?${params}`,
      TenfastPaginatedLeaseResponseSchema
    )

    return { ok: true, data: records }
  } catch (err: any) {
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
