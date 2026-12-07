import { AxiosError, HttpStatusCode } from 'axios'
import {
  Contact,
  CreateNoteOfInterestErrorCodes,
  CreateOfferErrorCodes,
  DetailedApplicant,
  GetActiveOfferByListingIdErrorCodes,
  Listing,
  ListingStatus,
  Offer,
  OfferWithOfferApplicants,
  ReplyToOfferErrorCodes,
  RentalPropertyInfo,
  Tenant,
  leasing,
  schemas,
  Comment,
  CommentThread,
  CommentThreadId,
  RentalObject,
  Invoice,
  Lease,
} from '@onecore/types'
import { logger } from '@onecore/utilities'
import { z } from 'zod'

import Config from '../../../common/config'
import { getFromCore } from '../../common/adapters/core-adapter'
import { AdapterResult } from '@/services/types'

const coreBaseUrl = Config.core.url

const getListingsWithApplicants = async (
  querystring: string
): Promise<
  AdapterResult<Array<Listing | (Listing & { offer: Offer })>, 'unknown'>
> => {
  try {
    const url = `${coreBaseUrl}/listings-with-applicants?${querystring}`
    const listingsResponse = await getFromCore<{ content: Array<Listing> }>({
      method: 'get',
      url: url,
    })

    const listings = listingsResponse.data?.content

    listings.sort((a, b) => {
      const dateA = new Date(a.publishedFrom).getTime()
      const dateB = new Date(b.publishedFrom).getTime()
      return dateB - dateA
    })

    if (querystring !== 'type=offered') {
      return { ok: true, data: listings }
    }

    const withOffers = await Promise.all(
      listings.map(async (listing) => {
        const offer = await getActiveOfferByListingId(listing.id)
        if (!offer.ok) {
          throw new Error('Failed to get offer')
        }

        return { ...listing, offer: offer.data }
      })
    )

    return { ok: true, data: withOffers }
  } catch {
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

const getListingWithApplicants = async (
  listingId: string
): Promise<
  Listing & {
    applicants: Array<DetailedApplicant>
    offers: Array<OfferWithOfferApplicants>
  }
> => {
  const listing: Promise<Listing> = getFromCore({
    method: 'get',
    url: `${coreBaseUrl}/listings/${listingId}`,
  }).then((res) => res.data.content)

  const applicants: Promise<DetailedApplicant[]> = getFromCore({
    method: 'get',
    url: `${coreBaseUrl}/listings/${listingId}/applicants/details`,
  }).then((res) => res.data.content)

  const offers: Promise<Array<OfferWithOfferApplicants>> = getFromCore({
    method: 'get',
    url: `${coreBaseUrl}/offers/by-listing-id/${listingId}`,
  }).then((res) => res.data.content)

  const [listingResult, applicantsResult, offersResult] = await Promise.all([
    listing,
    applicants,
    offers,
  ])

  return {
    ...listingResult,
    applicants: applicantsResult || [],
    offers: offersResult,
  }
}

const removeApplicant = async (applicantId: string) => {
  const response = await getFromCore({
    method: 'delete',
    url: `${coreBaseUrl}/applicants/${applicantId}/by-manager`,
  })

  return response.data
}

const getContactsDataBySearchQuery = async (
  q: string
): Promise<
  AdapterResult<
    Array<Pick<Contact, 'fullName' | 'contactCode' | 'protectedIdentity'>>,
    unknown
  >
> => {
  try {
    const result = await getFromCore<{ content: Array<Contact> }>({
      method: 'get',
      url: `${coreBaseUrl}/contacts/search?q=${q}`,
    }).then((res) => res.data)

    return { ok: true, data: result.content }
  } catch (err) {
    return { ok: false, err, statusCode: 500 }
  }
}

const getTenantByContactCode = async (
  contactCode: string
): Promise<
  AdapterResult<
    Tenant,
    | unknown
    | 'no-valid-housing-contract'
    | 'contact-not-found'
    | 'contact-not-tenant'
  >
> => {
  try {
    const result = await getFromCore<{ content: Tenant }>({
      method: 'get',
      url: `${coreBaseUrl}/tenants/by-contact-code/${contactCode}`,
    }).then((res) => res.data)

    return { ok: true, data: result.content }
  } catch (err) {
    if (err instanceof AxiosError && err.response?.data?.type) {
      // 404 carries the expected not-a-tenant outcomes (contact-not-found,
      // contact-not-tenant, no-valid-housing-contract); other statuses pass
      // their semantic type through as well.
      return {
        ok: false,
        err: err.response.data.type,
        statusCode: err.response.status,
      }
    }

    return { ok: false, err, statusCode: 500 }
  }
}

const getContactByContactCode = async (
  contactCode: string
): Promise<AdapterResult<Contact, unknown>> => {
  try {
    const result = await getFromCore<{ content: Contact }>({
      method: 'get',
      url: `${coreBaseUrl}/contacts/${contactCode}`,
    }).then((res) => res.data)

    return { ok: true, data: result.content }
  } catch (err) {
    return { ok: false, err, statusCode: 500 }
  }
}

const getContactByNationalRegistrationNumber = async (
  pnr: string
): Promise<AdapterResult<Contact, unknown>> => {
  try {
    const result = await getFromCore<{ content: Contact }>({
      method: 'get',
      url: `${coreBaseUrl}/contacts/by-pnr/${pnr}`,
    }).then((res) => res.data)

    return { ok: true, data: result.content }
  } catch (err) {
    return { ok: false, err, statusCode: 500 }
  }
}

const validatePropertyRentalRules = async (
  contactCode: string,
  rentalObjectCode: string
): Promise<
  AdapterResult<
    { applicationType: 'Replace' | 'Additional' },
    'no-contract-in-area-or-property' | 'unknown'
  >
> => {
  try {
    const result = await getFromCore<{
      content: { applicationType: 'Replace' | 'Additional' }
    }>({
      method: 'get',
      url: `${coreBaseUrl}/applicants/validate-rental-rules/property/${contactCode}/${rentalObjectCode}`,
    }).then((res) => res.data)

    return { ok: true, data: result.content }
  } catch (err) {
    if (err instanceof AxiosError && err.response?.status === 403) {
      return {
        ok: false,
        err: 'no-contract-in-area-or-property',
        statusCode: 403,
      }
    } else {
      return { ok: false, err: 'unknown', statusCode: 500 }
    }
  }
}

const validateResidentialAreaRentalRules = async (
  contactCode: string,
  districtCode: string
): Promise<
  AdapterResult<
    { applicationType: 'Replace' | 'Additional' },
    'no-contract-in-area-or-property' | 'unknown'
  >
> => {
  try {
    const result = await getFromCore<{
      content: { applicationType: 'Replace' | 'Additional' }
    }>({
      method: 'get',
      url: `${coreBaseUrl}/applicants/validate-rental-rules/residential-area/${contactCode}/${districtCode}`,
    }).then((res) => res.data)

    return { ok: true, data: result.content }
  } catch (err) {
    if (err instanceof AxiosError && err.response?.status === 403) {
      return {
        ok: false,
        err: 'no-contract-in-area-or-property',
        statusCode: 403,
      }
    } else {
      return { ok: false, err: 'unknown', statusCode: 500 }
    }
  }
}

const createNoteOfInterestForInternalParkingSpace = async (params: {
  parkingSpaceId: string
  applicationType: string
  contactCode: string
}): Promise<
  AdapterResult<unknown, 'internal-credit-check-failed' | 'unknown'>
> => {
  try {
    // todo: fix type
    const response = await getFromCore<any>({
      method: 'post',
      url: `${coreBaseUrl}/parking-spaces/${params.parkingSpaceId}/note-of-interests`,
      data: params,
    })

    return { ok: true, data: response.data.content }
  } catch (err) {
    //todo: refactor to proxy error code and http status
    if (
      err instanceof AxiosError &&
      err.response?.status === HttpStatusCode.BadRequest &&
      err.response.data.content.errorCode ===
        CreateNoteOfInterestErrorCodes.InternalCreditCheckFailed
    ) {
      return {
        ok: false,
        err: CreateNoteOfInterestErrorCodes.InternalCreditCheckFailed,
        statusCode: 400,
      }
    }
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

const createOffer = async (params: {
  listingId: string
}): Promise<AdapterResult<unknown, CreateOfferErrorCodes | 'unknown'>> => {
  try {
    const response = await getFromCore<any>({
      method: 'post',
      url: `${coreBaseUrl}/listings/${params.listingId}/offers`,
      data: params,
    })

    return { ok: true, data: response.data.content }
  } catch (err) {
    const axiosError = err as AxiosError<{ error?: CreateOfferErrorCodes }>
    if (
      axiosError.response?.status === HttpStatusCode.NotFound &&
      axiosError.response.data?.error === CreateOfferErrorCodes.NoApplicants
    ) {
      return {
        ok: false,
        err: CreateOfferErrorCodes.NoApplicants,
        statusCode: 404,
      }
    }
    if (
      axiosError.response?.status === HttpStatusCode.ServiceUnavailable &&
      axiosError.response.data?.error ===
        CreateOfferErrorCodes.ServiceUnavailable
    ) {
      return {
        ok: false,
        err: CreateOfferErrorCodes.ServiceUnavailable,
        statusCode: 503,
      }
    }
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

const createListings = async (
  listingData: Omit<Listing, 'id' | 'rentalObject'>
): Promise<AdapterResult<Listing, 'conflict' | 'unknown'>> => {
  try {
    const response = await getFromCore<{ content: Listing }>({
      method: 'post',
      url: `${coreBaseUrl}/listings`,
      data: listingData,
    })

    return { ok: true, data: response.data.content }
  } catch (err) {
    const axiosError = err as AxiosError
    if (axiosError.response?.status === HttpStatusCode.Conflict) {
      return { ok: false, err: 'conflict', statusCode: 409 }
    }
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

const createMultipleListings = async (
  listingsData: Array<Omit<Listing, 'id' | 'rentalObject'>>
): Promise<AdapterResult<Array<Listing>, 'partial-failure' | 'unknown'>> => {
  try {
    const response = await getFromCore<{ content: Array<Listing> }>({
      method: 'post',
      url: `${coreBaseUrl}/listings/batch`,
      data: { listings: listingsData },
    })

    return { ok: true, data: response.data.content }
  } catch (err) {
    const axiosError = err as AxiosError
    if (axiosError.response?.status === 207) {
      return { ok: false, err: 'partial-failure', statusCode: 207 }
    }
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

const deleteListing = async (
  listingId: number
): Promise<AdapterResult<null, 'conflict' | 'unknown'>> => {
  try {
    await getFromCore({
      method: 'delete',
      url: `${coreBaseUrl}/listings/${listingId}`,
    })

    return { ok: true, data: null }
  } catch (err) {
    if (err instanceof AxiosError) {
      if (err.status === 409) {
        return { ok: false, err: 'conflict', statusCode: 409 }
      }
    }

    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

const closeListing = async (
  listingId: number
): Promise<AdapterResult<null, 'unknown'>> => {
  try {
    await getFromCore({
      method: 'put',
      url: `${coreBaseUrl}/listings/${listingId}/status`,
      data: { status: ListingStatus.Closed },
    })

    return { ok: true, data: null }
  } catch {
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

const expireListing = async (
  listingId: number
): Promise<AdapterResult<null, 'unknown'>> => {
  try {
    await getFromCore({
      method: 'put',
      url: `${coreBaseUrl}/listings/${listingId}/status`,
      data: { status: ListingStatus.Expired },
    })

    return { ok: true, data: null }
  } catch {
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

const acceptOffer = async (
  offerId: string
): Promise<AdapterResult<Array<Listing>, ReplyToOfferErrorCodes>> => {
  try {
    const url = `${coreBaseUrl}/offers/${offerId}/accept`
    const response = await getFromCore({
      method: 'post',
      url: url,
    })

    return { ok: true, data: response.data.content }
  } catch (err) {
    if (
      err instanceof AxiosError &&
      err.response?.status &&
      err.response.data.error
    ) {
      return {
        ok: false,
        err: err.response.data.error,
        statusCode: err.response.status,
      }
    } else {
      return { ok: false, err: ReplyToOfferErrorCodes.Unknown, statusCode: 500 }
    }
  }
}

const denyOffer = async (
  offerId: string
): Promise<AdapterResult<Array<Listing>, 'unknown'>> => {
  try {
    const url = `${coreBaseUrl}/offers/${offerId}/deny`
    const response = await getFromCore({
      method: 'post',
      url: url,
    })

    return { ok: true, data: response.data.content }
  } catch (err) {
    if (
      err instanceof AxiosError &&
      err.response?.status &&
      err.response.data.error
    ) {
      return {
        ok: false,
        err: err.response.data.error,
        statusCode: err.response.status,
      }
    } else {
      return { ok: false, err: ReplyToOfferErrorCodes.Unknown, statusCode: 500 }
    }
  }
}

const getActiveOfferByListingId = async (
  listingId: number
): Promise<AdapterResult<Offer, GetActiveOfferByListingIdErrorCodes>> => {
  try {
    const result = await getFromCore<{ content: Offer }>({
      method: 'get',
      url: `${coreBaseUrl}/offers/by-listing-id/${listingId}/active`,
    }).then((res) => res.data)

    return { ok: true, data: result.content }
  } catch (err) {
    if (!(err instanceof AxiosError)) {
      return {
        ok: false,
        err: GetActiveOfferByListingIdErrorCodes.Unknown,
        statusCode: 500,
      }
    }

    if (err.response?.status === 404) {
      return {
        ok: false,
        err: GetActiveOfferByListingIdErrorCodes.NotFound,
        statusCode: 404,
      }
    } else {
      return {
        ok: false,
        err: GetActiveOfferByListingIdErrorCodes.Unknown,
        statusCode: 500,
      }
    }
  }
}

type ApplicationProfile = z.infer<typeof schemas.v1.ApplicationProfileSchema>

enum GetApplicationProfileByContactCodeErrorCodes {
  NotFound = 'not-found',
  Unknown = 'unknown',
}

const getApplicationProfileByContactCode = async (
  contactCode: string
): Promise<AdapterResult<ApplicationProfile, unknown>> => {
  try {
    const {
      data: { content: applicationProfile },
    } = await getFromCore<{
      content: ApplicationProfile
    }>({
      method: 'get',
      url: `${coreBaseUrl}/contacts/${contactCode}/application-profile`,
    })

    return {
      ok: true,
      data: applicationProfile,
    }
  } catch (error) {
    if (!(error instanceof AxiosError)) {
      return {
        ok: false,
        err: GetApplicationProfileByContactCodeErrorCodes.Unknown,
        statusCode: 500,
      }
    }
    if (error.response?.status === 404) {
      return {
        ok: false,
        err: GetApplicationProfileByContactCodeErrorCodes.NotFound,
        statusCode: 404,
      }
    } else {
      return {
        ok: false,
        err: GetApplicationProfileByContactCodeErrorCodes.Unknown,
        statusCode: 500,
      }
    }
  }
}

type CreateOrUpdateApplicationProfileRequestParams = z.infer<
  typeof leasing.v1.CreateOrUpdateApplicationProfileRequestParamsSchema
>

type CreateOrUpdateApplicationProfileResponseData = z.infer<
  typeof leasing.v1.CreateOrUpdateApplicationProfileResponseDataSchema
>

const createOrUpdateApplicationProfile = async (
  contactCode: string,
  profileCommand: CreateOrUpdateApplicationProfileRequestParams
): Promise<
  AdapterResult<CreateOrUpdateApplicationProfileResponseData, unknown>
> => {
  try {
    const response = await getFromCore<any>({
      method: 'post',
      url: `${coreBaseUrl}/contacts/${contactCode}/application-profile/admin`,
      data: profileCommand,
    })

    return { ok: true, data: response.data.content }
  } catch {
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

const getCommentThread = async (
  threadId: CommentThreadId
): Promise<AdapterResult<CommentThread, 'unknown'>> => {
  try {
    const response = await getFromCore<{ content: CommentThread }>({
      method: 'get',
      url: `${coreBaseUrl}/comments/${threadId.targetType}/thread/${threadId.targetId}`,
    })

    return { ok: true, data: response.data.content }
  } catch {
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

type AddCommentRequest = z.infer<
  typeof leasing.v1.AddCommentRequestParamsSchema
>

const addComment = async (
  threadId: CommentThreadId,
  comment: AddCommentRequest
): Promise<AdapterResult<Comment, 'unknown'>> => {
  try {
    const response = await getFromCore<{ content: Comment }>({
      method: 'post',
      url: `${coreBaseUrl}/comments/${threadId.targetType}/thread/${threadId.targetId}`,
      data: comment,
    })
    return { ok: true, data: response.data.content }
  } catch {
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

const removeComment = async (
  threadId: CommentThreadId,
  commentId: number
): Promise<AdapterResult<void, 'unknown' | 'not-found'>> => {
  try {
    const response = await getFromCore({
      method: 'delete',
      url: `${coreBaseUrl}/comments/${threadId.targetType}/thread/${threadId.targetId}/${commentId}`,
    })

    return { ok: true, data: response.data.content }
  } catch {
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

type UpdateCommentRequest = z.infer<
  typeof leasing.v1.UpdateCommentRequestParamsSchema
>

const updateComment = async (
  threadId: CommentThreadId,
  commentId: number,
  comment: UpdateCommentRequest
): Promise<AdapterResult<Comment, 'unknown' | 'not-found'>> => {
  try {
    const response = await getFromCore<{ content: Comment }>({
      method: 'put',
      url: `${coreBaseUrl}/comments/${threadId.targetType}/thread/${threadId.targetId}/${commentId}`,
      data: comment,
    })

    return { ok: true, data: response.data.content }
  } catch (err) {
    if (err instanceof AxiosError && err.response?.status === 404) {
      return { ok: false, err: 'not-found', statusCode: 404 }
    }
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

const getVacantParkingSpaces = async (): Promise<
  AdapterResult<RentalObject[], unknown>
> => {
  try {
    const response = await getFromCore<{ content: RentalObject[] }>({
      method: 'get',
      url: `${coreBaseUrl}/vacant-parkingspaces`,
    })
    return { ok: true, data: response.data.content }
  } catch (e) {
    if (e instanceof AxiosError && e.response?.status === 401) {
      return { ok: false, err: 'unauthorized', statusCode: 401 }
    }
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

async function getInvoicesByContactCode(
  contactCode: string
): Promise<AdapterResult<Invoice[], 'not-found' | 'unknown'>> {
  const response = await getFromCore<{ content: { data: Invoice[] } }>({
    method: 'get',
    url: `${coreBaseUrl}/invoices/by-contact-code/${contactCode}`,
  })

  if (response.status === 404) {
    return { ok: false, err: 'not-found', statusCode: 404 }
  }

  if (response.status !== 200) {
    logger.error(response.data, 'core-adapter.getInvoicesByContactCode')
    return { ok: false, err: 'unknown', statusCode: 500 }
  }

  return { ok: true, data: response.data.content.data }
}

async function getLeasesByContactCode(contactCode: string) {
  const response = await getFromCore<{ content: Lease[] }>({
    method: 'get',
    url: `${coreBaseUrl}/leases/by-contact-code/${contactCode}`,
  })

  if (response.status === 404) {
    return { ok: false, err: 'not-found', statusCode: 404 }
  }

  if (response.status !== 200) {
    logger.error(response.data, 'core-adapter.getLeasesByContactCode')
    return { ok: false, err: 'unknown', statusCode: 500 }
  }

  return { ok: true, data: response.data.content }
}

type CreatedNonScoredLease = {
  leaseId?: string
  creditCheckType?: string
  // Missing when core's answer has no valid VAT decision. The lease exists
  // then anyway, so it is not treated as a failure.
  vat?: leasing.v1.ParkingSpaceVatDecision
}

const createLeaseForNonScoredParkingSpace = async (params: {
  parkingSpaceId: string
  contactCode: string
  startDate: string
}): Promise<
  AdapterResult<
    CreatedNonScoredLease,
    | 'internal-credit-check-failed'
    | 'external-credit-check-failed'
    | 'invalid-address'
    | 'already-has-lease'
    | 'parking-space-not-found'
    | 'rental-object-not-found'
    | 'parkingspace-not-external'
    | 'applicant-not-found'
    | 'fetch-invoices-failed'
    | 'create-lease-failed'
    | 'rental-object-not-available'
    | 'get-tenant-failed'
    | 'unknown'
  >
> => {
  try {
    const response = await getFromCore<{
      content?: { leaseId?: string; creditCheckType?: string; vat?: unknown }
    }>({
      method: 'post',
      url: `${coreBaseUrl}/parking-spaces/${params.parkingSpaceId}/leases`,
      data: { contactCode: params.contactCode, startDate: params.startDate },
    })

    const content = response.data.content
    // safeParse, not parse: the lease is already created, so a malformed VAT
    // decision must not turn the answer into an error.
    const vat = leasing.v1.ParkingSpaceVatDecisionSchema.safeParse(content?.vat)
    if (!vat.success) {
      logger.warn(
        { parkingSpaceId: params.parkingSpaceId },
        'core-adapter.createLeaseForNonScoredParkingSpace: no valid VAT decision in response'
      )
    }

    return {
      ok: true,
      data: {
        leaseId: content?.leaseId,
        creditCheckType: content?.creditCheckType,
        vat: vat.success ? vat.data : undefined,
      },
    }
  } catch (err) {
    if (err instanceof AxiosError && err.response?.data) {
      const statusCode = err.response.status
      // Check error at root level first, then nested in content
      const errorCode =
        err.response.data?.error || err.response.data?.content?.errorCode

      // Map known error codes from core service regardless of status code —
      // core returns 404 for some validation errors and 500 for some
      // technical failures, but both carry a specific, user-facing reason.
      // `internal-error` (core's own catch-all) is intentionally excluded —
      // it carries no more information than 'unknown' does.
      switch (errorCode) {
        case 'internal-credit-check-failed':
        case 'external-credit-check-failed':
        case 'already-has-lease':
        case 'parking-space-not-found':
        case 'rental-object-not-found':
        case 'parkingspace-not-external':
        case 'applicant-not-found':
        case 'fetch-invoices-failed':
        case 'create-lease-failed':
        case 'rental-object-not-available':
        case 'get-tenant-failed':
          return { ok: false, err: errorCode, statusCode }
        case 'invalid-address':
        case 'applicant-missing-address':
          return { ok: false, err: 'invalid-address', statusCode }
      }
    }

    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

type ListingTextContent = z.infer<typeof leasing.v1.ListingTextContentSchema>
type CreateListingTextContentRequest = z.infer<
  typeof leasing.v1.CreateListingTextContentRequestSchema
>
type UpdateListingTextContentRequest = z.infer<
  typeof leasing.v1.UpdateListingTextContentRequestSchema
>

// Error codes for the listing text content and listing area text content
// functions:
//   'bad-request'    core rejected the request body (400)
//   'not-found'      no text content for the rental object / market area (404)
//   'conflict'       text content already exists for the rental object /
//                    market area (409)
//   'request-failed' core answered with an unexpected status, or the request
//                    itself failed (5xx, network error)
type TextContentError =
  'bad-request' | 'not-found' | 'conflict' | 'request-failed'

const toTextContentError = (
  err: unknown,
  context: string
): { ok: false; err: TextContentError; statusCode: number } => {
  const status = err instanceof AxiosError ? err.response?.status : undefined
  switch (status) {
    case HttpStatusCode.BadRequest:
      return { ok: false, err: 'bad-request', statusCode: 400 }
    case HttpStatusCode.NotFound:
      return { ok: false, err: 'not-found', statusCode: 404 }
    case HttpStatusCode.Conflict:
      return { ok: false, err: 'conflict', statusCode: 409 }
    default:
      // Only unexpected failures are logged. 400/404/409 are expected
      // outcomes (404 in particular is the normal state for an object
      // without text content) and would drown real errors.
      logger.error({ err }, context)
      return { ok: false, err: 'request-failed', statusCode: 500 }
  }
}

const getListingTextContentByRentalObjectCode = async (
  rentalObjectCode: string
): Promise<AdapterResult<ListingTextContent, TextContentError>> => {
  try {
    const response = await getFromCore<{ content: ListingTextContent }>({
      method: 'get',
      url: `${coreBaseUrl}/listing-text-content/${encodeURIComponent(rentalObjectCode)}`,
    })
    return { ok: true, data: response.data.content }
  } catch (err) {
    return toTextContentError(
      err,
      'core-adapter.getListingTextContentByRentalObjectCode'
    )
  }
}

const createListingTextContent = async (
  data: CreateListingTextContentRequest
): Promise<AdapterResult<ListingTextContent, TextContentError>> => {
  try {
    const response = await getFromCore<{ content: ListingTextContent }>({
      method: 'post',
      url: `${coreBaseUrl}/listing-text-content`,
      data,
    })
    return { ok: true, data: response.data.content }
  } catch (err) {
    return toTextContentError(err, 'core-adapter.createListingTextContent')
  }
}

const updateListingTextContent = async (
  rentalObjectCode: string,
  data: UpdateListingTextContentRequest
): Promise<AdapterResult<ListingTextContent, TextContentError>> => {
  try {
    const response = await getFromCore<{ content: ListingTextContent }>({
      method: 'put',
      url: `${coreBaseUrl}/listing-text-content/${encodeURIComponent(rentalObjectCode)}`,
      data,
    })
    return { ok: true, data: response.data.content }
  } catch (err) {
    return toTextContentError(err, 'core-adapter.updateListingTextContent')
  }
}

const deleteListingTextContent = async (
  rentalObjectCode: string
): Promise<AdapterResult<null, TextContentError>> => {
  try {
    await getFromCore({
      method: 'delete',
      url: `${coreBaseUrl}/listing-text-content/${encodeURIComponent(rentalObjectCode)}`,
    })
    return { ok: true, data: null }
  } catch (err) {
    return toTextContentError(err, 'core-adapter.deleteListingTextContent')
  }
}

const getRentalPropertyByCode = async (
  rentalObjectCode: string
): Promise<AdapterResult<RentalPropertyInfo, 'not-found' | 'unknown'>> => {
  try {
    const response = await getFromCore<{ content: RentalPropertyInfo }>({
      method: 'get',
      url: `${coreBaseUrl}/rental-properties/by-rental-object-code/${rentalObjectCode}`,
    })
    return { ok: true, data: response.data.content }
  } catch (err) {
    if (err instanceof AxiosError && err.response?.status === 404) {
      return { ok: false, err: 'not-found', statusCode: 404 }
    }
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

type ListingAreaTextContent = z.infer<
  typeof leasing.v1.ListingAreaTextContentSchema
>
type CreateListingAreaTextContentRequest = z.infer<
  typeof leasing.v1.CreateListingAreaTextContentRequestSchema
>
type UpdateListingAreaTextContentRequest = z.infer<
  typeof leasing.v1.UpdateListingAreaTextContentRequestSchema
>

const listListingAreaTextContent = async (): Promise<
  AdapterResult<ListingAreaTextContent[], TextContentError>
> => {
  try {
    const response = await getFromCore<{ content: ListingAreaTextContent[] }>({
      method: 'get',
      url: `${coreBaseUrl}/listing-area-text-content`,
    })
    return { ok: true, data: response.data.content }
  } catch (err) {
    return toTextContentError(err, 'core-adapter.listListingAreaTextContent')
  }
}

const getListingAreaTextContentByMarketAreaCode = async (
  marketAreaCode: string
): Promise<AdapterResult<ListingAreaTextContent, TextContentError>> => {
  try {
    const response = await getFromCore<{ content: ListingAreaTextContent }>({
      method: 'get',
      url: `${coreBaseUrl}/listing-area-text-content/${encodeURIComponent(marketAreaCode)}`,
    })
    return { ok: true, data: response.data.content }
  } catch (err) {
    return toTextContentError(
      err,
      'core-adapter.getListingAreaTextContentByMarketAreaCode'
    )
  }
}

const createListingAreaTextContent = async (
  data: CreateListingAreaTextContentRequest
): Promise<AdapterResult<ListingAreaTextContent, TextContentError>> => {
  try {
    const response = await getFromCore<{ content: ListingAreaTextContent }>({
      method: 'post',
      url: `${coreBaseUrl}/listing-area-text-content`,
      data,
    })
    return { ok: true, data: response.data.content }
  } catch (err) {
    return toTextContentError(err, 'core-adapter.createListingAreaTextContent')
  }
}

const updateListingAreaTextContent = async (
  marketAreaCode: string,
  data: UpdateListingAreaTextContentRequest
): Promise<AdapterResult<ListingAreaTextContent, TextContentError>> => {
  try {
    const response = await getFromCore<{ content: ListingAreaTextContent }>({
      method: 'put',
      url: `${coreBaseUrl}/listing-area-text-content/${encodeURIComponent(marketAreaCode)}`,
      data,
    })
    return { ok: true, data: response.data.content }
  } catch (err) {
    return toTextContentError(err, 'core-adapter.updateListingAreaTextContent')
  }
}

const deleteListingAreaTextContent = async (
  marketAreaCode: string
): Promise<AdapterResult<null, TextContentError>> => {
  try {
    await getFromCore({
      method: 'delete',
      url: `${coreBaseUrl}/listing-area-text-content/${encodeURIComponent(marketAreaCode)}`,
    })
    return { ok: true, data: null }
  } catch (err) {
    return toTextContentError(err, 'core-adapter.deleteListingAreaTextContent')
  }
}

export {
  addComment,
  removeComment,
  updateComment,
  getListingsWithApplicants,
  getListingWithApplicants,
  removeApplicant,
  getCommentThread,
  getContactsDataBySearchQuery,
  getTenantByContactCode,
  getContactByContactCode,
  getContactByNationalRegistrationNumber,
  createListings,
  createMultipleListings,
  createNoteOfInterestForInternalParkingSpace,
  validatePropertyRentalRules,
  validateResidentialAreaRentalRules,
  createOffer,
  deleteListing,
  closeListing,
  expireListing,
  acceptOffer,
  denyOffer,
  getActiveOfferByListingId,
  getApplicationProfileByContactCode,
  createOrUpdateApplicationProfile,
  getVacantParkingSpaces,
  getInvoicesByContactCode,
  getLeasesByContactCode,
  createLeaseForNonScoredParkingSpace,
  getListingTextContentByRentalObjectCode,
  createListingTextContent,
  updateListingTextContent,
  deleteListingTextContent,
  getRentalPropertyByCode,
  listListingAreaTextContent,
  getListingAreaTextContentByMarketAreaCode,
  createListingAreaTextContent,
  updateListingAreaTextContent,
  deleteListingAreaTextContent,
}
