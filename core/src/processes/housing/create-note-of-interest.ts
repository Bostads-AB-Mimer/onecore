import { HttpStatusCode } from 'axios'
import dayjs from 'dayjs'
import {
  ApplicantStatus,
  CreateHousingNoteOfInterestErrorCodes,
  Listing,
  ListingStatus,
} from '@onecore/types'
import { logger } from '@onecore/utilities'

import {
  applyForListing,
  getApplicantByContactCodeAndListingId,
  getApplicationProfileByContactCode,
  getContactByContactCode,
  getListingByListingId,
  setApplicantStatusActive,
} from '../../adapters/leasing-adapter'
import { getApartmentRentalPropertyInfo } from '../../adapters/property-management-adapter'
import { sendNotificationToRole } from '../../adapters/communication-adapter'
import { ProcessError, ProcessResult, ProcessStatus } from '../../common/types'
import { isAllowedNumResidents } from '../../services/lease-service/services/is-allowed-num-residents'
import {
  createApplicantRequestBody,
  makeProcessError,
} from '../parkingspaces/utils'

// Staff add a customer as an applicant on a housing listing, so the
// application is always an additional one, never a replacement.
const APPLICATION_TYPE = 'Additional'

// The error codes as their string values, so callers can compare against
// either the enum members or the plain codes they see on the wire.
export type CreateHousingNoteOfInterestError =
  `${CreateHousingNoteOfInterestErrorCodes}`

// A listing is live while it is Active and today is inside its publication
// window. An Active listing with publishedFrom in the future is only scheduled.
const isListingLive = (listing: Listing, now: Date): boolean => {
  if (listing.status !== ListingStatus.Active) return false
  if (!listing.publishedFrom) return false
  if (dayjs(listing.publishedFrom).isAfter(now)) return false
  if (listing.publishedTo && dayjs(listing.publishedTo).isBefore(now))
    return false
  return true
}

// PROCESS - Create Note of Interest for Housing
// See DOCS_Create_Note_of_Interest_for_Housing.md for the full flow.
export const createNoteOfInterestForHousing = async (
  listingId: number,
  contactCode: string
): Promise<ProcessResult<null, CreateHousingNoteOfInterestError>> => {
  const log: string[] = [
    `Intresseanmälan för bostad`,
    `Tidpunkt för intresseanmälan: ${new Date()
      .toISOString()
      .substring(0, 16)
      .replace('T', ' ')}`,
    `Sökande ${contactCode} läggs till på annons ${listingId}`,
  ]

  try {
    // Step 1. The listing must exist, be an apartment and be live
    const listing = await getListingByListingId(listingId)
    if (!listing || listing.listingCategory !== 'APARTMENT') {
      return endFailingProcess(
        log,
        CreateHousingNoteOfInterestErrorCodes.ListingNotFound,
        404,
        `The apartment listing ${listingId} does not exist.`
      )
    }

    if (!isListingLive(listing, new Date())) {
      return endFailingProcess(
        log,
        CreateHousingNoteOfInterestErrorCodes.ListingNotPublished,
        400,
        `The listing ${listingId} is not published right now.`
      )
    }
    log.push(`Annons ${listingId} är publicerad.`)

    // Step 2. The applicant must exist and be in the housing queue
    const contactResult = await getContactByContactCode(contactCode)
    if (!contactResult.ok) {
      return contactResult.err === 'not-found'
        ? endFailingProcess(
            log,
            CreateHousingNoteOfInterestErrorCodes.ApplicantNotFound,
            404,
            `Applicant ${contactCode} does not exist.`
          )
        : endFailingProcess(
            log,
            CreateHousingNoteOfInterestErrorCodes.InternalError,
            500,
            `Applicant ${contactCode} could not be retrieved.`
          )
    }
    const contact = contactResult.data

    // No automatic queue placement: that would be a new write to Xpand.
    if (!contact.housingWaitingList) {
      return endFailingProcess(
        log,
        CreateHousingNoteOfInterestErrorCodes.NotInHousingQueue,
        403,
        `Applicant ${contactCode} is not in the housing queue.`
      )
    }
    log.push(`Sökande står i bostadskön.`)

    // Step 3. The household must fit the apartment (same rule as Mina sidor)
    const [profileResult, apartmentInfoResult] = await Promise.all([
      getApplicationProfileByContactCode(contactCode),
      getApartmentRentalPropertyInfo(listing.rentalObjectCode),
    ])

    if (!profileResult.ok) {
      return profileResult.err === 'not-found'
        ? endFailingProcess(
            log,
            CreateHousingNoteOfInterestErrorCodes.ApplicationProfileNotFound,
            403,
            `Applicant ${contactCode} has no application profile.`
          )
        : endFailingProcess(
            log,
            CreateHousingNoteOfInterestErrorCodes.InternalError,
            500,
            `The application profile of ${contactCode} could not be retrieved.`
          )
    }

    if (!apartmentInfoResult.ok) {
      return endFailingProcess(
        log,
        CreateHousingNoteOfInterestErrorCodes.InternalError,
        500,
        `Rental property info for ${listing.rentalObjectCode} could not be retrieved: ${apartmentInfoResult.err}`
      )
    }

    const numResidents =
      profileResult.data.numAdults + profileResult.data.numChildren
    if (
      !isAllowedNumResidents(
        apartmentInfoResult.data.roomTypeCode,
        numResidents
      )
    ) {
      return endFailingProcess(
        log,
        CreateHousingNoteOfInterestErrorCodes.TooManyResidents,
        403,
        `Household of ${numResidents} is too large for room type ${apartmentInfoResult.data.roomTypeCode}.`
      )
    }

    log.push(
      `Validering genomförd. Sökande godkänd för intresseanmälan på annons ${listingId}`
    )

    // Step 4. Create the applicant, or reactivate a withdrawn application
    const applicantResponse = await getApplicantByContactCodeAndListingId(
      contactCode,
      listing.id.toString()
    )
    if (!applicantResponse) {
      return endFailingProcess(
        log,
        CreateHousingNoteOfInterestErrorCodes.InternalError,
        500,
        `Existing application for ${contactCode} on listing ${listingId} could not be retrieved.`
      )
    }

    if (applicantResponse.status === HttpStatusCode.NotFound) {
      log.push(`Sökande har ingen intresseanmälan, skapar sökande.`)

      const applyResult = await applyForListing(
        createApplicantRequestBody(contact, APPLICATION_TYPE, listing)
      )
      if (applyResult.ok) {
        log.push(`Sökande skapad i onecore-leasing. Process avslutad.`)
        logger.debug(log)
        return {
          processStatus: ProcessStatus.successful,
          data: null,
          httpStatus: 201,
          response: {
            message: `Applicant ${contactCode} was added to listing ${listingId}`,
          },
        }
      }

      // The unique ContactCode + ListingId index caught a concurrent duplicate.
      if (applyResult.err === 'conflict') {
        return endFailingProcess(
          log,
          CreateHousingNoteOfInterestErrorCodes.AlreadyApplied,
          409,
          `Applicant ${contactCode} has already applied for listing ${listingId}.`
        )
      }

      return endFailingProcess(
        log,
        CreateHousingNoteOfInterestErrorCodes.InternalError,
        500,
        `Application could not be created: ${applyResult.err}`
      )
    }

    // getApplicantByContactCodeAndListingId is untyped (legacy axios adapter);
    // content is the leasing Applicant row.
    const existingApplicant = applicantResponse.data?.content
    if (applicantResponse.status !== HttpStatusCode.Ok || !existingApplicant) {
      return endFailingProcess(
        log,
        CreateHousingNoteOfInterestErrorCodes.InternalError,
        500,
        `Unexpected status ${applicantResponse.status} when reading the existing application of ${contactCode} on listing ${listingId}.`
      )
    }

    if (
      existingApplicant.status === ApplicantStatus.WithdrawnByUser ||
      existingApplicant.status === ApplicantStatus.WithdrawnByManager
    ) {
      log.push(
        `Sökande har tidigare återkallat sin intresseanmälan på annons ${listingId}. Återaktiverar.`
      )
      // Throws when leasing does not confirm the update, which ends in 500.
      await setApplicantStatusActive(
        existingApplicant.id,
        existingApplicant.contactCode,
        APPLICATION_TYPE
      )
      logger.debug(log)
      return {
        processStatus: ProcessStatus.successful,
        data: null,
        httpStatus: 200,
        response: {
          message: `Application of ${contactCode} on listing ${listingId} was reactivated`,
        },
      }
    }

    return endFailingProcess(
      log,
      CreateHousingNoteOfInterestErrorCodes.AlreadyApplied,
      409,
      `Applicant ${contactCode} has already applied for listing ${listingId}.`
    )
  } catch (err: unknown) {
    return endFailingProcess(
      log,
      CreateHousingNoteOfInterestErrorCodes.InternalError,
      500,
      `Create note of interest for housing failed: ${
        err instanceof Error ? err.message : String(err)
      }`,
      err
    )
  }
}

// Ends the process with a typed error. Expected outcomes (4xx) are logged at
// warn; real failures (5xx) are logged as errors and sent to the dev team.
const endFailingProcess = (
  log: string[],
  errorCode: CreateHousingNoteOfInterestErrorCodes,
  httpStatus: number,
  details: string,
  err?: unknown
): ProcessError<CreateHousingNoteOfInterestErrorCodes> => {
  log.push(details)
  logger.debug(log)

  if (httpStatus >= 500) {
    logger.error({ err, errorCode }, details)
    sendNotificationToRole(
      'dev',
      `Create Note of Interest for Housing - ${errorCode}`,
      log.join('\n')
    )
  } else {
    logger.warn({ errorCode }, details)
  }

  return makeProcessError(errorCode, httpStatus, { message: details })
}
