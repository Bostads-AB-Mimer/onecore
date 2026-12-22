import {
  loggedAxios as axios,
  logger,
  PaginatedResponse,
} from '@onecore/utilities'
import { AxiosError } from 'axios'
import {
  ConsumerReport,
  Contact,
  LeaseType,
  WaitingListType,
  Tenant,
  leasing,
  Lease,
  IdentityCheckContact,
} from '@onecore/types'
import { z } from 'zod'

import { AdapterResult } from './../types'
import {
  RentalObjectTypeChangesSchema,
  SyncRentalObjectTypeResponseSchema,
  type LeaseChange,
  type RentalObjectTypeChanges,
  type SyncRentalObjectTypeRequest,
  type SyncRentalObjectTypeResponse,
} from '@onecore/types'
import config from '../../common/config'
import { errorLogFields } from '../../utils/error-log'

//todo: move to global config or handle error statuses in middleware
// Accept 2xx–4xx as resolved responses so adapters can inspect the status code directly.
// 5xx falls outside this range and causes axios to throw, landing in catch blocks as 'unknown'.
axios.defaults.validateStatus = function (status) {
  return status >= 200 && status < 500
}

const tenantsLeasesServiceUrl = config.tenantsLeasesService.url

interface GetLeasesOptions {
  includeUpcomingLeases: boolean
  includeTerminatedLeases: boolean
  includeContacts: boolean
  includeRentInfo?: boolean // defaults to true
  includeNonTenantLeases?: boolean
  includeNonTenantContacts?: boolean
}

const getLease = async (
  leaseId: string,
  includeContacts: string | string[] | undefined
): Promise<Lease> => {
  const leaseResponse = await axios.get(
    tenantsLeasesServiceUrl +
      '/leases/' +
      encodeURIComponent(leaseId) +
      (includeContacts ? '?includeContacts=true' : '')
  )

  return leaseResponse.data.content
}

const getLeases = async (
  leaseIds: string[],
  includeContacts: string | string[] | undefined
) => {
  const uniqueIds = [...new Set(leaseIds)]

  const leaseResults = await Promise.allSettled(
    uniqueIds.map((id) => getLease(id, includeContacts))
  )

  const leases = leaseResults
    .filter((result) => result.status === 'fulfilled')
    .map((result) => result.value)
    .filter((lease): lease is Lease => lease != null)

  return Object.fromEntries(leases.map((lease) => [lease.leaseId, lease]))
}

const getLeasesForPnr = async (
  nationalRegistrationNumber: string,
  options: GetLeasesOptions
): Promise<Lease[]> => {
  const queryParams = new URLSearchParams({
    includeUpcomingLeases: options.includeUpcomingLeases.toString(),
    includeTerminatedLeases: options.includeTerminatedLeases.toString(),
    includeContacts: options.includeContacts.toString(),
    ...(options.includeNonTenantLeases && {
      includeNonTenantLeases: options.includeNonTenantLeases.toString(),
    }),
    ...(options.includeNonTenantContacts && {
      includeNonTenantContacts: options.includeNonTenantContacts.toString(),
    }),
  })

  const leasesResponse = await axios.get(
    `${tenantsLeasesServiceUrl}/leases/for/nationalRegistrationNumber/${nationalRegistrationNumber}?${queryParams.toString()}`
  )

  return leasesResponse.data.content
}

const getLeasesForContactCode = async (
  contactCode: string,
  options: GetLeasesOptions
): Promise<Lease[]> => {
  const queryParams = new URLSearchParams({
    includeUpcomingLeases: options.includeUpcomingLeases.toString(),
    includeTerminatedLeases: options.includeTerminatedLeases.toString(),
    includeContacts: options.includeContacts.toString(),
    ...(options.includeNonTenantLeases && {
      includeNonTenantLeases: options.includeNonTenantLeases.toString(),
    }),
    ...(options.includeNonTenantContacts && {
      includeNonTenantContacts: options.includeNonTenantContacts.toString(),
    }),
  })

  const leasesResponse = await axios.get(
    `${tenantsLeasesServiceUrl}/leases/by-contact-code/${contactCode}?${queryParams.toString()}`
  )

  return leasesResponse.data.content
}

const getLeasesForPropertyId = async (
  propertyId: string,
  options: GetLeasesOptions
): Promise<Lease[]> => {
  const queryParams = new URLSearchParams({
    includeUpcomingLeases: options.includeUpcomingLeases.toString(),
    includeTerminatedLeases: options.includeTerminatedLeases.toString(),
    includeContacts: options.includeContacts.toString(),
    includeRentInfo: (options.includeRentInfo !== false).toString(),
    ...(options.includeNonTenantContacts && {
      includeNonTenantContacts: options.includeNonTenantContacts.toString(),
    }),
  })
  // Explicit validateStatus: the process-wide default (<500) would let other
  // 4xx through with no content, which callers would read as "no leases".
  const leasesResponse = await axios.get(
    `${tenantsLeasesServiceUrl}/leases/by-rental-object-code/${propertyId}?${queryParams.toString()}`,
    { validateStatus: (status) => status === 200 || status === 404 }
  )

  // Leasing answers 404 for a rental object it has no leases for.
  if (leasesResponse.status === 404) {
    return []
  }

  return leasesResponse.data.content
}

const getLeasesBatch = async (leaseIds: string[]): Promise<Lease[]> => {
  const pageSize = 500
  let allLeases: Lease[] = []

  for (let i = 0; i < leaseIds.length; i += pageSize) {
    const batch = leaseIds.slice(i, i + pageSize)
    const response = await axios.post(
      `${tenantsLeasesServiceUrl}/leases/batch`,
      { leaseIds: batch }
    )

    allLeases = allLeases.concat(response.data.content)
  }

  return allLeases
}

const getParkingSpaceTypes = async (): Promise<
  { code: string; caption: string }[]
> => {
  const response = await axios.get(
    `${tenantsLeasesServiceUrl}/leases/parking-space-types`
  )
  return response.data.content
}

const getContactForPnr = async (
  nationalRegistrationNumber: string
): Promise<Contact> => {
  const contactResponse = await axios.get(
    tenantsLeasesServiceUrl +
      '/contacts/by-national-registration-number/' +
      nationalRegistrationNumber
  )

  return contactResponse.data.content
}

const getContactsDataBySearchQuery = async (
  q: string,
  contactType?: 'company' | 'person'
): Promise<
  AdapterResult<leasing.v1.ContactSearchHit[], 'invalid-request' | 'unknown'>
> => {
  try {
    const response = await axios.get<unknown>(
      `${tenantsLeasesServiceUrl}/contacts/search`,
      {
        params: { q, contactType },
        // Answer every status here instead of relying on the process-wide
        // validateStatus that this adapter sets.
        validateStatus: () => true,
      }
    )

    if (response.status === 200) {
      const { content } = z
        .object({ content: z.array(leasing.v1.ContactSearchHitSchema) })
        .parse(response.data)
      return { ok: true, data: content }
    }

    if (response.status === 400) {
      // Leasing rejected the query (e.g. a bad contactType) and says why.
      const body = z.object({ reason: z.string() }).safeParse(response.data)
      logger.warn(
        { status: response.status, error: response.data },
        'leasingAdapter.getContactsDataBySearchQuery.invalidRequest'
      )
      return {
        ok: false,
        err: 'invalid-request',
        statusCode: 400,
        detail: body.success ? body.data.reason : undefined,
      }
    }

    logger.error(
      { status: response.status, error: response.data },
      'leasingAdapter.getContactsDataBySearchQuery'
    )
    return { ok: false, err: 'unknown' }
  } catch (err: unknown) {
    logger.error(
      errorLogFields(err),
      'leasingAdapter.getContactsDataBySearchQuery'
    )
    return { ok: false, err: 'unknown' }
  }
}

const getContactsForIdentityCheck = async (
  page: number,
  limit: number
): Promise<
  AdapterResult<PaginatedResponse<IdentityCheckContact>, 'unknown'>
> => {
  try {
    const response = await axios.get<PaginatedResponse<IdentityCheckContact>>(
      `${tenantsLeasesServiceUrl}/contacts/for-identity-check`,
      { params: { page, limit } }
    )

    if (response.status === 200) {
      return { ok: true, data: response.data }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, 'leasing-adapter.getContactsForIdentityCheck')
    return { ok: false, err: 'unknown' }
  }
}

const getContacts = async (contactCodes: string[]): Promise<Contact[]> => {
  const pageSize = 500
  let allContacts: Contact[] = []

  for (let i = 0; i < contactCodes.length; i += pageSize) {
    const batch = contactCodes.slice(i, i + pageSize)
    const response = await axios.post(
      `${tenantsLeasesServiceUrl}/contacts/batch`,
      { contactCodes: batch }
    )

    allContacts = allContacts.concat(response.data.content)
  }

  return allContacts
}

const getContactByContactCode = async (
  contactCode: string
): Promise<AdapterResult<Contact, 'not-found' | 'unknown'>> => {
  try {
    const res = await axios.get<{ content: Contact }>(
      `${tenantsLeasesServiceUrl}/contacts/${contactCode}`
    )

    if (!res.data.content) return { ok: false, err: 'not-found' }

    return { ok: true, data: res.data.content }
  } catch (err) {
    logger.error({ err }, 'leasing-adapter.getContactByContactCode')
    return { ok: false, err: 'unknown' }
  }
}

const getContactCommentsByContactCode = async (
  contactCode: string,
  commentType?: string
): Promise<
  AdapterResult<
    z.infer<typeof leasing.v1.GetContactCommentsResponseSchema>,
    'contact-not-found' | 'unknown'
  >
> => {
  try {
    const params = commentType ? { commentType } : undefined
    const res = await axios.get<{
      content: z.infer<typeof leasing.v1.GetContactCommentsResponseSchema>
    }>(`${tenantsLeasesServiceUrl}/contacts/${contactCode}/comments`, {
      params,
    })

    if (res.status === 404) {
      return { ok: false, err: 'contact-not-found' }
    }

    if (res.status === 200) {
      return { ok: true, data: res.data.content }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, 'leasing-adapter.getContactCommentsByContactCode')
    return { ok: false, err: 'unknown' }
  }
}

const createContactComment = async (
  contactCode: string,
  params: z.infer<typeof leasing.v1.CreateContactCommentRequestSchema>
): Promise<
  AdapterResult<
    z.infer<typeof leasing.v1.ContactCommentSchema>,
    'contact-not-found' | 'unknown'
  >
> => {
  try {
    const res = await axios.post<{
      content: z.infer<typeof leasing.v1.ContactCommentSchema>
    }>(`${tenantsLeasesServiceUrl}/contacts/${contactCode}/comments`, params)

    if (res.status === 404) {
      return { ok: false, err: 'contact-not-found' }
    }

    if (res.status === 200 || res.status === 201) {
      return {
        ok: true,
        data: res.data.content,
        statusCode: res.status,
      }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, 'leasing-adapter.createContactComment')
    return { ok: false, err: 'unknown' }
  }
}

const getTenantByContactCode = async (
  contactCode: string
): Promise<
  AdapterResult<
    Tenant,
    | 'unknown'
    | 'no-valid-housing-contract'
    | 'contact-not-found'
    | 'contact-not-tenant'
  >
> => {
  try {
    const res = await axios.get(
      `${tenantsLeasesServiceUrl}/contacts/${contactCode}/tenant`
    )

    if (res.status === 404) {
      // Expected outcome when the contact is not a tenant — not an error.
      // Leasing distinguishes the cause via the `type` field in the body.
      if (res.data?.type === 'contact-not-found') {
        return { ok: false, err: 'contact-not-found' }
      }
      if (res.data?.type === 'no-valid-housing-contract') {
        return { ok: false, err: 'no-valid-housing-contract' }
      }
      // 'contact-not-tenant', 'contact-leases-not-found' and
      // 'tenfast-tenant-not-found' (no tenant in Tenfast, e.g. a former
      // tenant) all mean the contact has no tenancy.
      if (
        res.data?.type === 'contact-not-tenant' ||
        res.data?.type === 'contact-leases-not-found' ||
        res.data?.type === 'tenfast-tenant-not-found'
      ) {
        return { ok: false, err: 'contact-not-tenant' }
      }
      // A 404 without a recognized leasing error type is not a business
      // outcome — e.g. a proxy/gateway 404 or a misrouted service URL.
      logger.error(
        { status: res.status },
        'leasing-adapter.getTenantByContactCode: unrecognized 404 response'
      )
      return { ok: false, err: 'unknown' }
    }

    if (!res.data.content) {
      return { ok: false, err: 'unknown' }
    }

    return { ok: true, data: res.data.content }
  } catch (err) {
    logger.error({ err }, 'leasing-adapter.getTenantByContactCode')

    if (err instanceof AxiosError) {
      return { ok: false, err: err.response?.data?.type }
    }
    return { ok: false, err: 'unknown' }
  }
}

const getContactByPhoneNumber = async (
  phoneNumber: string
): Promise<Contact | undefined> => {
  try {
    const contactResponse = await axios.get(
      tenantsLeasesServiceUrl + '/contacts/by-phone-number/' + phoneNumber
    )
    return contactResponse.data.content
  } catch {
    return undefined
  }
}

const getCreditInformation = async (
  nationalRegistrationNumber: string
): Promise<ConsumerReport> => {
  const informationResponse = await axios.get(
    tenantsLeasesServiceUrl +
      '/cas/getConsumerReport/' +
      nationalRegistrationNumber
  )
  return informationResponse.data.content
}

const addApplicantToWaitingList = async (
  contactCode: string,
  waitingListType: WaitingListType
) => {
  return await axios.post(
    tenantsLeasesServiceUrl + `/contacts/${contactCode}/waitingLists`,
    { waitingListType }
  )
}

const resetWaitingList = async (
  contactCode: string,
  waitingListType: WaitingListType
): Promise<AdapterResult<undefined, 'not-in-waiting-list' | 'unknown'>> => {
  try {
    const res = await axios.post(
      tenantsLeasesServiceUrl + `/contacts/${contactCode}/waitingLists/reset`,
      { waitingListType }
    )

    if (res.status == 200) return { ok: true, data: undefined }
    else if (res.status == 404) return { ok: false, err: 'not-in-waiting-list' }

    return { ok: false, err: 'unknown' }
  } catch (error: unknown) {
    logger.error(
      error,
      'Error resetting waiting list for applicant ' + contactCode
    )
    return { ok: false, err: 'unknown' }
  }
}

export type GetApplicationProfileResponseData = z.infer<
  typeof leasing.v1.GetApplicationProfileResponseDataSchema
>

async function getApplicationProfileByContactCode(
  contactCode: string
): Promise<
  AdapterResult<GetApplicationProfileResponseData, 'unknown' | 'not-found'>
> {
  try {
    const response = await axios.get<{
      content: GetApplicationProfileResponseData
    }>(`${tenantsLeasesServiceUrl}/contacts/${contactCode}/application-profile`)

    if (response.status === 200) {
      return { ok: true, data: response.data.content }
    }

    if (response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error(err, 'Error getting application profile by contact code:')
    return { ok: false, err: 'unknown' }
  }
}

type CreateOrUpdateApplicationProfileResponseData = z.infer<
  typeof leasing.v1.CreateOrUpdateApplicationProfileResponseDataSchema
>

export type CreateOrUpdateApplicationProfileRequestParams = z.infer<
  typeof leasing.v1.CreateOrUpdateApplicationProfileRequestParamsSchema
>

async function createOrUpdateApplicationProfileByContactCode(
  contactCode: string,
  params: CreateOrUpdateApplicationProfileRequestParams
): Promise<
  AdapterResult<
    CreateOrUpdateApplicationProfileResponseData,
    'bad-params' | 'unknown'
  >
> {
  try {
    const response = await axios.post<{
      content: CreateOrUpdateApplicationProfileResponseData
    }>(
      `${tenantsLeasesServiceUrl}/contacts/${contactCode}/application-profile`,
      params
    )

    if (response.status === 200 || response.status === 201) {
      return {
        ok: true,
        data: response.data.content,
        statusCode: response.status,
      }
    }

    if (response.status === 400) {
      return { ok: false, err: 'bad-params' }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error(
      err,
      `Error create or updating application profile by contact code: ${contactCode}`
    )
    return { ok: false, err: 'unknown' }
  }
}

export type PreliminaryTerminateLeaseRequestParams = z.infer<
  typeof leasing.v1.PreliminaryTerminateLeaseRequestSchema
>

export type PreliminaryTerminateLeaseResponseData = z.infer<
  typeof leasing.v1.PreliminaryTerminateLeaseResponseSchema
>

const preliminaryTerminateLease = async (
  leaseId: string,
  params: PreliminaryTerminateLeaseRequestParams
): Promise<
  AdapterResult<
    PreliminaryTerminateLeaseResponseData,
    | 'lease-not-found'
    | 'tenant-email-missing'
    | 'termination-not-required'
    | 'termination-failed'
    | 'unknown'
  >
> => {
  try {
    const response = await axios.post(
      `${tenantsLeasesServiceUrl}/leases/${encodeURIComponent(leaseId)}/preliminary-termination`,
      params
    )

    if (response.status === 200) {
      return { ok: true, data: response.data.content }
    }

    const errorType = response.data?.error

    if (response.status === 404) {
      return {
        ok: false,
        err: 'lease-not-found',
      }
    }

    if (response.status === 400 && errorType === 'tenant-email-missing') {
      return {
        ok: false,
        err: 'tenant-email-missing',
      }
    }

    if (response.status === 400 && errorType === 'termination-not-required') {
      return {
        ok: false,
        err: 'termination-not-required',
      }
    }

    logger.error(
      { status: response.status },
      'Failed to preliminary terminate lease'
    )
    return { ok: false, err: 'termination-failed' }
  } catch (err) {
    if (err instanceof AxiosError && err.response) {
      const errorType = err.response.data?.error
      const status = err.response.status

      if (status === 404) {
        return {
          ok: false,
          err: 'lease-not-found',
        }
      }

      if (status === 400 && errorType === 'tenant-email-missing') {
        return {
          ok: false,
          err: 'tenant-email-missing',
        }
      }

      if (status === 400 && errorType === 'termination-not-required') {
        return {
          ok: false,
          err: 'termination-not-required',
        }
      }

      logger.error(
        { status, error: errorType, leaseId },
        'Error preliminary terminating lease'
      )
      return { ok: false, err: 'termination-failed' }
    }

    logger.error(err, `Error preliminary terminating lease: ${leaseId}`)
    return { ok: false, err: 'unknown' }
  }
}
const ContactsByFiltersResponseSchema = z.object({
  content: z.array(leasing.v1.ContactInfoSchema),
})

const getContactsByFilters = async (
  queryParams: Record<string, string | string[] | undefined>
): Promise<
  AdapterResult<
    leasing.v1.ContactInfo[],
    'invalid-request' | 'service-unavailable' | 'schema-error' | 'unknown'
  >
> => {
  try {
    const response = await axios.get(
      `${tenantsLeasesServiceUrl}/contacts/from-lease-search`,
      {
        params: queryParams,
        paramsSerializer: {
          indexes: null,
        },
        // Explicit validateStatus: the process-wide default (<500) would hand
        // a 400 error body back as if it were the list of contacts.
        validateStatus: (status) => status === 200,
      }
    )

    return {
      ok: true,
      data: ContactsByFiltersResponseSchema.parse(response.data).content,
    }
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      logger.error(
        { issues: err.issues },
        'leasingAdapter.getContactsByFilters: unexpected response shape'
      )
      return { ok: false, err: 'schema-error' }
    }

    const status = err instanceof AxiosError ? err.response?.status : undefined

    if (status === 400) {
      return { ok: false, err: 'invalid-request', statusCode: 400 }
    }
    // The lease cache is still loading; leasing sends Retry-After.
    if (status === 503) {
      return { ok: false, err: 'service-unavailable', statusCode: 503 }
    }

    logger.error(
      { status, error: err instanceof Error ? err.message : String(err) },
      'leasingAdapter.getContactsByFilters'
    )
    return { ok: false, err: 'unknown' }
  }
}

// The 400 body leasing sends when its query validation fails
const LeasingInvalidQueryBodySchema = z.object({
  details: z.array(
    z.object({
      path: z.array(z.union([z.string(), z.number()])),
      message: z.string(),
    })
  ),
})

/**
 * Turns leasing's validation issues into one readable line, e.g.
 * "createdDateFrom: Invalid date", so the reason survives the trip through
 * core. Returns undefined when the body is not in the expected shape.
 */
const describeInvalidQuery = (body: unknown): string | undefined => {
  const parsed = LeasingInvalidQueryBodySchema.safeParse(body)
  if (!parsed.success || parsed.data.details.length === 0) return undefined

  return parsed.data.details
    .map(({ path, message }) =>
      path.length > 0 ? `${path.join('.')}: ${message}` : message
    )
    .join('; ')
}

const getLeasesForExport = async (
  queryParams: Record<string, string | string[] | undefined>
): Promise<
  AdapterResult<leasing.v1.LeaseSearchResult[], 'invalid-request' | 'unknown'>
> => {
  try {
    const response = await axios.get(
      `${tenantsLeasesServiceUrl}/leases/export`,
      {
        params: queryParams,
        paramsSerializer: {
          indexes: null,
        },
        // Explicit validateStatus: the process-wide default (<500) would read
        // a 400 as success and return undefined content
        validateStatus: (status) => status === 200,
      }
    )

    return { ok: true, data: response.data.content }
  } catch (err: unknown) {
    // Let 503s (cache warming up) bubble up so the route can detect them,
    // same as searchLeases.
    if (err instanceof AxiosError && err.response?.status === 503) throw err

    const status = err instanceof AxiosError ? err.response?.status : undefined

    if (err instanceof AxiosError && status === 400) {
      return {
        ok: false,
        err: 'invalid-request',
        statusCode: 400,
        detail: describeInvalidQuery(err.response?.data),
      }
    }

    logger.error(
      { status, error: err instanceof Error ? err.message : String(err) },
      'leasingAdapter.getLeasesForExport'
    )
    return { ok: false, err: 'unknown' }
  }
}

/**
 * Relation writes wait on this push synchronously, so an unbounded call would
 * hold the caseworker's request open instead of failing into the rollback.
 */
const SYNC_CONTACT_TIMEOUT_MS = 30_000

const syncContactToLeasing = async (
  contactCode: string
): Promise<AdapterResult<{ skipped: boolean }, 'sync-failed' | 'unknown'>> => {
  try {
    const response = await axios.post(
      `${tenantsLeasesServiceUrl}/contacts/${contactCode}/sync`,
      undefined,
      { timeout: SYNC_CONTACT_TIMEOUT_MS }
    )

    if (response.status === 200 || response.status === 201) {
      return { ok: true, data: { skipped: response.data?.skipped === true } }
    }

    logger.error(
      { status: response.status },
      'leasing-adapter.syncContactToLeasing'
    )
    return { ok: false, err: 'sync-failed', statusCode: response.status }
  } catch (err) {
    if (axios.isAxiosError(err) && err.response) {
      logger.error(
        { status: err.response.status },
        'leasing-adapter.syncContactToLeasing'
      )
      return { ok: false, err: 'sync-failed', statusCode: err.response.status }
    }
    logger.error({ err }, 'leasing-adapter.syncContactToLeasing')
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

// Must stay under the sync CronJobs' activeDeadlineSeconds (300s) and above
// Leasing's own worst case (six 10s Tenfast calls plus one 60s upload).
const SYNC_FETCH_TIMEOUT_MS = 2 * 60_000
const SYNC_LEASE_TIMEOUT_MS = 3 * 60_000
const SYNC_RENTAL_OBJECT_TYPE_TIMEOUT_MS = 2 * 60_000

const getUpdatedLeases = async (
  since: Date | null,
  // Only changes to leases of this Xpand contract type.
  contractType?: LeaseType
): Promise<
  AdapterResult<LeaseChange[], 'contract-type-filter-not-applied' | 'unknown'>
> => {
  try {
    const params = {
      ...(since && { since: since.toISOString() }),
      ...(contractType && { contractType }),
    }
    const response = await axios.get(`${tenantsLeasesServiceUrl}/leases/sync`, {
      params,
      timeout: SYNC_FETCH_TIMEOUT_MS,
    })

    if (response.status === 200) {
      // A leasing version without the filter ignores it and returns every type.
      if (contractType && response.data.contractType !== contractType) {
        logger.error(
          { contractType },
          'leasing-adapter.getUpdatedLeases: leasing did not filter by contract type'
        )
        return { ok: false, err: 'contract-type-filter-not-applied' }
      }
      const content: LeaseChange[] = response.data.content.map(
        (c: Omit<LeaseChange, 'timestamp'> & { timestamp: string }) => ({
          ...c,
          timestamp: new Date(c.timestamp),
        })
      )
      return { ok: true, data: content }
    }

    return { ok: false, err: 'unknown', statusCode: response.status }
  } catch (err) {
    logger.error({ err }, 'leasing-adapter.getUpdatedLeases')
    return { ok: false, err: 'unknown' }
  }
}

const syncLeaseFailure = (
  statusCode: number,
  body: unknown
): { ok: false; err: 'sync-failed'; statusCode: number; detail?: string } => {
  const { error, detail } =
    (body as { error?: unknown; detail?: unknown } | undefined) ?? {}
  return {
    ok: false,
    err: 'sync-failed',
    statusCode,
    ...(typeof error === 'string' && {
      detail: typeof detail === 'string' ? `${error}: ${detail}` : error,
    }),
  }
}

const syncLease = async (
  leaseId: string,
  contactCode: string | undefined,
  action: 'create' | 'terminate' | 'void'
): Promise<
  AdapterResult<
    {
      action: 'created' | 'terminated' | 'voided' | 'skipped'
      leaseId: string
      // Set on create and terminate: whether the PDF from Xpand is on the Tenfast lease.
      // 'failed' only on create, with documentError naming the failed step.
      document?: 'attached' | 'already-attached' | 'missing' | 'failed'
      documentError?: string
    },
    'sync-failed' | 'unknown'
  >
> => {
  try {
    const response = await axios.post(
      `${tenantsLeasesServiceUrl}/leases/sync`,
      { leaseId, contactCode, action },
      { timeout: SYNC_LEASE_TIMEOUT_MS }
    )

    if (response.status === 200 || response.status === 201) {
      return { ok: true, data: response.data.content }
    }

    logger.error({ status: response.status }, 'leasing-adapter.syncLease')
    return syncLeaseFailure(response.status, response.data)
  } catch (err) {
    if (axios.isAxiosError(err) && err.response) {
      logger.error({ status: err.response.status }, 'leasing-adapter.syncLease')
      return syncLeaseFailure(err.response.status, err.response.data)
    }
    logger.error({ err }, 'leasing-adapter.syncLease')
    return { ok: false, err: 'unknown' }
  }
}

const getRentalObjectTypeChanges = async (
  since: Date | null
): Promise<AdapterResult<RentalObjectTypeChanges, 'unknown'>> => {
  try {
    const params = since ? { since: since.toISOString() } : {}
    const response = await axios.get(
      `${tenantsLeasesServiceUrl}/rental-objects/types/sync`,
      { params, validateStatus: () => true, timeout: SYNC_FETCH_TIMEOUT_MS }
    )

    if (response.status !== 200)
      return { ok: false, err: 'unknown', statusCode: response.status }

    const parsed = RentalObjectTypeChangesSchema.safeParse(
      response.data?.content
    )
    if (!parsed.success) {
      logger.error(
        { error: parsed.error.issues },
        'leasing-adapter.getRentalObjectTypeChanges: invalid response'
      )
      return { ok: false, err: 'unknown', statusCode: response.status }
    }
    return { ok: true, data: parsed.data }
  } catch (err) {
    logger.error({ err }, 'leasing-adapter.getRentalObjectTypeChanges')
    return { ok: false, err: 'unknown' }
  }
}

const syncRentalObjectType = async (
  rentalObjectCode: string,
  code: string | null
): Promise<
  AdapterResult<
    { action: SyncRentalObjectTypeResponse['action'] },
    'unknown-type' | 'rejected' | 'sync-failed'
  >
> => {
  try {
    const response = await axios.post(
      `${tenantsLeasesServiceUrl}/rental-objects/${encodeURIComponent(rentalObjectCode)}/type/sync`,
      { code } satisfies SyncRentalObjectTypeRequest,
      {
        validateStatus: () => true,
        timeout: SYNC_RENTAL_OBJECT_TYPE_TIMEOUT_MS,
      }
    )

    if (response.status === 200) {
      const parsed = SyncRentalObjectTypeResponseSchema.safeParse(
        response.data?.content
      )
      if (parsed.success)
        return { ok: true, data: { action: parsed.data.action } }
    }

    if (response.status === 422) {
      if (response.data?.error === 'unknown-rental-object-type')
        return { ok: false, err: 'unknown-type', statusCode: 422 }
      if (response.data?.error === 'rental-object-rejected')
        return { ok: false, err: 'rejected', statusCode: 422 }
    }

    logger.error(
      { rentalObjectCode, status: response.status },
      'leasing-adapter.syncRentalObjectType'
    )
    return { ok: false, err: 'sync-failed', statusCode: response.status }
  } catch (err) {
    logger.error({ err }, 'leasing-adapter.syncRentalObjectType')
    return { ok: false, err: 'sync-failed' }
  }
}

export {
  addApplicantToWaitingList,
  getLeasesForExport,
  syncContactToLeasing,
  getContactsByFilters,
  getApplicationProfileByContactCode,
  getContactByContactCode,
  getContactByPhoneNumber,
  getContactCommentsByContactCode,
  getContactForPnr,
  getContactsDataBySearchQuery,
  getContactsForIdentityCheck,
  getContacts,
  getCreditInformation,
  getLeases,
  getLeasesForPnr,
  getLeasesForContactCode,
  getLeasesForPropertyId,
  getLeasesBatch,
  getParkingSpaceTypes,
  getTenantByContactCode,
  preliminaryTerminateLease,
  resetWaitingList,
  createContactComment,
  createOrUpdateApplicationProfileByContactCode,
  getUpdatedLeases,
  syncLease,
  getRentalObjectTypeChanges,
  syncRentalObjectType,
}

export {
  getDetailedApplicantsByListingId,
  setApplicantStatusActive,
  withdrawApplicantByManager,
  withdrawApplicantByUser,
  updateApplicantStatus,
  validatePropertyRentalRules,
  validateResidentialAreaRentalRules,
  getApplicantByContactCodeAndListingId,
  getApplicantsByContactCode,
  getApplicantsAndListingByContactCode,
} from './applicants'

export {
  createLease,
  getLease,
  getLeasesByContactCode,
  getLeasesByRentalObjectCode,
  addLeaseHomeInsurance,
  getLeaseHomeInsurance,
  cancelLeaseHomeInsurance,
  getBuildingManagers,
  searchLeases,
  getHomeInsuranceExport,
} from './leases'

export {
  applyForListing,
  createNewListing,
  createMultipleListings,
  deleteListing,
  getListingByListingId,
  getActiveListingByRentalObjectCode,
  getListingsWithApplicants,
  updateListingStatus,
  getExpiredListingsWithNoOffers,
  getListings,
} from './listings'

export {
  closeOfferByAccept,
  closeOfferByDeny,
  createOffer,
  getActiveOfferByListingId,
  getOfferByContactCodeAndOfferId,
  getOfferByOfferId,
  getOffersByListingId,
  getOffersForContact,
  handleExpiredOffers,
  updateOfferSentAt,
} from './offers'

export {
  getCommentThread,
  addComment,
  removeComment,
  updateComment,
} from './comments'

export {
  getAllVacantParkingSpaces,
  getParkingSpaceByCode,
  getParkingSpaces,
  getRentalObjectAvailabilities,
  getRentalObjectAvailabilityByCode,
  getRentalObjectLegacyRentByCode,
  getRentalObjectRentByCode,
} from './rental-objects'

export {
  listListingAreaTextContent,
  getListingAreaTextContentByMarketAreaCode,
  createListingAreaTextContent,
  updateListingAreaTextContent,
  deleteListingAreaTextContent,
} from './listing-area-text-content'

export {
  getListingTextContentByRentalObjectCode,
  createListingTextContent,
  updateListingTextContent,
  deleteListingTextContent,
} from './listing-text-content'
