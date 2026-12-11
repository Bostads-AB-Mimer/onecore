import { loggedAxios as axios, logger } from '@onecore/utilities'
import {
  RentalObject,
  RentalObjectAvailabilityInfo,
  RentalObjectRent,
} from '@onecore/types'

import config from '../../common/config'
import { AdapterResult } from '../types'

const tenantsLeasesServiceUrl = config.tenantsLeasesService.url

const getParkingSpaceByCode = async (
  rentalObjectCode: string
): Promise<AdapterResult<RentalObject, 'not-found' | 'unknown'>> => {
  try {
    const response = await axios.get(
      `${tenantsLeasesServiceUrl}/parking-spaces/by-code/${rentalObjectCode}`
    )
    if (response.status === 404) {
      logger.error({ rentalObjectCode }, 'Parking space not found for code:')
      return { ok: false, err: 'not-found' }
    }
    return { ok: true, data: response.data.content }
  } catch (error) {
    logger.error(
      error,
      `Error retrieving rental object by code: ${rentalObjectCode}`
    )
    return { ok: false, err: 'unknown' }
  }
}

const getParkingSpaces = async (
  rentalObjectCodes?: string[]
): Promise<AdapterResult<RentalObject[], 'not-found' | 'unknown'>> => {
  try {
    const url = `${tenantsLeasesServiceUrl}/parking-spaces`

    const requestBody = rentalObjectCodes?.length
      ? { includeRentalObjectCodes: rentalObjectCodes }
      : undefined

    const response = await axios.post(url, requestBody)

    if (response.status === 404) {
      logger.error(
        `Parking space not found for codes: ${rentalObjectCodes?.join(', ')}`
      )
      return { ok: false, err: 'not-found' }
    }
    return { ok: true, data: response.data.content }
  } catch (error) {
    logger.error(
      error,
      `Error retrieving rental objects by codes ${rentalObjectCodes?.join(', ')}`
    )
    return { ok: false, err: 'unknown' }
  }
}

const getAllVacantParkingSpaces = async (): Promise<
  AdapterResult<RentalObject[], 'get-all-vacant-parking-spaces-failed'>
> => {
  try {
    const response = await axios.get(
      `${tenantsLeasesServiceUrl}/vacant-parkingspaces`
    )
    return { ok: true, data: response.data.content }
  } catch (error) {
    logger.error(error, 'Error fetching vacant-parkingspaces:')
    return { ok: false, err: 'get-all-vacant-parking-spaces-failed' }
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
  vacantFrom: string | null
  // End (yyyy-mm-dd) of the lease that ends last, also one already ended.
  lastLeaseEnd: string | null
  // The day that lease's tenant asked to move out (yyyy-mm-dd).
  preferredMoveOut: string | null
}

// Every parking space straight from Tenfast (via leasing), vacant or not.
const getParkingSpaceList = async (): Promise<
  AdapterResult<ParkingSpaceListItem[], 'get-parking-space-list-failed'>
> => {
  try {
    // Explicit validateStatus: the process-wide default (<500) would let a
    // 4xx through as success with no data.
    const response = await axios.get(
      `${tenantsLeasesServiceUrl}/parking-spaces/tenfast-list`,
      { validateStatus: (status) => status === 200 }
    )
    return { ok: true, data: response.data.content }
  } catch (error) {
    logger.error(error, 'Error fetching parking-spaces/tenfast-list:')
    return { ok: false, err: 'get-parking-space-list-failed' }
  }
}

const getRentalObjectAvailabilityByCode = async (
  rentalObjectCode: string,
  // The day to give the rent total for (yyyy-mm-dd). Left out gives the rent
  // of today.
  rentAt?: string
): Promise<
  AdapterResult<
    RentalObjectAvailabilityInfo,
    'availability-not-found' | 'invalid-rent-at' | 'unknown'
  >
> => {
  try {
    const response = await axios.get(
      `${tenantsLeasesServiceUrl}/rental-objects/by-code/${rentalObjectCode}/availability`,
      { params: { rentAt }, validateStatus: (status) => status < 500 }
    )
    if (response.status === 400) {
      logger.warn(
        { rentalObjectCode, rentAt },
        'leasing-adapter.getRentalObjectAvailabilityByCode: invalid rentAt'
      )
      return { ok: false, err: 'invalid-rent-at' }
    }
    if (response.status === 404) {
      logger.error(
        { rentalObjectCode },
        'Rental object availability not found for code:'
      )
      return { ok: false, err: 'availability-not-found' }
    }
    return { ok: true, data: response.data.content }
  } catch (error) {
    logger.error(
      error,
      `Error retrieving rental object availability by code: ${rentalObjectCode}`
    )
    return { ok: false, err: 'unknown' }
  }
}

const getRentalObjectRentByCode = async (
  rentalObjectCode: string
): Promise<
  AdapterResult<
    { rentalObjectCode: string; rent: RentalObjectRent },
    'not-found' | 'unknown'
  >
> => {
  try {
    const response = await axios.get(
      `${tenantsLeasesServiceUrl}/rental-objects/by-code/${rentalObjectCode}/rent`
    )
    if (response.status === 404) {
      return { ok: false, err: 'not-found' }
    }
    return { ok: true, data: response.data.content }
  } catch (error) {
    logger.error(
      error,
      `Error retrieving rental object rent by code: ${rentalObjectCode}`
    )
    return { ok: false, err: 'unknown' }
  }
}

const getRentalObjectLegacyRentByCode = async (
  rentalObjectCode: string
): Promise<
  AdapterResult<
    { rentalObjectCode: string; rent: RentalObjectRent },
    'not-found' | 'unknown'
  >
> => {
  try {
    const response = await axios.get(
      `${tenantsLeasesServiceUrl}/rental-objects/by-code/${rentalObjectCode}/rent-legacy`
    )
    if (response.status === 404) {
      return { ok: false, err: 'not-found' }
    }
    return { ok: true, data: response.data.content }
  } catch (error) {
    logger.error(
      error,
      `Error retrieving legacy rental object rent by code: ${rentalObjectCode}`
    )
    return { ok: false, err: 'unknown' }
  }
}

const getRentalObjectAvailabilities = async (
  rentalObjectCodes?: string[],
  // The day to give the rent total for (yyyy-mm-dd), per rental object code.
  // A code left out gets the rent of today.
  rentAtByRentalObjectCode?: Record<string, string>
): Promise<
  AdapterResult<
    RentalObjectAvailabilityInfo[],
    'availabilities-not-found' | 'invalid-request' | 'unknown'
  >
> => {
  try {
    const response = await axios.post(
      `${tenantsLeasesServiceUrl}/rental-objects/availabilities`,
      { rentalObjectCodes, rentAtByRentalObjectCode },
      { validateStatus: (status) => status < 500 }
    )
    if (response.status === 400) {
      logger.warn(
        {
          rentalObjectCodeCount: rentalObjectCodes?.length ?? 0,
          rentAtCount: Object.keys(rentAtByRentalObjectCode ?? {}).length,
        },
        'leasing-adapter.getRentalObjectAvailabilities: invalid request'
      )
      return { ok: false, err: 'invalid-request' }
    }
    if (response.status === 404) {
      logger.error(
        { rentalObjectCodes },
        'Rental object availabilities not found for codes:'
      )
      return { ok: false, err: 'availabilities-not-found' }
    }
    return { ok: true, data: response.data.content }
  } catch (error) {
    logger.error(
      error,
      `Error retrieving rental object availabilities by codes: ${rentalObjectCodes?.join(', ')}`
    )
    return { ok: false, err: 'unknown' }
  }
}

export {
  getAllVacantParkingSpaces,
  getParkingSpaceByCode,
  getParkingSpaceList,
  getParkingSpaces,
  getRentalObjectAvailabilityByCode,
  getRentalObjectAvailabilities,
  getRentalObjectLegacyRentByCode,
  getRentalObjectRentByCode,
}
