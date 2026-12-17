import createClient from 'openapi-fetch'
import { z } from 'zod'
import { logger } from '@onecore/utilities'

import config from '../../common/config'
import { AdapterResult } from '../types'

const ParkingSpaceListItemSchema = z.object({
  rentalObjectCode: z.string(),
  address: z.string(),
  type: z.string(),
  district: z.string(),
  states: z.array(z.string()),
  // Category code (e.g. STD), '' if missing.
  category: z.string(),
  // Property designation (fastighetsbeteckning), '' if missing.
  estate: z.string(),
  // Area in square metres, often 0 for a parking space.
  area: z.number().nullable(),
  // First day free for a new lease (yyyy-mm-dd), null if not vacant.
  vacantFrom: z.string().nullable(),
  // End (yyyy-mm-dd) of the lease that ends last, also one already ended.
  lastLeaseEnd: z.string().nullable(),
  // The day that lease's tenant asked to move out (yyyy-mm-dd).
  preferredMoveOut: z.string().nullable(),
})

export type ParkingSpaceListItem = z.infer<typeof ParkingSpaceListItemSchema>

// Leasing's list of every parking space. Core has no generated leasing types,
// so only this endpoint is described.
type paths = {
  '/parking-spaces/tenfast-list': {
    get: {
      responses: {
        200: { content: { 'application/json': { content: unknown } } }
        500: { content: { 'application/json': { error?: string } } }
      }
    }
  }
}

const client = () =>
  createClient<paths>({ baseUrl: config.tenantsLeasesService.url })

/** Every parking space, vacant or not, with when each is vacant. */
export const getParkingSpaceList = async (): Promise<
  AdapterResult<ParkingSpaceListItem[], 'get-parking-space-list-failed'>
> => {
  try {
    const { data, response } = await client().GET(
      '/parking-spaces/tenfast-list'
    )

    if (!response.ok || !data) {
      logger.error(
        { status: response.status },
        'leasingAdapter.getParkingSpaceList'
      )
      return { ok: false, err: 'get-parking-space-list-failed' }
    }

    // Parsed so a renamed field fails here instead of giving a wrong list.
    return {
      ok: true,
      data: z.array(ParkingSpaceListItemSchema).parse(data.content),
    }
  } catch (err: unknown) {
    logger.error({ err }, 'leasingAdapter.getParkingSpaceList')
    return { ok: false, err: 'get-parking-space-list-failed' }
  }
}
