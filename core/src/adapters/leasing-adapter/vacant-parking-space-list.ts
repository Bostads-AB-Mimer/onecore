import createClient from 'openapi-fetch'
import { z } from 'zod'
import { leasing } from '@onecore/types'
import { logger } from '@onecore/utilities'

import config from '../../common/config'
import { AdapterResult } from '../types'

// Leasing's list of vacant parking spaces. Core has no generated leasing
// types, so only this endpoint is described.
type paths = {
  '/parking-spaces/list': {
    get: {
      parameters: { query: { vacantBy: string } }
      responses: {
        200: { content: { 'application/json': { content: unknown } } }
        400: { content: { 'application/json': { reason?: string } } }
        500: { content: { 'application/json': { reason?: string } } }
      }
    }
  }
}

// invalid-vacant-by: leasing rejected vacantBy (400).
export type VacantParkingSpaceListError =
  'invalid-vacant-by' | 'get-parking-space-list-failed'

const client = () =>
  createClient<paths>({ baseUrl: config.tenantsLeasesService.url })

/** The parking spaces vacant on or before vacantBy (yyyy-mm-dd), sorted by rental id. */
export const getVacantParkingSpaceList = async (
  vacantBy: string
): Promise<
  AdapterResult<
    leasing.VacantParkingSpaceListItem[],
    VacantParkingSpaceListError
  >
> => {
  try {
    const { data, response } = await client().GET('/parking-spaces/list', {
      params: { query: { vacantBy } },
    })

    if (!response.ok || !data) {
      logger.error(
        { status: response.status, vacantBy },
        'leasingAdapter.getVacantParkingSpaceList'
      )
      return {
        ok: false,
        err:
          response.status === 400
            ? 'invalid-vacant-by'
            : 'get-parking-space-list-failed',
      }
    }

    // Parsed so a renamed field fails here instead of giving an empty list.
    return {
      ok: true,
      data: z
        .array(leasing.VacantParkingSpaceListItemSchema)
        .parse(data.content),
    }
  } catch (err: unknown) {
    logger.error({ err, vacantBy }, 'leasingAdapter.getVacantParkingSpaceList')
    return { ok: false, err: 'get-parking-space-list-failed' }
  }
}
