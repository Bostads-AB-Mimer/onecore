import {
  ApplicantStatus,
  CreateOfferApplicantParams,
  CreateOfferErrorCodes,
  DetailedApplicant,
  LeaseStatus,
  Listing,
  ListingStatus,
  OfferStatus,
} from '@onecore/types'
import { logger } from '@onecore/utilities'

import {
  ProcessResult,
  ProcessStatus,
  ProcessError,
} from '../../../common/types'
import * as leasingAdapter from '../../../adapters/leasing-adapter'
import * as utils from '../../../utils'
import * as communicationAdapter from '../../../adapters/communication-adapter'
import { makeProcessError, validateRentalRules } from '../utils'
import { sendNotificationToRole } from '../../../adapters/communication-adapter'
import config from '../../../common/config'
import { calculateVacantFrom } from '../../../common/helpers'

type CreateOfferError =
  | CreateOfferErrorCodes.NoListing
  | CreateOfferErrorCodes.ListingNotExpired
  | CreateOfferErrorCodes.RentalObjectNotVacant
  | CreateOfferErrorCodes.NoApplicants
  | CreateOfferErrorCodes.CreateOfferFailure
  | CreateOfferErrorCodes.UpdateApplicantStatusFailure
  | CreateOfferErrorCodes.NoContact
  | CreateOfferErrorCodes.SendEmailFailure
  | CreateOfferErrorCodes.Unknown

// PROCESS Part 2 - Create Offer for Scored Parking Space
// See DOCS_Create_Offer_for_Scored_Parking_Space.md for the full flow.
export const createOfferForInternalParkingSpace = async (
  listingId: number
): Promise<ProcessResult<null, CreateOfferError>> => {
  const log: string[] = [
    `Skapa erbjudande för intern bilplats`,
    `Tidpunkt: ${new Date().toISOString().substring(0, 16).replace('T', ' ')}`,
    `Erbjudande ska skapas för annons-ID ${listingId}`,
  ]

  try {
    const listingWithoutRentalObject =
      await leasingAdapter.getListingByListingId(listingId)
    if (!listingWithoutRentalObject) {
      return endFailingProcess(
        log,
        CreateOfferErrorCodes.NoListing,
        500,
        `Listing with id ${listingId} not found`
      )
    }

    const parkingSpacesResult = await leasingAdapter.getParkingSpaceByCode(
      listingWithoutRentalObject.rentalObjectCode
    )

    if (!parkingSpacesResult.ok) {
      if (parkingSpacesResult.err === 'unavailable') {
        return endFailingProcess(
          log,
          CreateOfferErrorCodes.ServiceUnavailable,
          503,
          `Rent and vacancy date for listing with id ${listingId} could not be fetched`
        )
      }
      return endFailingProcess(
        log,
        CreateOfferErrorCodes.NoListing,
        500,
        `RentalObject for listing with id ${listingId} not found`
      )
    }

    const listing = {
      ...listingWithoutRentalObject,
      rentalObject: parkingSpacesResult.data,
    }

    if (listing.status !== ListingStatus.Expired) {
      return endFailingProcess(
        log,
        CreateOfferErrorCodes.ListingNotExpired,
        500,
        `Listing with id ${listingId} not expired`
      )
    }

    const allApplicants =
      await leasingAdapter.getDetailedApplicantsByListingId(listingId)

    if (!allApplicants.ok) {
      return endFailingProcess(
        log,
        CreateOfferErrorCodes.Unknown,
        500,
        `Could not get applicants for listing with id ${listingId} - ${allApplicants.err}`
      )
    }

    // Without anyone to offer the parking space to, the listing is closed
    // whether or not the space is vacant. Checked before vacantFrom, or a
    // listing whose space is not vacant would stay expired and fail every run.
    if (!allApplicants.data.some(isOfferCandidate)) {
      return closeListingWithoutApplicants(listing.id, 'no-candidates', log)
    }

    if (!listing.rentalObject.availabilityInfo?.vacantFrom) {
      return endFailingProcess(
        log,
        CreateOfferErrorCodes.RentalObjectNotVacant,
        500,
        `Listing with id ${listingId} has no vacantFrom date`
      )
    }

    const { eligibleApplicant, disqualifiedIds } =
      await findAndDisqualifyIneligibleApplicant(
        listing,
        allApplicants.data,
        log
      )

    const activeApplicants = (
      await getActiveApplicants(allApplicants.data)
    ).filter(
      (a) => a.id !== eligibleApplicant?.id && !disqualifiedIds.includes(a.id)
    )

    if (!eligibleApplicant) {
      return closeListingWithoutApplicants(listing.id, 'none-eligible', log)
    }

    const getContact = await leasingAdapter.getContactByContactCode(
      eligibleApplicant.contactCode
    )
    if (!getContact.ok) {
      return endFailingProcess(
        log,
        CreateOfferErrorCodes.NoContact,
        500,
        `Could not find contact ${eligibleApplicant.contactCode}`
      )
    }

    const contact = getContact.data

    const updatedApplicant: DetailedApplicant = {
      ...eligibleApplicant,
      status: ApplicantStatus.Offered,
    }

    const offerExpiresDate = utils.date.addBusinessDays(new Date(), 3)
    // Set swedish time (CET/CEST) 23:59:59
    offerExpiresDate.setHours(23, 59, 59, 0)
    // Convert to UTC time
    const utcOfferExpiresDate = new Date(
      offerExpiresDate.getTime() - offerExpiresDate.getTimezoneOffset() * 60000
    )

    const offer = await leasingAdapter.createOffer({
      applicantId: eligibleApplicant.id,
      expiresAt: utcOfferExpiresDate,
      sentAt: new Date(),
      listingId: listing.id,
      status: OfferStatus.Active,
      selectedApplicants: [updatedApplicant, ...activeApplicants].map(
        mapDetailedApplicantsToCreateOfferSelectedApplicants
      ),
    })

    if (!offer.ok) {
      return endFailingProcess(
        log,
        CreateOfferErrorCodes.CreateOfferFailure,
        500,
        `Create Offer failed`
      )
    }

    log.push(`Created offer ${offer.data.id}`)

    if (!contact.emailAddress) {
      log.push(`Contact ${contact.contactCode} has no email address`)
      logger.error(
        {
          contactCode: contact.contactCode,
          listingId: listing.id,
          rentalObjectCode: listing.rentalObjectCode,
        },
        `Contact has no email address - cannot send parking space offer email`
      )
    } else {
      const acceptEmailResult =
        await communicationAdapter.sendParkingSpaceOfferEmail({
          to: contact.emailAddress,
          contactCode: contact.contactCode,
          subject: 'Erbjudande om bilplats',
          text: 'Erbjudande om bilplats',
          address: listing.rentalObject.address,
          firstName: eligibleApplicant.name
            ? extractApplicantFirstName(eligibleApplicant.name)
            : '',
          availableFrom: calculateVacantFrom(listing).toISOString(),
          deadlineDate: new Date(offer.data.expiresAt).toISOString(),
          rent: String(
            listing.rentalObject.availabilityInfo?.rent?.amount ?? ''
          ),
          type: listing.rentalObject.objectTypeCaption ?? '',
          parkingSpaceId: listing.rentalObjectCode,
          objectId: listing.id.toString(),
          applicationType:
            eligibleApplicant.applicationType &&
            eligibleApplicant.applicationType === 'Replace'
              ? 'Replace'
              : 'Additional',
          offerURL: constructOfferURL(offer.data.id),
        })
      if (!acceptEmailResult.ok) {
        log.push(
          `Send Parking Space Offer Email to ${contact.emailAddress} failed with error: ${acceptEmailResult.err}`
        )
        logger.error(
          {
            error: acceptEmailResult.err,
            email: contact.emailAddress,
            listingId: listing.id,
            rentalObjectCode: listing.rentalObjectCode,
          },
          'Send Parking Space Offer Email to applicant failed'
        )
      }
    }

    return {
      processStatus: ProcessStatus.successful,
      httpStatus: 200,
      data: null,
    }
  } catch (err) {
    return endFailingProcess(
      log,
      CreateOfferErrorCodes.Unknown,
      500,
      `Create Offer failed - unknown error`,
      err
    )
  }
}

async function getActiveApplicants(applicants: DetailedApplicant[]) {
  //filter out applicants that are not active and include applicants without priority
  return applicants.filter((a): a is DetailedApplicant => {
    return a.status === ApplicantStatus.Active
  })
}

// Check if applicant is eligible for renting in area with specific rental rules and for the specific property with its rental rules. If any of the validations fail, the applicant is not eligible for the offer.
export async function validateEligibilityAndDisqualifyIfNot(
  listing: Listing,
  applicant: DetailedApplicant,
  log: string[]
) {
  const [validationResultResArea, validationResultProperty] = await Promise.all(
    [
      leasingAdapter.validateResidentialAreaRentalRules(
        applicant.contactCode,
        listing.rentalObject.residentialAreaCode
      ),
      leasingAdapter.validatePropertyRentalRules(
        applicant.contactCode,
        listing.rentalObjectCode
      ),
    ]
  ).then((results) =>
    results.map((res) => validateRentalRules(res, applicant.applicationType))
  )

  if (!validationResultResArea.ok || !validationResultProperty.ok) {
    // Set in-memory regardless of whether the remote update below succeeds:
    // this applicant failed validation and must not be treated as an active
    // candidate for the offer currently being built, even if persisting
    // their Disqualified status fails (logged, not retried).
    applicant.status = ApplicantStatus.Disqualified

    try {
      await leasingAdapter.updateApplicantStatus({
        applicantId: applicant.id,
        contactCode: applicant.contactCode,
        status: ApplicantStatus.Disqualified,
      })
      log.push(
        `Updated status for disqualified applicant ${applicant.id} due to failing rental rules validation`
      )
    } catch (_err) {
      if (_err instanceof Error) {
        log.push(
          _err.message ??
            `Unknown error updating disqualified applicant status for applicant ${applicant.id}`
        )
        logger.debug(log)
      }
      logger.error(
        {
          error: _err,
          applicantId: applicant.id,
          listingId: listing.id,
          rentalObjectCode: listing.rentalObjectCode,
        },
        'Error updating disqualified applicant status'
      )
    }
    return false
  }

  return true
}

// An applicant who can get the offer if they pass the rental rules: active and
// with a priority.
const isOfferCandidate = (a: DetailedApplicant) =>
  a.priority !== null && a.status === ApplicantStatus.Active

// Closes a listing that has no one to offer the parking space to. The reason
// is logged to tell the two paths apart: no active applicant with a priority
// at all (checked before vacantFrom), or none that passed the rental rules.
async function closeListingWithoutApplicants(
  listingId: number,
  reason: 'no-candidates' | 'none-eligible',
  log: string[]
): Promise<ProcessError> {
  const updateListingStatus = await leasingAdapter.updateListingStatus(
    listingId,
    ListingStatus.Closed
  )

  if (!updateListingStatus.ok) {
    return endFailingProcess(
      log,
      CreateOfferErrorCodes.UpdateListingStatusFailure,
      500,
      `Error updating listing status to Closed.`
    )
  }

  logger.info(
    { listingId, reason },
    'No eligible applicant found, no offer created.'
  )
  return makeProcessError(CreateOfferErrorCodes.NoApplicants, 404, {
    message: 'No eligible applicant found, no offer created.',
  })
}

// Finds the first applicant who has a priority and is active and is also eligible for offer based on rental rules validation
async function findAndDisqualifyIneligibleApplicant(
  listing: Listing,
  applicants: DetailedApplicant[],
  log: string[]
): Promise<{
  eligibleApplicant: DetailedApplicant | undefined
  disqualifiedIds: number[]
}> {
  const disqualifiedIds: number[] = []
  for (const a of applicants) {
    if (isOfferCandidate(a)) {
      if (await validateEligibilityAndDisqualifyIfNot(listing, a, log)) {
        return { eligibleApplicant: a, disqualifiedIds }
      }
      disqualifiedIds.push(a.id)
    }
  }
  return { eligibleApplicant: undefined, disqualifiedIds }
}

// Ends a process gracefully by debugging log, logging the error, sending the error to the dev team and return a process error with the error code and details
const endFailingProcess = (
  log: any[],
  processErrorCode: string,
  httpStatus: number,
  details: string,
  error?: any
): ProcessError => {
  log.push(details)
  if (error) log.push(error)

  logger.debug(log)
  logger.error({ err: error, errorCode: processErrorCode }, details)

  sendNotificationToRole(
    'dev',
    `Create Offer - ${processErrorCode}`,
    log.join('\n')
  )

  return makeProcessError(processErrorCode, httpStatus, { message: details })
}

function mapDetailedApplicantsToCreateOfferSelectedApplicants(
  a: DetailedApplicant
): CreateOfferApplicantParams {
  return {
    listingId: a.listingId,
    applicantId: a.id,
    priority: a.priority,
    status: a.status,
    address: a.address ? `${a.address.street} ${a.address.city}` : '',
    applicationType: a.applicationType
      ? (a.applicationType as 'Replace' | 'Additional')
      : 'Additional', //TODO: Fix this
    queuePoints: a.queuePoints,
    hasParkingSpace: Boolean(
      a.parkingSpaceContracts?.filter(
        (l: any) =>
          l.status == LeaseStatus.Current || l.status == LeaseStatus.Upcoming
      ).length
    ),
    // TODO: Ended is not a good fallback here
    // because if the applicant doesnt have at least one current or upcoming
    // contract they can't apply in the first place.
    // But we don't have a good way of determining that at the moment
    housingLeaseStatus: a.upcomingHousingContract
      ? a.upcomingHousingContract.status
      : a.currentHousingContract
        ? a.currentHousingContract.status
        : LeaseStatus.Ended,
  }
}

function extractApplicantFirstName(name: string): string {
  const fullName = name.split(' ')
  return fullName[1] //return first name due to format "lastname, firstname"
}

function constructOfferURL(offerId: number): string {
  return `${config.minaSidor.url}/mina-sidor/erbjudanden/detalj?e=${offerId}&s=onecore`
}
