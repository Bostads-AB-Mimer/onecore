import { logger, PaginatedResponse } from '@onecore/utilities'
import { property } from '@onecore/types'
import createClient from 'openapi-fetch'
import axios from 'axios'

import { AdapterResult } from '../types'
import { components, paths } from './generated/api-types'

import config from '../../common/config'

type RentalBlockWithRentalObject =
  components['schemas']['RentalBlockWithRentalObject']

type QueryParams = Record<string, string | string[] | undefined>

const client = () =>
  createClient<paths>({
    baseUrl: config.propertyBaseService.url,
    headers: {
      'Content-Type': 'application/json',
    },
  })

type SearchPropertiesResponse = components['schemas']['Property'][]

export async function searchProperties(
  q: string
): Promise<AdapterResult<SearchPropertiesResponse, 'unknown'>> {
  try {
    const response = await client().GET('/properties/search', {
      params: { query: { q } },
    })

    if (response.data) {
      return { ok: true, data: response.data.content ?? [] }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, '@onecore/property-adapter.searchProperties')
    return { ok: false, err: 'unknown' }
  }
}

type SearchBuildingsResponse = components['schemas']['Building'][]

export async function searchBuildings(
  q: string
): Promise<AdapterResult<SearchBuildingsResponse, 'unknown'>> {
  try {
    const response = await client().GET('/buildings/search', {
      params: { query: { q } },
    })

    if (response.data) {
      return { ok: true, data: response.data.content ?? [] }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, '@onecore/property-adapter.searchBuildings')
    return { ok: false, err: 'unknown' }
  }
}

type SearchResidencesResponse = components['schemas']['ResidenceSearchResult'][]

export async function searchResidences(
  q: string
): Promise<AdapterResult<SearchResidencesResponse, 'unknown'>> {
  try {
    const response = await client().GET('/residences/search', {
      params: { query: { q } },
    })

    if (response.data) {
      return { ok: true, data: response.data.content ?? [] }
    }

    throw { ok: false, err: 'missing response data invariant' }
  } catch (err) {
    logger.error({ err }, '@onecore/property-adapter.searchResidences')
    return { ok: false, err: 'unknown' }
  }
}

type SearchStaircasesResponse = components['schemas']['Staircase'][]

export async function searchStaircases(
  q: string
): Promise<AdapterResult<SearchStaircasesResponse, 'staircase-search-failed'>> {
  try {
    const response = await client().GET('/staircases/search', {
      params: { query: { q } },
    })

    if (response.data) {
      return { ok: true, data: response.data.content ?? [] }
    }

    return { ok: false, err: 'staircase-search-failed' }
  } catch (err) {
    logger.error({ err }, '@onecore/property-adapter.searchStaircases')
    return { ok: false, err: 'staircase-search-failed' }
  }
}

type GetBuildingsResponse = components['schemas']['Building'][]

export async function getBuildings(
  propertyCode: string
): Promise<AdapterResult<GetBuildingsResponse, 'unknown'>> {
  try {
    const fetchResponse = await client().GET('/buildings', {
      params: { query: { propertyCode } },
    })

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, '@onecore/property-adapter.getBuildings')
    return { ok: false, err: 'unknown' }
  }
}

type GetBuildingResponse = components['schemas']['Building']

export async function getBuildingById(
  buildingId: string
): Promise<AdapterResult<GetBuildingResponse, 'not-found' | 'unknown'>> {
  try {
    const fetchResponse = await client().GET('/buildings/{id}', {
      params: { path: { id: buildingId } },
    })

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    if (fetchResponse.response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, '@onecore/property-adapter.getBuildingById')
    return { ok: false, err: 'unknown' }
  }
}

export async function getBuildingByCode(
  buildingCode: string
): Promise<AdapterResult<GetBuildingResponse, 'not-found' | 'unknown'>> {
  try {
    const fetchResponse = await client().GET(
      '/buildings/by-building-code/{buildingCode}',
      {
        params: { path: { buildingCode } },
      }
    )

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    if (fetchResponse.response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, '@onecore/property-adapter.getBuilding')
    return { ok: false, err: 'unknown' }
  }
}

type GetCompaniesResponse = components['schemas']['Company'][]

export async function getCompanies(): Promise<
  AdapterResult<GetCompaniesResponse, 'unknown'>
> {
  try {
    const fetchResponse = await client().GET('/companies')

    if (fetchResponse.data?.content) {
      return {
        ok: true,
        data: fetchResponse.data.content,
      }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error(err, '@onecore/property-adapter.getCompanies')
    return { ok: false, err: 'unknown' }
  }
}

type GetCompanyByOrganizationNumberResponse =
  components['schemas']['CompanyDetails']

export async function getCompanyByOrganizationNumber(
  organizationNumber: string
): Promise<
  AdapterResult<GetCompanyByOrganizationNumberResponse, 'not-found' | 'unknown'>
> {
  try {
    const fetchResponse = await client().GET(
      '/companies/{organizationNumber}',
      {
        params: { path: { organizationNumber } },
      }
    )

    if (fetchResponse.data?.content) {
      return {
        ok: true,
        data: fetchResponse.data.content,
      }
    }

    if (fetchResponse.response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error(
      err,
      '@onecore/property-adapter.getCompanyByOrganizationNumber'
    )
    return { ok: false, err: 'unknown' }
  }
}

type GetPropertiesResponse = components['schemas']['Property'][]

export async function getProperties(
  companyCode: string,
  tract?: string
): Promise<AdapterResult<GetPropertiesResponse, 'unknown'>> {
  try {
    const fetchResponse = await client().GET('/properties', {
      params: { query: { companyCode, tract } },
    })

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, '@onecore/property-adapter.getProperties')
    return { ok: false, err: 'unknown' }
  }
}

type GetPropertyDetailsResponse = components['schemas']['PropertyDetails']

export async function getPropertyDetails(
  propertyCode: string
): Promise<AdapterResult<GetPropertyDetailsResponse, 'not-found' | 'unknown'>> {
  try {
    const fetchResponse = await client().GET('/properties/{code}', {
      params: { path: { code: propertyCode } },
    })

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    if (fetchResponse.response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    throw new Error(
      `Unexpected response status: ${fetchResponse.response.status}`
    )
  } catch (err) {
    logger.error({ err }, '@onecore/property-adapter.getPropertyDetails')
    return { ok: false, err: 'unknown' }
  }
}

export type PropertyKvvAreaLink = {
  propertyCode: string
  kvvAreaId: string
  updatedAt: string
  updatedBy: string | null
}

export async function updatePropertyKvvArea(
  propertyCode: string,
  body: { kvvAreaId: string; updatedBy?: string | null }
): Promise<
  AdapterResult<
    PropertyKvvAreaLink,
    'property-not-found' | 'kvv-area-not-found' | 'unknown'
  >
> {
  try {
    const response = await client().PUT('/properties/{code}/kvv-area', {
      params: { path: { code: propertyCode } },
      body: {
        kvvAreaId: body.kvvAreaId,
        ...(body.updatedBy ? { updatedBy: body.updatedBy } : {}),
      },
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 404) {
      // services/property emits a discriminator `code` on 404 bodies. Switching
      // on it keeps us decoupled from the human-readable `reason` text.
      const errBody = response.error as { code?: string } | undefined
      if (errBody?.code === 'KVV_AREA_NOT_FOUND') {
        return { ok: false, err: 'kvv-area-not-found' }
      }
      return { ok: false, err: 'property-not-found' }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, '@onecore/property-adapter.updatePropertyKvvArea')
    return { ok: false, err: 'unknown' }
  }
}

type GetResidencesResponse = components['schemas']['Residence'][]

export async function getResidences(
  buildingCode: string,
  staircaseCode?: string
): Promise<AdapterResult<GetResidencesResponse, 'unknown'>> {
  try {
    const fetchResponse = await client().GET('/residences', {
      params: { query: { buildingCode, staircaseCode } },
    })

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, '@onecore/property-adapter.getResidences')
    return { ok: false, err: 'unknown' }
  }
}

type GetResidenceByRentalIdResponse =
  components['schemas']['GetResidenceByRentalIdResponse']['content']

export async function getResidenceByRentalId(
  rentalId: string
): Promise<
  AdapterResult<GetResidenceByRentalIdResponse, 'not-found' | 'unknown'>
> {
  try {
    const fetchResponse = await client().GET(
      '/residences/rental-id/{rentalId}',
      {
        params: { path: { rentalId: rentalId } },
      }
    )

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    if (fetchResponse.response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    throw new Error(
      `Unexpected response status: ${fetchResponse.response.status}`
    )
  } catch (err) {
    logger.error({ err }, '@onecore/property-adapter.getResidenceByRentalId')
    return { ok: false, err: 'unknown' }
  }
}

export async function getResidenceMedia(
  rentalId: string
): Promise<
  AdapterResult<
    property.ResidenceMedia,
    'invalid-rental-id' | 'media-unavailable' | 'unknown'
  >
> {
  try {
    const fetchResponse = await client().GET(
      '/residences/rental-id/{rentalId}/media',
      {
        params: { path: { rentalId } },
      }
    )

    if (fetchResponse.data?.content) {
      return {
        ok: true,
        data: property.ResidenceMediaSchema.parse(fetchResponse.data.content),
      }
    }

    if (fetchResponse.response.status === 400) {
      return { ok: false, err: 'invalid-rental-id' }
    }

    if (fetchResponse.response.status === 503) {
      return { ok: false, err: 'media-unavailable' }
    }

    throw new Error(
      `Unexpected response status: ${fetchResponse.response.status}`
    )
  } catch (err) {
    logger.error({ err }, '@onecore/property-adapter.getResidenceMedia')
    return { ok: false, err: 'unknown' }
  }
}

export async function updateMalarEnergiFacilityId(
  rentalId: string,
  body: property.UpdateMalarEnergiFacilityIdRequest
): Promise<
  AdapterResult<
    property.UpdateMalarEnergiFacilityIdResponse,
    'not-found' | 'unknown'
  >
> {
  try {
    const fetchResponse = await client().PUT(
      '/residences/rental-id/{rentalId}/malar-energi-facility-id',
      {
        params: { path: { rentalId } },
        body,
      }
    )

    if (fetchResponse.data?.content) {
      return {
        ok: true,
        data: {
          malarEnergiFacilityId:
            fetchResponse.data.content.malarEnergiFacilityId ??
            body.malarEnergiFacilityId,
        },
      }
    }

    if (fetchResponse.response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error(
      { err },
      '@onecore/property-adapter.updateMalarEnergiFacilityId'
    )
    return { ok: false, err: 'unknown' }
  }
}

type GetStaircasesResponse = components['schemas']['Staircase'][]

export async function getStaircases(
  buildingCode: string,
  staircaseCode?: string
): Promise<AdapterResult<GetStaircasesResponse, 'not-found' | 'unknown'>> {
  try {
    const fetchResponse = await client().GET('/staircases', {
      params: { query: { buildingCode, staircaseCode } },
    })

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, '@onecore/property-adapter.getStaircases')
    return { ok: false, err: 'unknown' }
  }
}

type GetRoomsResponse = components['schemas']['Room'][]

export async function getRooms(
  rentalId: string,
  roomCode?: string
): Promise<AdapterResult<GetRoomsResponse, 'unknown'>> {
  try {
    const fetchResponse = await client().GET('/rooms', {
      params: { query: { rentalId, roomCode } },
    })

    if (!fetchResponse.data?.content) {
      throw { ok: false, err: 'unknown' }
    }

    return { ok: true, data: fetchResponse.data.content }
  } catch (err) {
    logger.error({ err }, '@onecore/property-adapter.getRooms')
    return { ok: false, err: 'unknown' }
  }
}

export async function getRoomsByFacilityId(
  facilityId: string
): Promise<AdapterResult<GetRoomsResponse, 'unknown'>> {
  try {
    const fetchResponse = await client().GET(
      '/rooms/by-facility-id/{facilityId}',
      {
        params: { path: { facilityId } },
      }
    )

    if (!fetchResponse.data?.content) {
      throw { ok: false, err: 'unknown' }
    }

    return { ok: true, data: fetchResponse.data.content }
  } catch (err) {
    logger.error({ err }, '@onecore/property-adapter.getRoomsByFacilityId')
    return { ok: false, err: 'unknown' }
  }
}

type SearchParkingSpacesResponse =
  components['schemas']['ParkingSpaceSearchResult'][]

export async function searchParkingSpaces(
  q: string
): Promise<AdapterResult<SearchParkingSpacesResponse, 'unknown'>> {
  const response = await client().GET('/parking-spaces/search', {
    params: { query: { q } },
  })
  if (response.data) {
    return { ok: true, data: response.data.content ?? [] }
  }
  throw { ok: false, err: 'missing response data invariant' }
}

type SearchFacilitiesResponse = components['schemas']['FacilitySearchResult'][]

export async function searchFacilities(
  q: string
): Promise<AdapterResult<SearchFacilitiesResponse, 'unknown'>> {
  const response = await client().GET('/facilities/search', {
    params: { query: { q } },
  })
  if (response.data) {
    return { ok: true, data: response.data.content ?? [] }
  }
  throw { ok: false, err: 'missing response data invariant' }
}

type SearchMaintenanceUnitsResponse = components['schemas']['MaintenanceUnit'][]

export async function searchMaintenanceUnits(
  q: string
): Promise<AdapterResult<SearchMaintenanceUnitsResponse, 'unknown'>> {
  const response = await client().GET('/maintenance-units/search', {
    params: { query: { q } },
  })
  if (response.data) {
    return { ok: true, data: response.data.content ?? [] }
  }
  throw { ok: false, err: 'missing response data invariant' }
}

type GetParkingSpaceResponse = components['schemas']['ParkingSpace']

export async function getParkingSpaceByRentalId(
  rentalId: string
): Promise<AdapterResult<GetParkingSpaceResponse, 'not-found' | 'unknown'>> {
  try {
    const response = await client().GET('/parking-spaces/by-rental-id/{id}', {
      params: { path: { id: rentalId } },
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }
    if (response.response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, '@onecore/property-adapter.getParkingSpaceByRentalId')
    return { ok: false, err: 'unknown' }
  }
}

type GetMaintenanceUnitsByRentalPropertyIdResponse =
  components['schemas']['MaintenanceUnit'][]

export async function getMaintenanceUnitsForRentalProperty(
  rentalPropertyId: string
): Promise<
  AdapterResult<GetMaintenanceUnitsByRentalPropertyIdResponse, 'unknown'>
> {
  try {
    const fetchResponse = await client().GET(
      '/maintenance-units/by-rental-id/{id}',
      {
        params: { path: { id: rentalPropertyId } },
      }
    )
    if (!fetchResponse.data?.content) {
      throw { ok: false, err: 'unknown' }
    }

    return { ok: true, data: fetchResponse.data.content }
  } catch (err) {
    logger.error(
      { err },
      '@onecore/property-adapter.getMaintenanceUnitsForRentalProperty'
    )
    return { ok: false, err: 'unknown' }
  }
}

type GetMaintenanceUnitsByBuildingCodeResponse =
  components['schemas']['MaintenanceUnit'][]

export async function getMaintenanceUnitsByBuildingCode(
  buildingCode: string
): Promise<AdapterResult<GetMaintenanceUnitsByBuildingCodeResponse, unknown>> {
  try {
    const fetchResponse = await client().GET(
      '/maintenance-units/by-building-code/{code}',
      {
        params: { path: { code: buildingCode } },
      }
    )

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    // Return empty array for 404 (no maintenance units found)
    if (fetchResponse.response.status === 404) {
      return { ok: true, data: [] }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error(
      { err },
      '@onecore/property-adapter.getMaintenanceUnitsByBuildingCode'
    )
    return { ok: false, err }
  }
}

type GetFacilityByRentalIdResponse =
  components['schemas']['GetFacilityByRentalIdResponse']['content']

export async function getFacilityByRentalId(
  rentalId: string
): Promise<
  AdapterResult<GetFacilityByRentalIdResponse, 'not-found' | 'unknown'>
> {
  try {
    const fetchResponse = await client().GET(
      '/facilities/by-rental-id/{rentalId}',
      {
        params: { path: { rentalId } },
      }
    )

    if (fetchResponse.response.status === 404) {
      logger.info(
        { err: `Facility not found for rental id: ${rentalId}` },
        '@onecore/property-adapter.getFacilityByRentalId'
      )

      return { ok: false, err: 'not-found' }
    }

    if (!fetchResponse.data?.content) {
      throw 'Invariant: response data missing'
    }

    return { ok: true, data: fetchResponse.data.content }
  } catch (err) {
    logger.error({ err }, '@onecore/property-adapter.getFacilityByRentalId')
    return { ok: false, err: 'unknown' }
  }
}

export async function getBuildingsByPropertyCode(
  propertyCode: string
): Promise<AdapterResult<GetBuildingsResponse, unknown>> {
  try {
    const fetchResponse = await client().GET('/buildings', {
      params: { query: { propertyCode } },
    })

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error(
      { err },
      '@onecore/property-adapter.getBuildingsByPropertyCode'
    )
    return { ok: false, err }
  }
}

type GetMaintenanceUnitsByPropertyCodeResponse =
  components['schemas']['MaintenanceUnit'][]

export async function getMaintenanceUnitsByPropertyCode(
  propertyCode: string
): Promise<
  AdapterResult<GetMaintenanceUnitsByPropertyCodeResponse, 'unknown'>
> {
  try {
    const fetchResponse = await client().GET(
      '/maintenance-units/by-property-code/{code}',
      {
        params: { path: { code: propertyCode } },
      }
    )
    if (!fetchResponse.data?.content) {
      throw { ok: false, err: 'unknown' }
    }

    return { ok: true, data: fetchResponse.data.content }
  } catch (err) {
    logger.error(
      { err },
      'property-base-adapter.getMaintenanceUnitsByPropertyCode'
    )
    return { ok: false, err: 'unknown' }
  }
}

type GetMaintenanceUnitByCodeResponse = components['schemas']['MaintenanceUnit']

export async function getMaintenanceUnitByCode(
  code: string
): Promise<AdapterResult<GetMaintenanceUnitByCodeResponse, 'unknown'>> {
  try {
    const fetchResponse = await client().GET(
      '/maintenance-units/by-code/{code}',
      {
        params: { path: { code } },
      }
    )
    if (!fetchResponse.data?.content) {
      throw { ok: false, err: 'unknown' }
    }

    return { ok: true, data: fetchResponse.data.content }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getMaintenanceUnitByCode')
    return { ok: false, err: 'unknown' }
  }
}

type GetFacilitiesByPropertyCodeResponse =
  components['schemas']['GetFacilitiesByPropertyCodeResponse']['content']

export async function getFacilitiesByPropertyCode(
  propertyCode: string
): Promise<
  AdapterResult<GetFacilitiesByPropertyCodeResponse, 'not-found' | 'unknown'>
> {
  try {
    const fetchResponse = await client().GET(
      '/facilities/by-property-code/{propertyCode}',
      {
        params: { path: { propertyCode } },
      }
    )

    if (fetchResponse.response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    if (!fetchResponse.data?.content) {
      return { ok: false, err: 'unknown' }
    }

    return { ok: true, data: fetchResponse.data.content }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getFacilitiesByPropertyCode')
    return { ok: false, err: 'unknown' }
  }
}

type GetFacilitiesByBuildingCodeResponse =
  components['schemas']['GetFacilitiesByBuildingCodeResponse']['content']
export async function getFacilitiesByBuildingCode(
  buildingCode: string
): Promise<
  AdapterResult<GetFacilitiesByBuildingCodeResponse, 'not-found' | 'unknown'>
> {
  try {
    const fetchResponse = await client().GET(
      '/facilities/by-building-code/{buildingCode}',
      {
        params: { path: { buildingCode } },
      }
    )

    if (fetchResponse.response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    if (!fetchResponse.data?.content) {
      return { ok: false, err: 'unknown' }
    }

    return { ok: true, data: fetchResponse.data.content }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getFacilitiesByBuildingCode')
    return { ok: false, err: 'unknown' }
  }
}

type GetResidenceSummariesResponse = components['schemas']['ResidenceSummary'][]

export async function getResidenceSummariesByBuildingCode(
  buildingCode: string,
  staircaseCode?: string
): Promise<AdapterResult<GetResidenceSummariesResponse, 'unknown'>> {
  try {
    const fetchResponse = await client().GET(
      '/residences/summary/by-building-code/{buildingCode}',
      {
        params: {
          path: { buildingCode },
          query: staircaseCode ? { staircaseCode } : {},
        },
      }
    )

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error(
      { err },
      'property-base-adapter.getResidenceSummariesByBuildingCode'
    )
    return { ok: false, err: 'unknown' }
  }
}

type GetRentalBlocksByRentalIdResponse = components['schemas']['RentalBlock'][]

export async function getRentalBlocksByRentalId(
  rentalId: string,
  options?: { active?: boolean }
): Promise<
  AdapterResult<GetRentalBlocksByRentalIdResponse, 'not-found' | 'unknown'>
> {
  try {
    const fetchResponse = await client().GET(
      '/residences/rental-id/{rentalId}/rental-blocks',
      {
        params: {
          path: { rentalId },
          query: { active: options?.active },
        },
      }
    )

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    if (fetchResponse.response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    throw new Error(
      `Unexpected response status: ${fetchResponse.response.status}`
    )
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getRentalBlocksByRentalId')
    return { ok: false, err: 'unknown' }
  }
}

export async function getAllRentalBlocks(options?: {
  active?: boolean
  page?: number
  limit?: number
}): Promise<
  AdapterResult<PaginatedResponse<RentalBlockWithRentalObject>, 'unknown'>
> {
  try {
    const page = options?.page ?? 1
    const limit = options?.limit ?? 20

    const fetchResponse = await client().GET('/residences/rental-blocks/all', {
      params: {
        query: { active: options?.active, page, limit },
      },
    })

    if (fetchResponse.data?.content) {
      return {
        ok: true,
        data: fetchResponse.data as PaginatedResponse<RentalBlockWithRentalObject>,
      }
    }

    throw new Error(
      `Unexpected response status: ${fetchResponse.response.status}`
    )
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getAllRentalBlocks')
    return { ok: false, err: 'unknown' }
  }
}

export async function searchRentalBlocks(
  queryParams: QueryParams
): Promise<
  AdapterResult<PaginatedResponse<RentalBlockWithRentalObject>, 'unknown'>
> {
  try {
    const params = new URLSearchParams()
    Object.entries(queryParams).forEach(([key, value]) => {
      if (value === undefined) return
      if (Array.isArray(value)) {
        value.forEach((v) => params.append(key, v))
      } else {
        params.append(key, value)
      }
    })

    const response = await axios.get(
      `${config.propertyBaseService.url}/residences/rental-blocks/search`,
      { params }
    )

    return {
      ok: true,
      data: response.data as PaginatedResponse<RentalBlockWithRentalObject>,
    }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.searchRentalBlocks')
    return { ok: false, err: 'unknown' }
  }
}

type GetRentalIdsWithBlockQuery = NonNullable<
  paths['/residences/rental-blocks/rental-ids']['get']['parameters']['query']
>

export async function getRentalIdsWithBlock(
  query: GetRentalIdsWithBlockQuery
): Promise<AdapterResult<string[], 'unknown'>> {
  try {
    // openapi-fetch serializes the query itself: arrays as style "form" with
    // explode (?blockReason=A&blockReason=B) and undefined values omitted
    const response = await client().GET(
      '/residences/rental-blocks/rental-ids',
      { params: { query } }
    )

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    throw new Error(`Unexpected response status: ${response.response.status}`)
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getRentalIdsWithBlock')
    return { ok: false, err: 'unknown' }
  }
}

export async function exportRentalBlocksToExcel(
  queryParams: QueryParams
): Promise<AdapterResult<ArrayBuffer, 'unknown'>> {
  try {
    const params = new URLSearchParams()
    Object.entries(queryParams).forEach(([key, value]) => {
      if (value === undefined) return
      if (Array.isArray(value)) {
        value.forEach((v) => params.append(key, v))
      } else {
        params.append(key, value)
      }
    })

    const response = await axios.get(
      `${config.propertyBaseService.url}/residences/rental-blocks/export`,
      {
        params,
        responseType: 'arraybuffer',
      }
    )

    return { ok: true, data: response.data }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.exportRentalBlocksToExcel')
    return { ok: false, err: 'unknown' }
  }
}

type BlockReason = { id: string; caption: string }

export async function getBlockReasons(): Promise<
  AdapterResult<BlockReason[], 'unknown'>
> {
  try {
    const response = await axios.get(
      `${config.propertyBaseService.url}/residences/block-reasons`
    )

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getBlockReasons')
    return { ok: false, err: 'unknown' }
  }
}

type Room = components['schemas']['Room']
type CreateRoomBody = components['schemas']['CreateRoomRequest']

export async function createRoom(
  body: CreateRoomBody
): Promise<AdapterResult<Room, 'not-found' | 'validation' | 'unknown'>> {
  try {
    const response = await client().POST('/rooms', { body })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    const status = response.response?.status
    if (status === 404) {
      return { ok: false, err: 'not-found' }
    }
    if (status === 400) {
      return { ok: false, err: 'validation' }
    }

    logger.error(
      { status, error: response.error },
      'property-base-adapter.createRoom unexpected response'
    )
    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.createRoom')
    return { ok: false, err: 'unknown' }
  }
}

type ListCostCentersResponse = components['schemas']['CostCenterSummary'][]

export async function listCostCenters(): Promise<
  AdapterResult<ListCostCentersResponse, 'unknown'>
> {
  try {
    const fetchResponse = await client().GET('/cost-centers')

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.listCostCenters')
    return { ok: false, err: 'unknown' }
  }
}

export async function deleteRoom(
  roomId: string
): Promise<AdapterResult<void, 'not-found' | 'has-components' | 'unknown'>> {
  try {
    const response = await client().DELETE('/rooms/{id}', {
      params: { path: { id: roomId } },
    })

    const status = response.response?.status
    if (status === 204) {
      return { ok: true, data: undefined }
    }
    if (status === 404) {
      return { ok: false, err: 'not-found' }
    }
    if (status === 409) {
      return { ok: false, err: 'has-components' }
    }

    logger.error(
      { status, error: response.error, roomId },
      'property-base-adapter.deleteRoom unexpected response'
    )
    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err, roomId }, 'property-base-adapter.deleteRoom')
    return { ok: false, err: 'unknown' }
  }
}

type GetCostCenterTreeResponse = components['schemas']['CostCenterTree']

export async function getCostCenterTreeById(
  id: string
): Promise<AdapterResult<GetCostCenterTreeResponse, 'not-found' | 'unknown'>> {
  try {
    const fetchResponse = await client().GET('/cost-centers/{id}/tree', {
      params: { path: { id } },
    })

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    if (fetchResponse.response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getCostCenterTreeById')
    return { ok: false, err: 'unknown' }
  }
}

type GetRentalObjectsQuery = NonNullable<
  paths['/rental-objects']['get']['parameters']['query']
>
type GetRentalObjectsResponse = components['schemas']['RentalObjectSummary'][]

export async function getRentalObjects(
  query: GetRentalObjectsQuery
): Promise<AdapterResult<GetRentalObjectsResponse, 'bad-request' | 'unknown'>> {
  try {
    const fetchResponse = await client().GET('/rental-objects', {
      params: { query },
    })

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }
    if (fetchResponse.response.status === 400) {
      logger.warn(
        { rejected: fetchResponse.error },
        'property-base-adapter.getRentalObjects rejected upstream'
      )
      return { ok: false, err: 'bad-request' }
    }

    logger.error(
      { status: fetchResponse.response.status },
      'property-base-adapter.getRentalObjects unexpected upstream status'
    )
    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getRentalObjects')
    return { ok: false, err: 'unknown' }
  }
}

type SearchRentalObjectsQuery = NonNullable<
  paths['/rental-objects/search']['get']['parameters']['query']
>

export async function searchRentalObjects(
  query: SearchRentalObjectsQuery
): Promise<
  AdapterResult<
    { content: GetRentalObjectsResponse; totalCount: number },
    'bad-request' | 'unknown'
  >
> {
  try {
    const fetchResponse = await client().GET('/rental-objects/search', {
      params: { query },
    })

    if (fetchResponse.data?.content) {
      return {
        ok: true,
        data: {
          content: fetchResponse.data.content,
          totalCount: fetchResponse.data.totalCount ?? 0,
        },
      }
    }
    if (fetchResponse.response.status === 400) {
      // The zod issues die with the response otherwise, and core can't tell
      // the caller which parameter upstream objected to.
      logger.warn(
        { rejected: fetchResponse.error },
        'property-base-adapter.searchRentalObjects rejected upstream'
      )
      return { ok: false, err: 'bad-request' }
    }

    logger.error(
      { status: fetchResponse.response.status },
      'property-base-adapter.searchRentalObjects unexpected upstream status'
    )
    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.searchRentalObjects')
    return { ok: false, err: 'unknown' }
  }
}

type ListSubtypesResponse = components['schemas']['RentalObjectSubtype'][]

export async function listRentalObjectSubtypes(): Promise<
  AdapterResult<ListSubtypesResponse, 'unknown'>
> {
  try {
    const fetchResponse = await client().GET('/rental-object-subtypes', {})

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    logger.error(
      { status: fetchResponse.response.status },
      'property-base-adapter.listRentalObjectSubtypes unexpected upstream status'
    )
    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.listRentalObjectSubtypes')
    return { ok: false, err: 'unknown' }
  }
}

type GetPropertyTreeQuery = NonNullable<
  paths['/property-tree']['get']['parameters']['query']
>
type GetPropertyTreeResponse = components['schemas']['PropertyTree']

export async function getPropertyTree(
  query: GetPropertyTreeQuery
): Promise<
  AdapterResult<
    GetPropertyTreeResponse,
    'not-found' | 'bad-request' | 'unknown'
  >
> {
  try {
    const fetchResponse = await client().GET('/property-tree', {
      params: { query },
    })

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }
    if (fetchResponse.response.status === 404) {
      return { ok: false, err: 'not-found' }
    }
    if (fetchResponse.response.status === 400) {
      // The zod issues die with the response otherwise — see searchRentalObjects.
      logger.warn(
        { rejected: fetchResponse.error },
        'property-base-adapter.getPropertyTree rejected upstream'
      )
      return { ok: false, err: 'bad-request' }
    }

    logger.error(
      { status: fetchResponse.response.status },
      'property-base-adapter.getPropertyTree unexpected upstream status'
    )
    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getPropertyTree')
    return { ok: false, err: 'unknown' }
  }
}

type GetRentalObjectDetailsResponse =
  components['schemas']['RentalObjectDetails'][]
type GetRentalObjectDetailsQuery = NonNullable<
  paths['/rental-objects/details']['get']['parameters']['query']
>

// No 'not-found': details are scoped, not addressed by id — an unknown scope
// is an empty result, and a missing one is a 400.
export async function getRentalObjectDetails(
  query: GetRentalObjectDetailsQuery
): Promise<
  AdapterResult<GetRentalObjectDetailsResponse, 'bad-request' | 'unknown'>
> {
  try {
    const fetchResponse = await client().GET('/rental-objects/details', {
      params: { query },
    })

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }
    if (fetchResponse.response.status === 400) {
      logger.warn(
        { rejected: fetchResponse.error },
        'property-base-adapter.getRentalObjectDetails rejected upstream'
      )
      return { ok: false, err: 'bad-request' }
    }

    logger.error(
      { status: fetchResponse.response.status },
      'property-base-adapter.getRentalObjectDetails unexpected upstream status'
    )
    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getRentalObjectDetails')
    return { ok: false, err: 'unknown' }
  }
}

// ==================== APARTMENT TEMPERATURES (EcoGuard Curves) ====================

export { getApartmentTemperatures } from './apartment-temperatures'

// ==================== MARKET AREAS ====================

export { listMarketAreas } from './market-areas'

type KvvAreaWithCostCenter = components['schemas']['KvvAreaWithCostCenter']

export async function listKvvAreas(
  filter: { responsibleUserIds?: string[] } = {}
): Promise<AdapterResult<KvvAreaWithCostCenter[], 'unknown'>> {
  // An empty array serialises to no query param, which the service reads as
  // "no filter at all" and answers with every area. Resolve that ambiguity
  // here: restricting to nobody must yield nothing, never everything.
  if (filter.responsibleUserIds?.length === 0) return { ok: true, data: [] }

  try {
    const fetchResponse = await client().GET('/kvv-areas', {
      params: {
        query: filter.responsibleUserIds
          ? { responsibleUserId: filter.responsibleUserIds }
          : {},
      },
    })

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.listKvvAreas')
    return { ok: false, err: 'unknown' }
  }
}

/** Rental ids of the parking spaces in the KVV area with the given code. */
export async function getRentalIdsInKvvArea(
  kvvAreaCode: string
): Promise<AdapterResult<string[], 'kvv-area-not-found' | 'unknown'>> {
  try {
    const { data, response } = await client().GET(
      '/kvv-areas/{code}/rental-objects',
      {
        params: {
          path: { code: kvvAreaCode },
          query: { type: 'parking-space' },
        },
      }
    )

    if (response.status === 404) {
      logger.warn(
        { kvvAreaCode },
        'property-base-adapter.getRentalIdsInKvvArea'
      )
      return { ok: false, err: 'kvv-area-not-found' }
    }
    if (!response.ok || !data?.content) {
      logger.error(
        { kvvAreaCode, status: response.status },
        'property-base-adapter.getRentalIdsInKvvArea'
      )
      return { ok: false, err: 'unknown' }
    }
    return { ok: true, data: data.content }
  } catch (err) {
    logger.error(
      { err, kvvAreaCode },
      'property-base-adapter.getRentalIdsInKvvArea'
    )
    return { ok: false, err: 'unknown' }
  }
}

type RentalBlockOfRentalId = NonNullable<
  paths['/residences/rental-blocks/for-rental-ids']['get']['responses']['200']['content']['application/json']['content']
>[number]

// Rental ids a request: 200 ids of about 20 characters each keep the URL
// near 4 KB, well under what proxies accept (often 8 KB).
const RENTAL_BLOCKS_CHUNK_SIZE = 200

/** Blocks on the given rental ids ending on or after the day (yyyy-mm-dd), or never. */
export async function getRentalBlocksForRentalIds(
  rentalIds: string[],
  endedOnOrAfter: string
): Promise<AdapterResult<RentalBlockOfRentalId[], 'unknown'>> {
  const chunks: string[][] = []
  for (let i = 0; i < rentalIds.length; i += RENTAL_BLOCKS_CHUNK_SIZE)
    chunks.push(rentalIds.slice(i, i + RENTAL_BLOCKS_CHUNK_SIZE))

  try {
    const answers = await Promise.all(
      chunks.map((rentalId) =>
        client().GET('/residences/rental-blocks/for-rental-ids', {
          params: { query: { rentalId, endedOnOrAfter } },
        })
      )
    )

    const blocks: RentalBlockOfRentalId[] = []
    for (const { data, response } of answers) {
      if (!response.ok || !data?.content) {
        logger.error(
          { status: response.status, count: rentalIds.length },
          'property-base-adapter.getRentalBlocksForRentalIds'
        )
        return { ok: false, err: 'unknown' }
      }
      blocks.push(...data.content)
    }
    return { ok: true, data: blocks }
  } catch (err) {
    logger.error(
      { err, count: rentalIds.length },
      'property-base-adapter.getRentalBlocksForRentalIds'
    )
    return { ok: false, err: 'unknown' }
  }
}

type PropertyKvvAreaLookup = components['schemas']['PropertyKvvAreaLookup']

export async function getKvvAreaByPropertyCode(
  propertyCode: string
): Promise<AdapterResult<PropertyKvvAreaLookup, 'not-found' | 'unknown'>> {
  try {
    const fetchResponse = await client().GET('/properties/{code}/kvv-area', {
      params: { path: { code: propertyCode } },
    })

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    if (fetchResponse.response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getKvvAreaByPropertyCode')
    return { ok: false, err: 'unknown' }
  }
}

/** Location-level variant for split properties: the property service resolves
 * a building-level KVV-area exception before the property default. */
export async function resolveKvvArea(
  query: property.ResolveKvvAreaQuery
): Promise<AdapterResult<PropertyKvvAreaLookup, 'not-found' | 'unknown'>> {
  try {
    const fetchResponse = await client().GET('/kvv-areas/resolve', {
      params: { query },
    })

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    if (fetchResponse.response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.resolveKvvArea')
    return { ok: false, err: 'unknown' }
  }
}

type UpdateKvvAreaResponsibleResponse = components['schemas']['KvvArea']

export async function updateKvvAreaResponsible(
  id: string,
  body: { keycloakUserId: string; updatedBy: string }
): Promise<
  AdapterResult<UpdateKvvAreaResponsibleResponse, 'not-found' | 'unknown'>
> {
  try {
    const fetchResponse = await client().PATCH('/kvv-areas/{id}/responsible', {
      params: { path: { id } },
      body,
    })

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    if (fetchResponse.response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    return { ok: false, err: 'unknown' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.updateKvvAreaResponsible')
    return { ok: false, err: 'unknown' }
  }
}

// ==================== COMPONENTS ====================

export {
  // Component Categories
  getComponentCategories,
  getComponentCategoryById,
  createComponentCategory,
  updateComponentCategory,
  deleteComponentCategory,
  // Component Types
  getComponentTypes,
  getComponentTypeById,
  createComponentType,
  updateComponentType,
  deleteComponentType,
  // Component Subtypes
  getComponentSubtypes,
  getComponentSubtypeById,
  createComponentSubtype,
  updateComponentSubtype,
  deleteComponentSubtype,
  // Component Models
  getComponentModels,
  getComponentModelById,
  findModelByExactName,
  createComponentModel,
  updateComponentModel,
  deleteComponentModel,
  getSurfaceModels,
  // Components
  getComponents,
  getComponentById,
  createComponent,
  updateComponent,
  deleteComponent,
  updateComponentInspectionState,
  // Component Installations
  getComponentInstallations,
  getComponentInstallationById,
  createComponentInstallation,
  updateComponentInstallation,
  deleteComponentInstallation,
  // Components by Room
  getComponentsByRoomId,
  // Component File Uploads
  uploadComponentFile,
  getComponentFiles,
  deleteComponentFile,
  // Component Model Documents
  uploadComponentModelDocument,
  getComponentModelDocuments,
  deleteComponentModelDocument,
  // Document Metadata
  createDocument,
  // AI Analysis
  analyzeComponentImage,
} from './components'
