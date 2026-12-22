import createClient from 'openapi-fetch'
import { z } from 'zod'
import { leasing } from '@onecore/types'
import { logger } from '@onecore/utilities'

import config from '../../common/config'
import { AdapterResult } from '../types'

type ErrorBody = { error?: string; reason?: string }

// Leasing's list settings endpoints. Core has no generated leasing types, so
// only the endpoints used here are described. Bodies are parsed with the
// shared schemas below.
type paths = {
  '/lists/{listId}/settings': {
    get: {
      parameters: { path: { listId: string } }
      responses: {
        200: { content: { 'application/json': { content: unknown } } }
        400: { content: { 'application/json': ErrorBody } }
        404: { content: { 'application/json': ErrorBody } }
      }
    }
    put: {
      parameters: { path: { listId: string } }
      requestBody: {
        content: { 'application/json': leasing.UpdateListSettingsRequest }
      }
      responses: {
        200: { content: { 'application/json': { content: unknown } } }
        400: { content: { 'application/json': ErrorBody } }
      }
    }
  }
  '/lists/{listId}/settings/log': {
    get: {
      parameters: { path: { listId: string } }
      responses: {
        200: { content: { 'application/json': { content: unknown } } }
        400: { content: { 'application/json': ErrorBody } }
        500: { content: { 'application/json': ErrorBody } }
      }
    }
  }
  '/lists/{listId}/settings/log/sent': {
    post: {
      parameters: { path: { listId: string } }
      requestBody: {
        content: { 'application/json': leasing.LogListSentRequest }
      }
      responses: {
        201: { content: { 'application/json': { content: null } } }
        400: { content: { 'application/json': ErrorBody } }
        500: { content: { 'application/json': ErrorBody } }
      }
    }
  }
}

// unknown-list: leasing does not know this list id. invalid-request:
// leasing rejected the request otherwise. settings-unavailable: anything else.
export type ListSettingsError =
  'unknown-list' | 'invalid-request' | 'settings-unavailable'

const client = () =>
  createClient<paths>({
    baseUrl: config.tenantsLeasesService.url,
    headers: { 'Content-Type': 'application/json' },
  })

const toError = (
  status: number,
  error: ErrorBody | undefined
): ListSettingsError => {
  if (status !== 400) return 'settings-unavailable'
  return error?.reason ===
    ('unknown-list' satisfies leasing.ListSettingsErrorCode)
    ? 'unknown-list'
    : 'invalid-request'
}

/**
 * The list's settings, or null if none are saved yet. Only leasing's own
 * list-settings-not-found counts as that: any other 404 (e.g. the route
 * missing in leasing) is an error.
 */
const getListSettings = async (
  listId: string
): Promise<AdapterResult<leasing.ListSettings | null, ListSettingsError>> => {
  try {
    const { data, error, response } = await client().GET(
      '/lists/{listId}/settings',
      { params: { path: { listId } } }
    )

    if (
      response.status === 404 &&
      error?.reason ===
        ('list-settings-not-found' satisfies leasing.ListSettingsErrorCode)
    )
      return { ok: true, data: null }
    if (!response.ok || !data) {
      logger.error(
        { listId, status: response.status, error },
        'leasingAdapter.getListSettings'
      )
      return { ok: false, err: toError(response.status, error) }
    }
    return { ok: true, data: leasing.ListSettingsSchema.parse(data.content) }
  } catch (err: unknown) {
    logger.error({ err, listId }, 'leasingAdapter.getListSettings')
    return { ok: false, err: 'settings-unavailable' }
  }
}

const updateListSettings = async (
  listId: string,
  body: leasing.UpdateListSettingsRequest
): Promise<AdapterResult<leasing.ListSettings, ListSettingsError>> => {
  try {
    const { data, error, response } = await client().PUT(
      '/lists/{listId}/settings',
      { params: { path: { listId } }, body }
    )

    if (!response.ok || !data) {
      logger.error(
        { listId, status: response.status, error },
        'leasingAdapter.updateListSettings'
      )
      return { ok: false, err: toError(response.status, error) }
    }
    return { ok: true, data: leasing.ListSettingsSchema.parse(data.content) }
  } catch (err: unknown) {
    logger.error({ err, listId }, 'leasingAdapter.updateListSettings')
    return { ok: false, err: 'settings-unavailable' }
  }
}

/** Every change of who the list is sent to and every send, newest first. */
const getListSettingsLog = async (
  listId: string
): Promise<
  AdapterResult<leasing.ListSettingsLogEntry[], ListSettingsError>
> => {
  try {
    const { data, error, response } = await client().GET(
      '/lists/{listId}/settings/log',
      { params: { path: { listId } } }
    )

    if (!response.ok || !data) {
      logger.error(
        { listId, status: response.status, error },
        'leasingAdapter.getListSettingsLog'
      )
      return { ok: false, err: toError(response.status, error) }
    }
    return {
      ok: true,
      data: z.array(leasing.ListSettingsLogEntrySchema).parse(data.content),
    }
  } catch (err: unknown) {
    logger.error({ err, listId }, 'leasingAdapter.getListSettingsLog')
    return { ok: false, err: 'settings-unavailable' }
  }
}

/** Adds a sent entry to the list's log. */
const logListSent = async (
  listId: string,
  body: leasing.LogListSentRequest
): Promise<AdapterResult<null, ListSettingsError>> => {
  try {
    const { error, response } = await client().POST(
      '/lists/{listId}/settings/log/sent',
      { params: { path: { listId } }, body }
    )

    if (!response.ok) {
      logger.error(
        { listId, status: response.status, error },
        'leasingAdapter.logListSent'
      )
      return { ok: false, err: toError(response.status, error) }
    }
    return { ok: true, data: null }
  } catch (err: unknown) {
    logger.error({ err, listId }, 'leasingAdapter.logListSent')
    return { ok: false, err: 'settings-unavailable' }
  }
}

export { getListSettings, getListSettingsLog, logListSent, updateListSettings }
