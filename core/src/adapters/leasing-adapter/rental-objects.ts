import { loggedAxios as axios, logger } from '@onecore/utilities'
import {
  leasing,
  RentalObject,
  RentalObjectAvailabilityInfo,
  RentalObjectRent,
} from '@onecore/types'
import { z } from 'zod'

import config from '../../common/config'
import { AdapterResult } from '../types'

const tenantsLeasesServiceUrl = config.tenantsLeasesService.url

const getParkingSpaceByCode = async (
  rentalObjectCode: string
): Promise<
  AdapterResult<RentalObject, 'not-found' | 'unavailable' | 'unknown'>
> => {
  try {
    const response = await axios.get(
      `${tenantsLeasesServiceUrl}/parking-spaces/by-code/${rentalObjectCode}`,
      { validateStatus: () => true }
    )
    if (response.status === 404) {
      logger.error({ rentalObjectCode }, 'Parking space not found for code:')
      return { ok: false, err: 'not-found' }
    }
    // Leasing couldn't fetch the rent and vacancy date for the parking space
    if (response.status === 503) {
      logger.error(
        { rentalObjectCode, error: response.data?.error },
        'leasing-adapter.getParkingSpaceByCode: availability unavailable'
      )
      return { ok: false, err: 'unavailable' }
    }
    if (response.status !== 200) {
      logger.error(
        { rentalObjectCode, status: response.status },
        'leasing-adapter.getParkingSpaceByCode: unexpected status'
      )
      return { ok: false, err: 'unknown' }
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

// The rent rows of up to one search page of rental objects, in one call.
// Codes leasing doesn't know are left out of the result.
const getRentRowsByRentalObjectCodes = async (
  rentalObjectCodes: string[]
): Promise<
  AdapterResult<
    leasing.v1.RentalObjectRentRows[],
    'bad-request' | 'unavailable' | 'unknown'
  >
> => {
  try {
    const response = await axios.post(
      `${tenantsLeasesServiceUrl}/rental-objects/rent-rows/batch`,
      { rentalObjectCodes },
      // leasing-adapter sets validateStatus (<500) for the whole process, so
      // set it here to read every status below ourselves.
      { validateStatus: () => true }
    )
    if (response.status === 200) {
      return {
        ok: true,
        data: z
          .object({ content: z.array(leasing.v1.RentalObjectRentRowsSchema) })
          .parse(response.data).content,
      }
    }
    if (response.status === 400) {
      logger.error(
        { status: response.status, error: response.data?.error },
        'leasing-adapter.getRentRowsByRentalObjectCodes: leasing rejected the request'
      )
      return { ok: false, err: 'bad-request' }
    }
    if (response.status === 503) {
      logger.error(
        { status: response.status, error: response.data?.error },
        'leasing-adapter.getRentRowsByRentalObjectCodes: Tenfast unavailable'
      )
      return { ok: false, err: 'unavailable' }
    }
    logger.error(
      { status: response.status, error: response.data?.error },
      'leasing-adapter.getRentRowsByRentalObjectCodes: unexpected status'
    )
    return { ok: false, err: 'unknown' }
  } catch (err: unknown) {
    // A network error means leasing couldn't be reached at all. A ZodError
    // means its answer couldn't be read.
    if (err instanceof z.ZodError) {
      logger.error(
        { errors: err.errors },
        'leasing-adapter.getRentRowsByRentalObjectCodes: response failed validation'
      )
      return { ok: false, err: 'unknown' }
    }
    logger.error(
      { error: err instanceof Error ? err.message : String(err) },
      'leasing-adapter.getRentRowsByRentalObjectCodes: leasing unreachable'
    )
    return { ok: false, err: 'unavailable' }
  }
}

export {
  getAllVacantParkingSpaces,
  getParkingSpaceByCode,
  getParkingSpaces,
  getRentalObjectAvailabilityByCode,
  getRentalObjectAvailabilities,
  getRentalObjectLegacyRentByCode,
  getRentalObjectRentByCode,
  getRentRowsByRentalObjectCodes,
}
