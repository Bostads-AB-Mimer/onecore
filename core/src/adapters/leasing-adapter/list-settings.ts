import createClient from 'openapi-fetch'
import { logger } from '@onecore/utilities'

import config from '../../common/config'
import { AdapterResult } from '../types'

export type ListSettings = {
  listId: string
  recipient: string
  updatedBy: string | null
  updatedAt: string
}

type ErrorBody = { error?: string }

// Leasing's list settings endpoints. Core has no generated leasing types, so
// only the two endpoints used here are described.
type paths = {
  '/lists/{listId}/settings': {
    get: {
      parameters: { path: { listId: string } }
      responses: {
        200: { content: { 'application/json': { content: ListSettings } } }
        400: { content: { 'application/json': ErrorBody } }
        404: { content: { 'application/json': ErrorBody } }
      }
    }
    put: {
      parameters: { path: { listId: string } }
      requestBody: {
        content: {
          'application/json': { recipient: string; updatedBy: string | null }
        }
      }
      responses: {
        200: { content: { 'application/json': { content: ListSettings } } }
        400: { content: { 'application/json': ErrorBody } }
      }
    }
  }
}

export type ListSettingsError = 'invalid-request' | 'unknown'

const client = () =>
  createClient<paths>({
    baseUrl: config.tenantsLeasesService.url,
    headers: { 'Content-Type': 'application/json' },
  })

const toError = (status: number): ListSettingsError =>
  status === 400 ? 'invalid-request' : 'unknown'

/** The list's settings, or null if none are saved yet (404 from leasing). */
const getListSettings = async (
  listId: string
): Promise<AdapterResult<ListSettings | null, ListSettingsError>> => {
  try {
    const { data, response } = await client().GET('/lists/{listId}/settings', {
      params: { path: { listId } },
    })

    if (response.status === 404) return { ok: true, data: null }
    if (!response.ok || !data) {
      logger.error(
        { listId, status: response.status },
        'leasingAdapter.getListSettings'
      )
      return { ok: false, err: toError(response.status) }
    }
    return { ok: true, data: data.content }
  } catch (err) {
    logger.error({ err, listId }, 'leasingAdapter.getListSettings')
    return { ok: false, err: 'unknown' }
  }
}

const updateListSettings = async (
  listId: string,
  body: { recipient: string; updatedBy: string | null }
): Promise<AdapterResult<ListSettings, ListSettingsError>> => {
  try {
    const { data, response } = await client().PUT('/lists/{listId}/settings', {
      params: { path: { listId } },
      body,
    })

    if (!response.ok || !data) {
      logger.error(
        { listId, status: response.status },
        'leasingAdapter.updateListSettings'
      )
      return { ok: false, err: toError(response.status) }
    }
    return { ok: true, data: data.content }
  } catch (err) {
    logger.error({ err, listId }, 'leasingAdapter.updateListSettings')
    return { ok: false, err: 'unknown' }
  }
}

export { getListSettings, updateListSettings }
