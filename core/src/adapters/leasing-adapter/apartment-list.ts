import createClient from 'openapi-fetch'
import { logger } from '@onecore/utilities'

import config from '../../common/config'
import { AdapterResult } from '../types'

export type ApartmentListItem = {
  rentalObjectCode: string
  address: string
  // e.g. "1 rum-och-kokvrå".
  type: string
  // Property designation (fastighetsbeteckning), '' if missing.
  estate: string
  // Living area in square metres (BOA).
  area: number | null
  // Category code, e.g. STUD for student apartments; '' if missing.
  category: string
  // First day free for a new lease (yyyy-mm-dd), null if not vacant.
  vacantFrom: string | null
  // End (yyyy-mm-dd) of the lease that ends last, also one already ended.
  lastLeaseEnd: string | null
  // The day that lease's tenant asked to move out (yyyy-mm-dd).
  preferredMoveOut: string | null
}

type ErrorBody = { error?: string }

// Leasing's apartment list endpoint. Core has no generated leasing types, so
// only the endpoint used here is described.
type paths = {
  '/apartments/tenfast-list': {
    get: {
      parameters: { query?: { onlyVacant?: boolean } }
      responses: {
        200: {
          content: { 'application/json': { content: ApartmentListItem[] } }
        }
        500: { content: { 'application/json': ErrorBody } }
      }
    }
  }
}

const client = () =>
  createClient<paths>({
    baseUrl: config.tenantsLeasesService.url,
    headers: { 'Content-Type': 'application/json' },
  })

/**
 * Every apartment, vacant or not, with when each is vacant. With onlyVacant
 * only those vacant now or later, which leasing reads far faster; others
 * may still come along with no vacantFrom.
 */
const getApartmentList = async ({
  onlyVacant = false,
}: { onlyVacant?: boolean } = {}): Promise<
  AdapterResult<ApartmentListItem[], 'unknown'>
> => {
  try {
    const { data, response } = await client().GET('/apartments/tenfast-list', {
      params: { query: onlyVacant ? { onlyVacant: true } : {} },
    })

    if (!response.ok || !data) {
      logger.error(
        { status: response.status },
        'leasingAdapter.getApartmentList'
      )
      return { ok: false, err: 'unknown' }
    }
    return { ok: true, data: data.content }
  } catch (err) {
    logger.error({ err }, 'leasingAdapter.getApartmentList')
    return { ok: false, err: 'unknown' }
  }
}

export { getApartmentList }
