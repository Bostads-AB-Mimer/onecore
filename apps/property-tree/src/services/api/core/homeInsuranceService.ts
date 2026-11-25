import { ApiError, GET, PATCH } from './baseApi'
import type { components, paths } from './generated/api-types'

export type HomeInsuranceRow = components['schemas']['HomeInsuranceRow']
export type UpdateHomeInsuranceRowResponse =
  components['schemas']['UpdateHomeInsuranceRowResponse']
export type EndHomeInsuranceRowBody =
  paths['/leases/{leaseId}/home-insurance/rows/{rowId}']['patch']['requestBody']['content']['application/json']

/** The lease's current home insurance row, or null when it has none. */
async function getByLeaseId(leaseId: string): Promise<HomeInsuranceRow | null> {
  const { data, error, response } = await GET(
    '/leases/{leaseId}/home-insurance',
    { params: { path: { leaseId } } }
  )

  // 404 covers both a missing lease and a lease without home insurance:
  // either way there is no insurance to show.
  if (response.status === 404) return null
  if (!data)
    throw new ApiError(
      response.status,
      'home insurance lookup failed',
      error?.error
    )

  return data.content
}

async function endRow(
  leaseId: string,
  rowId: string,
  body: EndHomeInsuranceRowBody
): Promise<UpdateHomeInsuranceRowResponse> {
  const { data, error, response } = await PATCH(
    '/leases/{leaseId}/home-insurance/rows/{rowId}',
    { params: { path: { leaseId, rowId } }, body }
  )

  if (!data) {
    // An invalid body gets an InvalidRequestBodyResponse, which has no code.
    // A 403 body is plain text at runtime, hence the typeof check.
    const code =
      typeof error === 'object' && error !== null && 'error' in error
        ? error.error
        : undefined
    throw new ApiError(response.status, 'home insurance end failed', code)
  }

  return data.content
}

export const homeInsuranceService = {
  getByLeaseId,
  endRow,
}
