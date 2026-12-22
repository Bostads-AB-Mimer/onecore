import axios, { AxiosResponse, HttpStatusCode } from 'axios'
import { ApplicantStatus, ListingStatus, WaitingListType } from '@onecore/types'

import * as leasingAdapter from '../../../adapters/leasing-adapter'
import * as propertyManagementAdapter from '../../../adapters/property-management-adapter'
import * as communicationAdapter from '../../../adapters/communication-adapter'
import { ProcessStatus } from '../../../common/types'
import * as factory from '../../../../test/factories'
import { createNoteOfInterestForHousing } from '../create-note-of-interest'

const LISTING_ID = 42
const CONTACT_CODE = 'P123456'
const DAY_MS = 24 * 60 * 60 * 1000

const createAxiosResponse = <T>(status: number, data: T): AxiosResponse<T> => ({
  status,
  statusText: '',
  headers: {},
  config: { headers: new axios.AxiosHeaders() },
  data,
})

const buildLiveApartmentListing = () =>
  factory.listing.build({
    id: LISTING_ID,
    rentalObjectCode: '306-001-01-0101',
    listingCategory: 'APARTMENT',
    status: ListingStatus.Active,
    publishedFrom: new Date(Date.now() - DAY_MS),
    publishedTo: new Date(Date.now() + DAY_MS),
  })

const buildContactInHousingQueue = () =>
  factory.contact.build({
    contactCode: CONTACT_CODE,
    fullName: 'Anna Andersson',
    nationalRegistrationNumber: '198001011234',
    housingWaitingList: {
      queuePoints: 120,
      queueTime: new Date('2024-01-01T00:00:00.000Z'),
      type: WaitingListType.Housing,
    },
  })

describe('createNoteOfInterestForHousing', () => {
  let getListingSpy: jest.SpyInstance
  let getContactSpy: jest.SpyInstance
  let getProfileSpy: jest.SpyInstance
  let getApartmentInfoSpy: jest.SpyInstance
  let getApplicantSpy: jest.SpyInstance
  let applyForListingSpy: jest.SpyInstance
  let setApplicantStatusActiveSpy: jest.SpyInstance
  let addApplicantToWaitingListSpy: jest.SpyInstance

  beforeEach(() => {
    jest.restoreAllMocks()

    getListingSpy = jest
      .spyOn(leasingAdapter, 'getListingByListingId')
      .mockResolvedValue(buildLiveApartmentListing())
    getContactSpy = jest
      .spyOn(leasingAdapter, 'getContactByContactCode')
      .mockResolvedValue({ ok: true, data: buildContactInHousingQueue() })
    getProfileSpy = jest
      .spyOn(leasingAdapter, 'getApplicationProfileByContactCode')
      .mockResolvedValue({
        ok: true,
        data: factory.applicationProfile.build({
          contactCode: CONTACT_CODE,
          numAdults: 2,
          numChildren: 1,
        }),
      })
    getApartmentInfoSpy = jest
      .spyOn(propertyManagementAdapter, 'getApartmentRentalPropertyInfo')
      .mockResolvedValue({
        ok: true,
        data: factory.apartmentInfo.build({ roomTypeCode: '2RK' }),
      })
    getApplicantSpy = jest
      .spyOn(leasingAdapter, 'getApplicantByContactCodeAndListingId')
      .mockResolvedValue(
        createAxiosResponse(HttpStatusCode.NotFound, { content: undefined })
      )
    applyForListingSpy = jest
      .spyOn(leasingAdapter, 'applyForListing')
      .mockResolvedValue({
        ok: true,
        data: factory.applicant.build({
          contactCode: CONTACT_CODE,
          listingId: LISTING_ID,
        }),
      })
    setApplicantStatusActiveSpy = jest
      .spyOn(leasingAdapter, 'setApplicantStatusActive')
      .mockResolvedValue({})
    addApplicantToWaitingListSpy = jest.spyOn(
      leasingAdapter,
      'addApplicantToWaitingList'
    )
    jest
      .spyOn(communicationAdapter, 'sendNotificationToRole')
      .mockResolvedValue({})
  })

  describe('stops before applying', () => {
    it.each([
      {
        name: 'the listing does not exist',
        arrange: () => getListingSpy.mockResolvedValue(undefined),
        httpStatus: 404,
        error: 'listing-not-found',
      },
      {
        name: 'the listing is a parking space',
        arrange: () =>
          getListingSpy.mockResolvedValue({
            ...buildLiveApartmentListing(),
            listingCategory: 'PARKING_SPACE',
          }),
        httpStatus: 404,
        error: 'listing-not-found',
      },
      {
        name: 'the listing is a Draft',
        arrange: () =>
          getListingSpy.mockResolvedValue({
            ...buildLiveApartmentListing(),
            status: ListingStatus.Draft,
          }),
        httpStatus: 400,
        error: 'listing-not-published',
      },
      {
        name: 'the listing is published from tomorrow',
        arrange: () =>
          getListingSpy.mockResolvedValue({
            ...buildLiveApartmentListing(),
            publishedFrom: new Date(Date.now() + DAY_MS),
          }),
        httpStatus: 400,
        error: 'listing-not-published',
      },
      {
        name: 'the listing was published until yesterday',
        arrange: () =>
          getListingSpy.mockResolvedValue({
            ...buildLiveApartmentListing(),
            publishedFrom: new Date(Date.now() - 10 * DAY_MS),
            publishedTo: new Date(Date.now() - DAY_MS),
          }),
        httpStatus: 400,
        error: 'listing-not-published',
      },
      {
        name: 'the contact is unknown',
        arrange: () =>
          getContactSpy.mockResolvedValue({ ok: false, err: 'not-found' }),
        httpStatus: 404,
        error: 'applicant-not-found',
      },
      {
        name: 'the contact is not in the housing queue',
        arrange: () =>
          getContactSpy.mockResolvedValue({
            ok: true,
            data: {
              ...buildContactInHousingQueue(),
              housingWaitingList: undefined,
            },
          }),
        httpStatus: 403,
        error: 'not-in-housing-queue',
      },
      {
        name: 'the household is too large for the room type (5 on 2RK)',
        arrange: () =>
          getProfileSpy.mockResolvedValue({
            ok: true,
            data: factory.applicationProfile.build({
              contactCode: CONTACT_CODE,
              numAdults: 2,
              numChildren: 3,
            }),
          }),
        httpStatus: 403,
        error: 'too-many-residents',
      },
      {
        name: 'the contact has no application profile',
        arrange: () =>
          getProfileSpy.mockResolvedValue({ ok: false, err: 'not-found' }),
        httpStatus: 403,
        error: 'application-profile-not-found',
      },
      {
        name: 'the application profile read fails',
        arrange: () =>
          getProfileSpy.mockResolvedValue({ ok: false, err: 'unknown' }),
        httpStatus: 500,
        error: 'internal-error',
      },
    ])(
      'returns $httpStatus $error when $name',
      async ({ arrange, httpStatus, error }) => {
        arrange()

        const result = await createNoteOfInterestForHousing(
          LISTING_ID,
          CONTACT_CODE
        )

        expect(result).toMatchObject({
          processStatus: ProcessStatus.failed,
          httpStatus,
          error,
        })
        expect(applyForListingSpy).not.toHaveBeenCalled()
        expect(setApplicantStatusActiveSpy).not.toHaveBeenCalled()
        expect(addApplicantToWaitingListSpy).not.toHaveBeenCalled()
      }
    )
  })

  it('adds a new applicant as Active and Additional and returns 201', async () => {
    const result = await createNoteOfInterestForHousing(
      LISTING_ID,
      CONTACT_CODE
    )

    expect(result).toMatchObject({
      processStatus: ProcessStatus.successful,
      httpStatus: 201,
    })
    expect(applyForListingSpy).toHaveBeenCalledTimes(1)
    expect(applyForListingSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        contactCode: CONTACT_CODE,
        name: 'Anna Andersson',
        nationalRegistrationNumber: '198001011234',
        listingId: LISTING_ID,
        applicationType: 'Additional',
        status: ApplicantStatus.Active,
      })
    )
    expect(addApplicantToWaitingListSpy).not.toHaveBeenCalled()
  })

  it('adds the applicant when the room type has no residents limit', async () => {
    getApartmentInfoSpy.mockResolvedValue({
      ok: true,
      data: factory.apartmentInfo.build({ roomTypeCode: 'UNKNOWN' }),
    })
    getProfileSpy.mockResolvedValue({
      ok: true,
      data: factory.applicationProfile.build({
        contactCode: CONTACT_CODE,
        numAdults: 4,
        numChildren: 6,
      }),
    })

    const result = await createNoteOfInterestForHousing(
      LISTING_ID,
      CONTACT_CODE
    )

    expect(result).toMatchObject({
      processStatus: ProcessStatus.successful,
      httpStatus: 201,
    })
    expect(applyForListingSpy).toHaveBeenCalledTimes(1)
  })

  it('returns 409 already-applied when the contact is already an active applicant', async () => {
    getApplicantSpy.mockResolvedValue(
      createAxiosResponse(HttpStatusCode.Ok, {
        content: factory.applicant.build({
          id: 7,
          contactCode: CONTACT_CODE,
          listingId: LISTING_ID,
          status: ApplicantStatus.Active,
        }),
      })
    )

    const result = await createNoteOfInterestForHousing(
      LISTING_ID,
      CONTACT_CODE
    )

    expect(result).toMatchObject({
      processStatus: ProcessStatus.failed,
      httpStatus: 409,
      error: 'already-applied',
    })
    expect(applyForListingSpy).not.toHaveBeenCalled()
    expect(setApplicantStatusActiveSpy).not.toHaveBeenCalled()
  })

  it('reactivates an application withdrawn by a manager and returns 200', async () => {
    getApplicantSpy.mockResolvedValue(
      createAxiosResponse(HttpStatusCode.Ok, {
        content: factory.applicant.build({
          id: 7,
          contactCode: CONTACT_CODE,
          listingId: LISTING_ID,
          status: ApplicantStatus.WithdrawnByManager,
        }),
      })
    )

    const result = await createNoteOfInterestForHousing(
      LISTING_ID,
      CONTACT_CODE
    )

    expect(result).toMatchObject({
      processStatus: ProcessStatus.successful,
      httpStatus: 200,
    })
    expect(setApplicantStatusActiveSpy).toHaveBeenCalledTimes(1)
    expect(setApplicantStatusActiveSpy.mock.calls[0].slice(0, 2)).toEqual([
      7,
      CONTACT_CODE,
    ])
    expect(applyForListingSpy).not.toHaveBeenCalled()
  })

  it.each([
    { applyErr: 'conflict', httpStatus: 409, error: 'already-applied' },
    { applyErr: 'unknown', httpStatus: 500, error: 'internal-error' },
  ])(
    'returns $httpStatus $error when applying fails with $applyErr',
    async ({ applyErr, httpStatus, error }) => {
      applyForListingSpy.mockResolvedValue({ ok: false, err: applyErr })

      const result = await createNoteOfInterestForHousing(
        LISTING_ID,
        CONTACT_CODE
      )

      expect(result).toMatchObject({
        processStatus: ProcessStatus.failed,
        httpStatus,
        error,
      })
    }
  )
})
