import { logger, PaginatedResponse } from '@onecore/utilities'
import { serviceAxios as axios } from '../service-auth'
import { Lease, leasing, ReplyToOfferErrorCodes, schemas } from '@onecore/types'
import z from 'zod'

import { AdapterResult } from '../types'
import config from '../../common/config'

const tenantsLeasesServiceUrl = config.tenantsLeasesService.url

type GetLeasesOptions = z.infer<typeof leasing.v1.GetLeasesOptionsSchema>
type GetLeasesByContactCodeOptions = z.infer<
  typeof leasing.v1.GetLeasesByContactCodeOptionsSchema
>
type LeaseHomeInsurance = z.infer<typeof schemas.v1.LeaseHomeInsuranceSchema>
type HomeInsuranceExportRow = z.infer<
  typeof schemas.v1.HomeInsuranceExportRowSchema
>

export const getLease = async (leaseId: string): Promise<Lease | null> => {
  // Explicit validateStatus: the process-wide default (<500) would let other
  // 4xx through with no content, which callers would read as "not found".
  const leaseResponse = await axios(
    `${tenantsLeasesServiceUrl}/leases/${encodeURIComponent(leaseId)}`,
    { validateStatus: (status) => status === 200 || status === 404 }
  )

  if (leaseResponse.status === 404) {
    return null
  }

  return leaseResponse.data.content
}

export const getLeasesByContactCode = async (
  contactCode: string,
  options: Partial<GetLeasesByContactCodeOptions>
): Promise<Lease[]> => {
  const queryParams = new URLSearchParams()

  if (options.status) {
    queryParams.set('status', options.status.join(','))
  }

  if (options.includeSubletLeases) {
    queryParams.set('includeSubletLeases', 'true')
  }

  const leasesResponse = await axios.get(
    `${tenantsLeasesServiceUrl}/leases/by-contact-code/${contactCode}?${queryParams.toString()}`
  )

  return leasesResponse.data.content
}

export const getLeasesByRentalObjectCode = async (
  rentalObjectCode: string,
  options?: GetLeasesOptions
): Promise<Lease[]> => {
  const queryParams = new URLSearchParams()

  if (options?.status) {
    queryParams.set('status', options.status.join(','))
  }

  const leasesResponse = await axios(
    `${tenantsLeasesServiceUrl}/leases/by-rental-object-code/${rentalObjectCode}?${queryParams.toString()}`
  )

  // Leasing answers 404 for a rental object it cannot find, and validateStatus
  // stops axios from throwing on it, so `content` would be undefined.
  if (leasesResponse.status === 404) {
    return []
  }

  return leasesResponse.data.content
}

export const createLease = async (
  objectId: string,
  contactId: string,
  fromDate: string,
  companyCode: string,
  includeVAT: boolean
): Promise<
  AdapterResult<
    string,
    ReplyToOfferErrorCodes.RentalObjectNotAvailable | 'unknown'
  >
> => {
  const axiosOptions = {
    method: 'POST',
    data: {
      parkingSpaceId: objectId,
      contactCode: contactId,
      fromDate,
      companyCode,
      includeVAT,
    },
    validateStatus: () => true,
  }

  try {
    const result = await axios(
      tenantsLeasesServiceUrl + '/leases',
      axiosOptions
    )

    if (result.status == 200) {
      return { ok: true, data: result.data.content }
    } else if (
      result.status == 409 &&
      result.data?.error === ReplyToOfferErrorCodes.RentalObjectNotAvailable
    ) {
      // Expected outcome, not a failure: the calling process logs it.
      return { ok: false, err: ReplyToOfferErrorCodes.RentalObjectNotAvailable }
    } else {
      logger.error(
        {
          objectId,
          contactId,
          fromDate,
          status: result.status,
        },
        'Unknown error when creating lease'
      )
      return { ok: false, err: 'unknown' }
    }
  } catch (err: any) {
    logger.error(err, 'leasing-adapter.createLease')
    return { ok: false, err: 'unknown' }
  }
}

type AddLeaseHomeInsuranceParams = z.infer<
  typeof leasing.v1.AddLeaseHomeInsuranceRequestSchema
>

export async function addLeaseHomeInsurance(
  leaseId: string,
  params: AddLeaseHomeInsuranceParams
): Promise<
  AdapterResult<null, 'unknown' | 'not-found' | 'insurance-already-exists'>
> {
  const result = await axios.post(
    `${tenantsLeasesServiceUrl}/leases/${encodeURIComponent(leaseId)}/home-insurance`,
    params
  )

  if (result.status === 201) {
    return { ok: true, data: result.data.content }
  } else if (result.status === 404) {
    return { ok: false, err: 'not-found' }
  } else if (result.status === 422) {
    return { ok: false, err: 'insurance-already-exists' }
  } else {
    logger.error(
      { error: JSON.stringify(result.data) },
      'Unknown error when adding home insurance rent row'
    )

    return { ok: false, err: 'unknown' }
  }
}

export async function getLeaseHomeInsurance(
  leaseId: string
): Promise<AdapterResult<LeaseHomeInsurance, 'not-found' | 'unknown'>> {
  const result = await axios.get(
    `${tenantsLeasesServiceUrl}/leases/${encodeURIComponent(leaseId)}/home-insurance`
  )

  if (result.status === 200) {
    return { ok: true, data: result.data.content }
  }

  if (result.status === 404) {
    return { ok: false, err: 'not-found' }
  }

  logger.error(
    { error: JSON.stringify(result.data) },
    'Unknown error when fetching home insurance'
  )

  return { ok: false, err: 'unknown' }
}

export async function cancelLeaseHomeInsurance(
  leaseId: string,
  params: { endDate: Date }
): Promise<
  AdapterResult<
    null,
    'unknown' | 'not-found' | 'end-date-in-past' | 'bad-request'
  >
> {
  // Explicit, not the process-wide default: the 4xx answers are mapped below
  const result = await axios.post(
    `${tenantsLeasesServiceUrl}/leases/${encodeURIComponent(leaseId)}/home-insurance/cancel`,
    params,
    { validateStatus: (status) => status < 500 }
  )

  if (result.status === 404) {
    return { ok: false, err: 'not-found' }
  }

  if (result.status === 400) {
    if (result.data?.error === 'end-date-in-past') {
      return { ok: false, err: 'end-date-in-past' }
    }
    // Core validated the body already, so leasing refusing it is our fault
    logger.error(
      { error: result.data },
      'cancelLeaseHomeInsurance: bad request'
    )
    return { ok: false, err: 'bad-request' }
  }

  if (result.status === 200) {
    return { ok: true, data: null }
  } else {
    logger.error(
      { err: JSON.stringify(result.data) },
      'Unknown error when deleting home insurance'
    )

    return { ok: false, err: 'unknown' }
  }
}

// TODO: Move move to new microservice governingn organization. for now here just to make it available for the filter in /leases
export const getBuildingManagers = async (): Promise<
  { code: string; name: string; district: string }[]
> => {
  const response = await axios.get(
    `${tenantsLeasesServiceUrl}/leases/building-managers`
  )
  return response.data.content
}

export const searchLeases = async (
  queryParams: leasing.v1.LeaseSearchQueryParamsInput
): Promise<PaginatedResponse<leasing.v1.LeaseSearchResult>> => {
  const params = new URLSearchParams()

  Object.entries(queryParams).forEach(([key, value]) => {
    if (value === undefined) return
    if (Array.isArray(value)) {
      value.forEach((v) => params.append(key, v))
    } else {
      params.append(key, value.toString())
    }
  })

  const response = await axios.get(
    `${tenantsLeasesServiceUrl}/leases/search?${params.toString()}`
  )

  return response.data
}

export const getHomeInsuranceExport = async (): Promise<
  AdapterResult<HomeInsuranceExportRow[], 'schema-error' | 'unknown'>
> => {
  try {
    const response = await axios.get(
      `${tenantsLeasesServiceUrl}/leases/lf-export`
    )

    if (response.status !== 200) {
      logger.error(
        { status: response.status },
        'leases/lf-export returned unexpected status'
      )
      return { ok: false, err: 'unknown' }
    }

    const parsed = schemas.v1.HomeInsuranceExportResponseSchema.safeParse(
      response.data
    )
    if (!parsed.success) {
      logger.error(
        { err: parsed.error },
        'leases/lf-export response failed schema validation'
      )
      return { ok: false, err: 'schema-error' }
    }

    return { ok: true, data: parsed.data.content }
  } catch (err) {
    logger.error({ err }, 'leases/lf-export failed')
    return { ok: false, err: 'unknown' }
  }
}
