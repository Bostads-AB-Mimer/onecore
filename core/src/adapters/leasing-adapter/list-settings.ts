import { loggedAxios as axios, logger } from '@onecore/utilities'

import config from '../../common/config'
import { AdapterResult } from '../types'

const tenantsLeasesServiceUrl = config.tenantsLeasesService.url

export type ListSettings = {
  listId: string
  recipient: string
  updatedBy: string | null
  updatedAt: string
}

/** The list's settings, or null if none are saved yet (404 from leasing). */
const getListSettings = async (
  listId: string
): Promise<AdapterResult<ListSettings | null, 'unknown'>> => {
  try {
    // The process-wide validateStatus lets 4xx through, so check it here.
    const response = await axios.get(
      `${tenantsLeasesServiceUrl}/lists/${listId}/settings`
    )
    if (response.status === 404) return { ok: true, data: null }
    if (response.status !== 200) {
      logger.error(
        { listId, status: response.status },
        'Unexpected status getting list settings'
      )
      return { ok: false, err: 'unknown' }
    }
    return { ok: true, data: response.data.content }
  } catch (error) {
    logger.error(error, `Error getting list settings for ${listId}`)
    return { ok: false, err: 'unknown' }
  }
}

const updateListSettings = async (
  listId: string,
  body: { recipient: string; updatedBy: string | null }
): Promise<AdapterResult<ListSettings, 'unknown'>> => {
  try {
    const response = await axios.put(
      `${tenantsLeasesServiceUrl}/lists/${listId}/settings`,
      body
    )
    if (response.status !== 200) {
      logger.error(
        { listId, status: response.status },
        'Unexpected status saving list settings'
      )
      return { ok: false, err: 'unknown' }
    }
    return { ok: true, data: response.data.content }
  } catch (error) {
    logger.error(error, `Error saving list settings for ${listId}`)
    return { ok: false, err: 'unknown' }
  }
}

export { getListSettings, updateListSettings }
