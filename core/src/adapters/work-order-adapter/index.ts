import createClient from 'openapi-fetch'
import { z } from 'zod'
import { errorMessage, errorName, logger } from '@onecore/utilities'
import {
  SyncContactToWorkOrderUndoSchema,
  type SyncContactToWorkOrderPayload,
  type SyncContactToWorkOrderUndo,
} from '@onecore/types'
import config from '../../common/config'
import { AdapterResult } from '../types'
import {
  CreateInspectionWorkOrdersResponse,
  CreateInspectionWorkOrdersResponseSchema,
  CreateWorkOrderResponse,
  CreateWorkOrderResponseSchema,
  MaintenanceTeam,
  MaintenanceTeamSchema,
} from '../../services/work-order-service/schemas'
import { components, paths } from './generated/api-types'

export type OdooWorkOrder = components['schemas']['WorkOrder']
export type XpandWorkOrder = components['schemas']['XpandWorkOrder']
export type XpandWorkOrderDetails =
  components['schemas']['XpandWorkOrderDetails']

type SyncContactPaths = paths & {
  '/contacts/{contactCode}/sync': {
    post: {
      parameters: { path: { contactCode: string } }
      requestBody: {
        content: { 'application/json': SyncContactToWorkOrderPayload }
      }
      responses: {
        200: {
          content: {
            'application/json': {
              content: unknown
              skipped: boolean
              undo?: SyncContactToWorkOrderUndo
            }
          }
        }
        400: {
          content: { 'application/json': { error: string } }
        }
        500: {
          content: { 'application/json': { error: string } }
        }
      }
    }
  }
  '/contacts/{contactCode}/undo-sync': {
    post: {
      parameters: { path: { contactCode: string } }
      requestBody: {
        content: { 'application/json': SyncContactToWorkOrderUndo }
      }
      responses: {
        200: {
          content: {
            'application/json': {
              content: { restored: number[]; missing: number[] }
            }
          }
        }
        400: { content: { 'application/json': { error: string } } }
        500: { content: { 'application/json': { error: string } } }
      }
    }
  }
}

const client = () =>
  createClient<SyncContactPaths>({
    baseUrl: config.workOrderService.url,
    headers: {
      'Content-Type': 'application/json',
    },
  })

export const getWorkOrdersByContactCode = async (
  contactCode: string
): Promise<AdapterResult<OdooWorkOrder[], 'unknown'>> => {
  try {
    const fetchResponse = await client().GET(
      '/workOrders/contactCode/{contactCode}',
      {
        params: { path: { contactCode } },
      }
    )

    if (fetchResponse.error) {
      throw fetchResponse.error
    }

    if (!fetchResponse.data.content?.workOrders) {
      throw 'missing-content'
    }

    return {
      ok: true,
      data: fetchResponse.data.content.workOrders,
    }
  } catch (error) {
    logger.error({ error }, 'work-order-adapter.getWorkOrdersByContactCode')
    return { ok: false, err: 'unknown' }
  }
}

export const getWorkOrdersByRentalPropertyId = async (
  rentalPropertyId: string
): Promise<AdapterResult<OdooWorkOrder[], 'unknown'>> => {
  try {
    const fetchResponse = await client().GET(
      '/workOrders/rentalId/{rentalId}',
      {
        params: { path: { rentalId: rentalPropertyId } },
      }
    )

    if (fetchResponse.error) {
      throw fetchResponse.error
    }

    if (!fetchResponse.data.content?.workOrders) {
      throw 'missing-content'
    }

    return {
      ok: true,
      data: fetchResponse.data.content.workOrders,
    }
  } catch (error) {
    logger.error(
      { error },
      'work-order-adapter.getWorkOrdersByRentalPropertyId'
    )
    return { ok: false, err: 'unknown' }
  }
}

export const getWorkOrdersByPropertyId = async (
  propertyId: string
): Promise<AdapterResult<OdooWorkOrder[], 'unknown'>> => {
  try {
    const fetchResponse = await client().GET(
      '/workOrders/propertyId/{propertyId}',
      {
        params: { path: { propertyId } },
      }
    )

    if (fetchResponse.error) {
      throw fetchResponse.error
    }

    if (!fetchResponse.data?.content?.workOrders) {
      throw 'missing-content'
    }

    return {
      ok: true,
      data: fetchResponse.data.content.workOrders,
    }
  } catch (error) {
    logger.error({ error }, 'work-order-adapter.getWorkOrdersByPropertyId')
    return { ok: false, err: 'unknown' }
  }
}

export const getXpandWorkOrdersByContactCode = async (
  contactCode: string,
  {
    skip = 0,
    limit = 100,
    sortAscending,
  }: { skip?: number; limit?: number; sortAscending?: boolean } = {}
): Promise<AdapterResult<XpandWorkOrder[], 'unknown'>> => {
  try {
    const fetchResponse = await client().GET(
      '/workOrders/xpand/contactCode/{contactCode}',
      {
        params: {
          path: { contactCode },
          query: { skip, limit, sortAscending },
        },
      }
    )

    if (fetchResponse.error) {
      throw fetchResponse.error
    }

    if (!fetchResponse.data?.content?.workOrders) {
      throw 'missing-content'
    }

    return {
      ok: true,
      data: fetchResponse.data.content.workOrders as XpandWorkOrder[],
    }
  } catch (error) {
    logger.error(
      { error },
      'work-order-adapter.getXpandWorkOrdersByContactCode'
    )

    return { ok: false, err: 'unknown' }
  }
}

export const getXpandWorkOrdersByRentalPropertyId = async (
  rentalPropertyId: string,
  {
    skip = 0,
    limit = 100,
    sortAscending,
  }: { skip?: number; limit?: number; sortAscending?: boolean } = {}
): Promise<AdapterResult<XpandWorkOrder[], 'unknown'>> => {
  try {
    const fetchResponse = await client().GET(
      '/workOrders/xpand/residenceId/{residenceId}',
      {
        params: {
          path: { residenceId: rentalPropertyId },
          query: { skip, limit, sortAscending },
        },
      }
    )

    if (fetchResponse.error) {
      throw fetchResponse.error
    }

    if (!fetchResponse.data.content?.workOrders) {
      throw 'missing-content'
    }

    return {
      ok: true,
      data: fetchResponse.data?.content.workOrders,
    }
  } catch (error) {
    logger.error(
      { error },
      'work-order-adapter.getXpandWorkOrdersByRentalPropertyId'
    )

    return { ok: false, err: 'unknown' }
  }
}

export const getXpandWorkOrdersByPropertyId = async (
  propertyId: string,
  {
    skip = 0,
    limit = 100,
    sortAscending,
  }: { skip?: number; limit?: number; sortAscending?: boolean } = {}
): Promise<AdapterResult<XpandWorkOrder[], 'unknown'>> => {
  try {
    const fetchResponse = await client().GET(
      '/workOrders/xpand/propertyId/{propertyId}',
      {
        params: {
          path: { propertyId },
          query: { skip, limit, sortAscending },
        },
      }
    )

    if (fetchResponse.error) {
      throw fetchResponse.error
    }

    if (!fetchResponse.data?.content?.workOrders) {
      throw 'missing-content'
    }

    return {
      ok: true,
      data: fetchResponse.data.content.workOrders,
    }
  } catch (error) {
    logger.error({ error }, 'work-order-adapter.getXpandWorkOrdersByPropertyId')

    return { ok: false, err: 'unknown' }
  }
}

export const getWorkOrdersByBuildingId = async (
  buildingId: string
): Promise<AdapterResult<OdooWorkOrder[], 'unknown'>> => {
  try {
    const fetchResponse = await client().GET(
      '/workOrders/buildingId/{buildingId}',
      {
        params: { path: { buildingId } },
      }
    )

    if (fetchResponse.error) {
      throw fetchResponse.error
    }

    if (!fetchResponse.data?.content?.workOrders) {
      throw 'missing-content'
    }

    return {
      ok: true,
      data: fetchResponse.data.content.workOrders,
    }
  } catch (error) {
    logger.error({ error }, 'work-order-adapter.getWorkOrdersByBuildingId')
    return { ok: false, err: 'unknown' }
  }
}

export const getXpandWorkOrdersByBuildingId = async (
  buildingId: string,
  {
    skip = 0,
    limit = 100,
    sortAscending,
  }: { skip?: number; limit?: number; sortAscending?: boolean } = {}
): Promise<AdapterResult<XpandWorkOrder[], 'unknown'>> => {
  try {
    const fetchResponse = await client().GET(
      '/workOrders/xpand/buildingId/{buildingId}',
      {
        params: {
          path: { buildingId },
          query: { skip, limit, sortAscending },
        },
      }
    )

    if (fetchResponse.error) {
      throw fetchResponse.error
    }

    if (!fetchResponse.data?.content?.workOrders) {
      throw 'missing-content'
    }

    return {
      ok: true,
      data: fetchResponse.data.content.workOrders,
    }
  } catch (error) {
    logger.error({ error }, 'work-order-adapter.getXpandWorkOrdersByBuildingId')

    return { ok: false, err: 'unknown' }
  }
}

export const getWorkOrdersByMaintenanceUnitCode = async (
  maintenanceUnitCode: string
): Promise<AdapterResult<OdooWorkOrder[], 'unknown'>> => {
  try {
    const fetchResponse = await client().GET(
      '/workOrders/maintenanceUnitCode/{maintenanceUnitCode}',
      {
        params: { path: { maintenanceUnitCode } },
      }
    )

    if (fetchResponse.error) {
      throw fetchResponse.error
    }

    if (!fetchResponse.data?.content?.workOrders) {
      throw 'missing-content'
    }

    return {
      ok: true,
      data: fetchResponse.data.content.workOrders,
    }
  } catch (error) {
    logger.error(
      { error },
      'work-order-adapter.getWorkOrdersByMaintenanceUnitCode'
    )
    return { ok: false, err: 'unknown' }
  }
}

export const getXpandWorkOrdersByMaintenanceUnitCode = async (
  maintenanceUnitCode: string,
  {
    skip = 0,
    limit = 100,
    sortAscending,
  }: { skip?: number; limit?: number; sortAscending?: boolean } = {}
): Promise<AdapterResult<XpandWorkOrder[], 'unknown'>> => {
  try {
    const fetchResponse = await client().GET(
      '/workOrders/xpand/maintenanceUnitCode/{maintenanceUnitCode}',
      {
        params: {
          path: { maintenanceUnitCode },
          query: { skip, limit, sortAscending },
        },
      }
    )

    if (fetchResponse.error) {
      throw fetchResponse.error
    }

    if (!fetchResponse.data?.content?.workOrders) {
      throw 'missing-content'
    }

    return {
      ok: true,
      data: fetchResponse.data.content.workOrders,
    }
  } catch (error) {
    logger.error(
      { error },
      'work-order-adapter.getXpandWorkOrdersByMaintenanceUnitCode'
    )

    return { ok: false, err: 'unknown' }
  }
}

export const getXpandWorkOrderDetails = async (
  workOrderCode: string
): Promise<AdapterResult<XpandWorkOrderDetails, 'not-found' | 'unknown'>> => {
  try {
    const fetchResponse = await client().GET('/workOrders/xpand/{code}', {
      params: { path: { code: workOrderCode } },
    })

    if (fetchResponse.response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    if (fetchResponse.data?.content) {
      return {
        ok: true,
        data: fetchResponse.data.content,
      }
    }

    return { ok: false, err: 'unknown' }
  } catch (error) {
    logger.error({ error }, 'work-order-adapter.getXpandWorkOrderDetails')
    return { ok: false, err: 'unknown' }
  }
}

export const getWorkOrderByCode = async (
  code: string
): Promise<AdapterResult<OdooWorkOrder, 'not-found' | 'unknown'>> => {
  try {
    // Errand codes are formatted `od-<id>`; the id is the Odoo record id.
    const id = code.replace(/^od-/i, '')

    const fetchResponse = await client().GET('/workOrders/id/{id}', {
      params: { path: { id } },
    })

    if (fetchResponse.response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    if (fetchResponse.error) {
      throw fetchResponse.error
    }

    if (!fetchResponse.data.content?.workOrder) {
      throw 'missing-content'
    }

    return {
      ok: true,
      data: fetchResponse.data.content.workOrder,
    }
  } catch (error) {
    logger.error({ error }, 'work-order-adapter.getWorkOrderByCode')
    return { ok: false, err: 'unknown' }
  }
}

export const createWorkOrder = async (
  CreateWorkOrder: components['schemas']['CreateWorkOrderBody']
): Promise<AdapterResult<CreateWorkOrderResponse, string>> => {
  try {
    const fetchResponse = await client().POST('/workOrders', {
      body: CreateWorkOrder,
    })
    if (fetchResponse.data?.content?.newWorkOrderId !== undefined) {
      const parsed = CreateWorkOrderResponseSchema.safeParse(
        fetchResponse.data.content
      )

      if (!parsed.success) {
        return { ok: false, err: 'schema-error' }
      }

      return {
        ok: true,
        data: parsed.data,
      }
    }

    if (fetchResponse.error) {
      return { ok: false, err: fetchResponse.error.error ?? 'Unknown error' }
    }

    return { ok: false, err: 'unknown' }
  } catch (error) {
    logger.error({ error }, 'work-order-adapter.createWorkOrder')
    const errorMessage = error instanceof Error ? error.message : 'unknown'
    return { ok: false, err: errorMessage }
  }
}

export const getMaintenanceTeams = async (): Promise<
  AdapterResult<
    MaintenanceTeam[],
    'request-failed' | 'schema-error' | 'request-error'
  >
> => {
  try {
    const fetchResponse = await client().GET('/workOrders/maintenanceTeams', {})

    if (fetchResponse.error) {
      return { ok: false, err: 'request-failed' }
    }

    const parsed = z
      .array(MaintenanceTeamSchema)
      .safeParse(fetchResponse.data?.content)
    if (!parsed.success) {
      return { ok: false, err: 'schema-error' }
    }

    return { ok: true, data: parsed.data }
  } catch (error) {
    logger.error({ error }, 'work-order-adapter.getMaintenanceTeams')
    return { ok: false, err: 'request-error' }
  }
}

export const createInspectionWorkOrders = async (
  body: components['schemas']['CreateInspectionWorkOrdersBody']
): Promise<
  AdapterResult<
    CreateInspectionWorkOrdersResponse,
    'request-failed' | 'schema-error' | 'request-error'
  >
> => {
  try {
    const fetchResponse = await client().POST('/workOrders/fromInspection', {
      body,
    })

    if (fetchResponse.data?.content) {
      const parsed = CreateInspectionWorkOrdersResponseSchema.safeParse(
        fetchResponse.data.content
      )
      if (!parsed.success) {
        return { ok: false, err: 'schema-error' }
      }
      return { ok: true, data: parsed.data }
    }

    return { ok: false, err: 'request-failed' }
  } catch (error) {
    logger.error({ error }, 'work-order-adapter.createInspectionWorkOrders')
    return { ok: false, err: 'request-error' }
  }
}

export const updateWorkOrder = async (
  workOrderId: string,
  message: string
): Promise<AdapterResult<string, string>> => {
  try {
    const fetchResponse = await client().POST(
      '/workOrders/{workOrderId}/update',
      {
        body: { message },
        params: { path: { workOrderId } },
      }
    )
    if (fetchResponse.data?.content?.message) {
      return {
        ok: true,
        data: fetchResponse.data.content.message,
      }
    }

    return { ok: false, err: 'unknown' }
  } catch (error) {
    logger.error({ error }, 'work-order-adapter.updateWorkOrder')
    const errorMessage = error instanceof Error ? error.message : 'unknown'
    return { ok: false, err: errorMessage }
  }
}

export const closeWorkOrder = async (
  workOrderId: string
): Promise<
  AdapterResult<string, 'refused' | 'request-failed' | 'request-error'>
> => {
  try {
    const fetchResponse = await client().POST(
      '/workOrders/{workOrderId}/close',
      {
        params: { path: { workOrderId } },
      }
    )
    // Decided by status, not body shape, so a rolling deploy against an older
    // service (top-level message) still counts a close as done
    if (fetchResponse.response.ok) {
      return {
        ok: true,
        data: fetchResponse.data?.content?.message ?? '',
      }
    }

    // The work-order service has already logged a refusal and its own
    // odoo-error; log anything else (e.g. a 503 from the ingress)
    const { error } = fetchResponse
    if (fetchResponse.response.status === 409) {
      return {
        ok: false,
        err: 'refused',
        message: error && 'reason' in error ? error.reason : undefined,
      }
    }

    if (!(error && 'error' in error && error.error === 'odoo-error')) {
      logger.error(
        { status: fetchResponse.response.status },
        'work-order-adapter.closeWorkOrder'
      )
    }
    return { ok: false, err: 'request-failed' }
  } catch (err) {
    logger.error({ err }, 'work-order-adapter.closeWorkOrder')
    return { ok: false, err: 'request-error' }
  }
}

const SYNC_CONTACT_TIMEOUT_MS = 30_000

export async function syncContactToWorkOrder(
  contactCode: string,
  contactData: Omit<SyncContactToWorkOrderPayload, 'contactCode'>
): Promise<
  AdapterResult<
    { skipped: boolean; undo?: SyncContactToWorkOrderUndo },
    'sync-failed' | 'unknown'
  >
> {
  try {
    const response = await client().POST('/contacts/{contactCode}/sync', {
      params: { path: { contactCode } },
      body: { contactCode, ...contactData },
      // TODO update node version to get rid of this warning
      // eslint-disable-next-line n/no-unsupported-features/node-builtins
      signal: AbortSignal.timeout(SYNC_CONTACT_TIMEOUT_MS),
    })

    if (response.error) {
      logger.error(
        { contactCode, status: response.response.status },
        'work-order-adapter.syncContactToWorkOrder'
      )
      return {
        ok: false,
        err: 'sync-failed',
        statusCode: response.response.status,
      }
    }

    const undo = SyncContactToWorkOrderUndoSchema.safeParse(response.data?.undo)
    return {
      ok: true,
      data: {
        skipped: response.data?.skipped === true,
        ...(undo.success && { undo: undo.data }),
      },
    }
  } catch (error) {
    logger.error(
      {
        contactCode,
        errorName: errorName(error),
        message: errorMessage(error),
      },
      'work-order-adapter.syncContactToWorkOrder'
    )
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

export const undoContactSyncInWorkOrder = async (
  contactCode: string,
  undo: SyncContactToWorkOrderUndo
): Promise<AdapterResult<null, 'undo-failed' | 'unknown'>> => {
  try {
    const response = await client().POST('/contacts/{contactCode}/undo-sync', {
      params: { path: { contactCode } },
      body: undo,
      // eslint-disable-next-line n/no-unsupported-features/node-builtins
      signal: AbortSignal.timeout(SYNC_CONTACT_TIMEOUT_MS),
    })

    if (response.error) {
      logger.error(
        { contactCode, status: response.response.status },
        'work-order-adapter.undoContactSyncInWorkOrder'
      )
      return {
        ok: false,
        err: 'undo-failed',
        statusCode: response.response.status,
      }
    }

    return { ok: true, data: null }
  } catch (error) {
    logger.error(
      {
        contactCode,
        errorName: errorName(error),
        message: errorMessage(error),
      },
      'work-order-adapter.undoContactSyncInWorkOrder'
    )
    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

export type CloseRequestConflictReason = NonNullable<
  paths['/workOrders/{workOrderId}/close-request']['post']['responses'][409]['content']['application/json']['reason']
>

export const requestCloseWorkOrder = async (
  workOrderId: string,
  reason?: string
): Promise<
  | AdapterResult<null, 'unknown'>
  | { ok: false; err: 'conflict'; reason?: CloseRequestConflictReason }
> => {
  try {
    const fetchResponse = await client().POST(
      '/workOrders/{workOrderId}/close-request',
      {
        params: { path: { workOrderId } },
        // An undefined reason is dropped by JSON serialisation, so the service
        // receives {} and Odoo gets no reason.
        body: { reason },
      }
    )

    if (fetchResponse.response.ok) {
      return { ok: true, data: null }
    }

    // Odoo refused: a request is already pending, or the work order is closed
    // or hidden from Mina sidor. The tenant is told so. It is not a failure.
    // The reason is passed on so the caller can tell the three apart.
    if (fetchResponse.response.status === 409) {
      const conflict = fetchResponse.error as
        { reason?: CloseRequestConflictReason } | undefined
      return { ok: false, err: 'conflict', reason: conflict?.reason }
    }

    logger.error(
      { status: fetchResponse.response.status, error: fetchResponse.error },
      'work-order-adapter.requestCloseWorkOrder'
    )
    return { ok: false, err: 'unknown' }
  } catch (error) {
    logger.error({ error }, 'work-order-adapter.requestCloseWorkOrder')
    return { ok: false, err: 'unknown' }
  }
}
