import KoaRouter from '@koa/router'
import { ApartmentInfo, Lease, RentalPropertyInfo } from '@onecore/types'
import {
  logger,
  generateRouteMetadata,
  makeSuccessResponseBody,
} from '@onecore/utilities'
import { z } from 'zod'

import * as leasingAdapter from '../../adapters/leasing-adapter'
import * as propertyManagementAdapter from '../../adapters/property-management-adapter'
import * as workOrderAdapter from '../../adapters/work-order-adapter'
import * as communicationAdapter from '../../adapters/communication-adapter'
import * as propertyBaseAdapter from '../../adapters/property-base-adapter'
import { logOutboundDispatch } from '../../adapters/communication-adapter/log-writes'
import * as schemas from './schemas'
import { registerSchema } from '../../utils/openapi'
import { findActiveHousingContract } from './helpers/active-lease'
import {
  RoomComponent,
  toTenantComponentOptions,
} from './helpers/tenant-component-options'

interface RentalPropertyInfoWithLeases extends RentalPropertyInfo {
  leases: Lease[]
}

/*
  Work-order creation requires apartment fields (maintenance.rental.property in
  Odoo). We know rentalPropertyInfo.property is of type ApartmentInfo when the
  type is 'Lägenhet', but that is not reflected in the RentalPropertyInfo type,
  so we do a little narrowing.
*/
const rentalPropertyIsApartment = (
  rentalPropertyInfo: RentalPropertyInfo
): rentalPropertyInfo is RentalPropertyInfo & {
  property: ApartmentInfo
} => rentalPropertyInfo.type === 'Lägenhet'

/**
 * @swagger
 * openapi: 3.0.0
 * tags:
 *   - name: Work Order Service
 *     description: Operations related to work orders
 * components:
 *   securitySchemes:
 *     bearerAuth:
 *       type: http
 *       scheme: bearer
 *       bearerFormat: JWT
 * security:
 *   - bearerAuth: []
 */
export const routes = (router: KoaRouter) => {
  registerSchema('WorkOrder', schemas.CoreWorkOrderSchema)
  registerSchema('XpandWorkOrder', schemas.CoreXpandWorkOrderSchema)
  registerSchema('MaintenanceTeam', schemas.MaintenanceTeamSchema)
  registerSchema('LogCallRequest', schemas.LogCallRequestSchema)
  registerSchema(
    'CreateInspectionWorkOrdersRequest',
    schemas.CreateInspectionWorkOrdersRequestSchema
  )
  registerSchema(
    'CreateInspectionWorkOrdersResponse',
    schemas.CreateInspectionWorkOrdersResponseSchema
  )
  registerSchema('TenantComponentOption', schemas.TenantComponentOptionSchema)

  /**
   * @swagger
   * /work-orders/data/{identifier}:
   *   get:
   *     summary: Get work order data by different identifiers
   *     tags:
   *       - Work Order Service
   *     description: Retrieves work order data along with associated leases based on the provided identifier type.
   *     parameters:
   *       - in: path
   *         name: identifier
   *         required: true
   *         schema:
   *           type: string
   *         description: The identifier value for fetching work order data.
   *       - in: query
   *         name: handler
   *         required: true
   *         schema:
   *           type: string
   *           enum: [rentalObjectId, leaseId, pnr, phoneNumber, contactCode]
   *         description: The type of the identifier used to fetch work order data.
   *     responses:
   *       '200':
   *         description: Successfully retrieved work order data.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     type: object
   *                     properties:
   *                       rentalPropertyId:
   *                         type: string
   *                       leases:
   *                         type: array
   *                         items:
   *                           type: object
   *                           properties:
   *                             leaseId:
   *                               type: string
   *                             rentalPropertyId:
   *                               type: string
   *                             # Add other lease properties here
   *                 # Add other metadata properties here
   *       '400':
   *         description: Invalid handler
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Invalid handler
   *       '500':
   *         description: Internal server error. Failed to retrieve work order data.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('/work-orders/data/:identifier', async (ctx) => {
    const metadata = generateRouteMetadata(ctx, ['handler'])
    const responseData: RentalPropertyInfoWithLeases[] = []

    const getRentalPropertyInfoWithLeases = async (leases: Lease[]) => {
      for (const lease of leases) {
        const rentalPropertyInfo =
          await propertyManagementAdapter.getRentalPropertyInfo(
            lease.rentalPropertyId
          )
        if (!rentalPropertyInfo) {
          logger.error(
            `Rental property info not found for rental property id: ${lease.rentalPropertyId}`
          )
          continue
        }

        responseData.push({
          ...rentalPropertyInfo,
          leases: [lease],
        })
      }
    }

    const handlers: { [key: string]: () => Promise<void> } = {
      rentalObjectId: async () => {
        const leases = await leasingAdapter.getLeasesByRentalObjectCode(
          ctx.params.identifier,
          { status: ['current', 'upcoming'] }
        )
        if (leases && leases.length > 0) {
          await getRentalPropertyInfoWithLeases(leases)
        } else {
          const rentalPropertyInfo =
            await propertyManagementAdapter.getRentalPropertyInfo(
              ctx.params.identifier
            )
          if (rentalPropertyInfo) {
            responseData.push({
              ...rentalPropertyInfo,
              leases: [],
            })
          }
        }
      },
      leaseId: async () => {
        const lease = await leasingAdapter.getLease(
          encodeURIComponent(ctx.params.identifier)
        )
        if (lease) {
          await getRentalPropertyInfoWithLeases([lease])
        }
      },
      pnr: async () => {
        const contact = await leasingAdapter.getContactForPnr(
          ctx.params.identifier
        )
        const leases = await leasingAdapter.getLeasesByContactCode(
          contact.contactCode,
          { status: ['current', 'upcoming'] }
        )
        if (leases) {
          await getRentalPropertyInfoWithLeases(leases)
        }
      },
      phoneNumber: async () => {
        const contact = await leasingAdapter.getContactByPhoneNumber(
          ctx.params.identifier
        )
        if (contact) {
          const leases = await leasingAdapter.getLeasesByContactCode(
            contact.contactCode,
            { status: ['current', 'upcoming'] }
          )
          if (leases) {
            await getRentalPropertyInfoWithLeases(leases)
          }
        }
      },
      contactCode: async () => {
        const leases = await leasingAdapter.getLeasesByContactCode(
          ctx.params.identifier,
          { status: ['current', 'upcoming'] }
        )
        if (leases) {
          await getRentalPropertyInfoWithLeases(leases)
        }
      },
    }

    try {
      const handlerParam = Array.isArray(ctx.query.handler)
        ? ctx.query.handler[0]
        : ctx.query.handler
      const handler = handlers[handlerParam ?? '']

      if (handler) {
        await handler()
      } else {
        ctx.status = 400
        ctx.body = { error: 'Invalid handler', ...metadata }
        return
      }
    } catch (error) {
      logger.error(error, 'Error retrieving work order')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
      return
    }

    ctx.body = {
      content: responseData,
      ...metadata,
    }
  })

  /**
   * @swagger
   * /work-orders/by-contact-code/{contactCode}:
   *   get:
   *     summary: Get work orders by contact code
   *     tags:
   *       - Work Order Service
   *     description: Retrieves work orders based on the provided contact code.
   *     parameters:
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The contact code used to fetch work orders.
   *     responses:
   *       '200':
   *         description: Successfully retrieved work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     totalCount:
   *                       type: integer
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/WorkOrder'
   *       '500':
   *         description: Internal server error. Failed to retrieve work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('/work-orders/by-contact-code/:contactCode', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    try {
      const result = await workOrderAdapter.getWorkOrdersByContactCode(
        ctx.params.contactCode
      )
      if (result.ok) {
        ctx.status = 200
        ctx.body = {
          content: {
            totalCount: result.data.length,
            workOrders: result.data.map((v): schemas.CoreWorkOrder => ({
              accessCaption: v.AccessCaption,
              caption: v.Caption,
              code: v.Code,
              contactCode: v.ContactCode,
              description: v.Description,
              detailsCaption: v.DetailsCaption,
              externalResource: v.ExternalResource,
              id: v.Id,
              lastChanged: new Date(v.LastChanged),
              priority: v.Priority,
              registered: new Date(v.Registered),
              rentalObjectCode: v.RentalObjectCode,
              status: v.Status,
              closeRequestPending: v.CloseRequestPending,
              dueDate: v.DueDate ? new Date(v.DueDate) : null,
              maintenanceTeam: v.MaintenanceTeam,
              hiddenFromMyPages: v.HiddenFromMyPages,
              workOrderRows: v.WorkOrderRows.map((row) => ({
                description: row.Description,
                locationCode: row.LocationCode,
                equipmentCode: row.EquipmentCode,
              })),
              messages: v.Messages?.map((message) => ({
                id: message.id,
                body: message.body,
                messageType: message.messageType,
                author: message.author,
                createDate: new Date(message.createDate),
              })),
            })),
          },
          ...metadata,
        }
      } else {
        logger.error(
          { error: result.err, metadata },
          'Error getting workOrders by contact code'
        )
        ctx.status = result.statusCode || 500
        ctx.body = { error: result.err, ...metadata }
      }
    } catch (error) {
      logger.error(error, 'Error getting workOrders by contact code')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
      return
    }
  })

  /**
   * @swagger
   * /work-orders/by-rental-property-id/{rentalPropertyId}:
   *   get:
   *     summary: Get work orders by rental property id
   *     tags:
   *       - Work Order Service
   *     description: Retrieves work orders based on the provided rental property id.
   *     parameters:
   *       - in: path
   *         name: rentalPropertyId
   *         required: true
   *         schema:
   *           type: string
   *         description: The rental property id used to fetch work orders.
   *     responses:
   *       '200':
   *         description: Successfully retrieved work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     totalCount:
   *                       type: integer
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/WorkOrder'
   *       '500':
   *         description: Internal server error. Failed to retrieve work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get(
    '/work-orders/by-rental-property-id/:rentalPropertyId',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      try {
        const result = await workOrderAdapter.getWorkOrdersByRentalPropertyId(
          ctx.params.rentalPropertyId
        )

        if (result.ok) {
          ctx.status = 200
          ctx.body = {
            content: {
              totalCount: result.data.length,
              workOrders: result.data.map((v): schemas.CoreWorkOrder => ({
                accessCaption: v.AccessCaption,
                caption: v.Caption,
                code: v.Code,
                dueDate: v.DueDate ? new Date(v.DueDate) : null,
                maintenanceTeam: v.MaintenanceTeam,
                contactCode: v.ContactCode,
                description: v.Description,
                detailsCaption: v.DetailsCaption,
                externalResource: v.ExternalResource,
                id: v.Id,
                lastChanged: new Date(v.LastChanged),
                priority: v.Priority,
                registered: new Date(v.Registered),
                rentalObjectCode: v.RentalObjectCode,
                status: v.Status,
                closeRequestPending: v.CloseRequestPending,
                url: v.Url,
                workOrderRows: v.WorkOrderRows.map((row) => ({
                  description: row.Description,
                  locationCode: row.LocationCode,
                  equipmentCode: row.EquipmentCode,
                })),
              })),
            },
            ...metadata,
          }
        } else {
          logger.error(
            {
              err: result.err,
              metadata,
            },
            'Error getting workOrders by rental property id'
          )
          ctx.status = result.statusCode || 500
          ctx.body = { error: result.err, ...metadata }
        }
      } catch (error) {
        logger.error(error, 'Error getting workOrders by rental property id')
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }
    }
  )

  /**
   * @swagger
   * /work-orders/by-property-id/{propertyId}:
   *   get:
   *     summary: Get work orders by property id
   *     tags:
   *       - Work Order Service
   *     description: Retrieves work orders based on the provided property id.
   *     parameters:
   *       - in: path
   *         name: propertyId
   *         required: true
   *         schema:
   *           type: string
   *         description: The property id used to fetch work orders.
   *     responses:
   *       '200':
   *         description: Successfully retrieved work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     totalCount:
   *                       type: integer
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/WorkOrder'
   *       '500':
   *         description: Internal server error. Failed to retrieve work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('/work-orders/by-property-id/:propertyId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    try {
      const result = await workOrderAdapter.getWorkOrdersByPropertyId(
        ctx.params.propertyId
      )

      if (result.ok) {
        ctx.status = 200
        ctx.body = {
          content: {
            totalCount: result.data.length,
            workOrders: result.data.map((v): schemas.CoreWorkOrder => ({
              accessCaption: v.AccessCaption,
              caption: v.Caption,
              code: v.Code,
              dueDate: v.DueDate ? new Date(v.DueDate) : null,
              maintenanceTeam: v.MaintenanceTeam,
              contactCode: v.ContactCode,
              description: v.Description,
              detailsCaption: v.DetailsCaption,
              externalResource: v.ExternalResource,
              id: v.Id,
              lastChanged: new Date(v.LastChanged),
              priority: v.Priority,
              registered: new Date(v.Registered),
              rentalObjectCode: v.RentalObjectCode,
              status: v.Status,
              closeRequestPending: v.CloseRequestPending,
              url: v.Url,
              workOrderRows: v.WorkOrderRows.map((row) => ({
                description: row.Description,
                locationCode: row.LocationCode,
                equipmentCode: row.EquipmentCode,
              })),
            })),
          },
          ...metadata,
        }
      } else {
        logger.error(
          {
            err: result.err,
            metadata,
          },
          'Error getting workOrders by property id'
        )
        ctx.status = result.statusCode || 500
        ctx.body = { error: result.err, ...metadata }
      }
    } catch (error) {
      logger.error(error, 'Error getting workOrders by property id')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
      return
    }
  })

  /**
   * @swagger
   * /work-orders/by-building-id/{buildingId}:
   *   get:
   *     summary: Get work orders by building id
   *     tags:
   *       - Work Order Service
   *     description: Retrieves work orders based on the provided building id.
   *     parameters:
   *       - in: path
   *         name: buildingId
   *         required: true
   *         schema:
   *           type: string
   *         description: The building id used to fetch work orders.
   *     responses:
   *       '200':
   *         description: Successfully retrieved work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     totalCount:
   *                       type: integer
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/WorkOrder'
   *       '500':
   *         description: Internal server error. Failed to retrieve work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('/work-orders/by-building-id/:buildingId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    try {
      const result = await workOrderAdapter.getWorkOrdersByBuildingId(
        ctx.params.buildingId
      )

      if (result.ok) {
        ctx.status = 200
        ctx.body = {
          content: {
            totalCount: result.data.length,
            workOrders: result.data.map((v): schemas.CoreWorkOrder => ({
              accessCaption: v.AccessCaption,
              caption: v.Caption,
              code: v.Code,
              dueDate: v.DueDate ? new Date(v.DueDate) : null,
              maintenanceTeam: v.MaintenanceTeam,
              contactCode: v.ContactCode,
              description: v.Description,
              detailsCaption: v.DetailsCaption,
              externalResource: v.ExternalResource,
              id: v.Id,
              lastChanged: new Date(v.LastChanged),
              priority: v.Priority,
              registered: new Date(v.Registered),
              rentalObjectCode: v.RentalObjectCode,
              status: v.Status,
              closeRequestPending: v.CloseRequestPending,
              url: v.Url,
              workOrderRows: v.WorkOrderRows.map((row) => ({
                description: row.Description,
                locationCode: row.LocationCode,
                equipmentCode: row.EquipmentCode,
              })),
            })),
          },
          ...metadata,
        }
      } else {
        logger.error(
          {
            err: result.err,
            metadata,
          },
          'Error getting workOrders by building id'
        )
        ctx.status = result.statusCode || 500
        ctx.body = { error: result.err, ...metadata }
      }
    } catch (error) {
      logger.error(error, 'Error getting workOrders by building id')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
      return
    }
  })

  /**
   * @swagger
   * /work-orders/by-maintenance-unit-code/{maintenanceUnitCode}:
   *   get:
   *     summary: Get work orders by maintenance unit code
   *     tags:
   *       - Work Order Service
   *     description: Retrieves work orders based on the provided maintenance unit code.
   *     parameters:
   *       - in: path
   *         name: maintenanceUnitCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The maintenance unit code used to fetch work orders.
   *     responses:
   *       '200':
   *         description: Successfully retrieved work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     totalCount:
   *                       type: integer
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/WorkOrder'
   *       '500':
   *         description: Internal server error. Failed to retrieve work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get(
    '/work-orders/by-maintenance-unit-code/:maintenanceUnitCode',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      try {
        const result =
          await workOrderAdapter.getWorkOrdersByMaintenanceUnitCode(
            ctx.params.maintenanceUnitCode
          )

        if (result.ok) {
          ctx.status = 200
          ctx.body = {
            content: {
              totalCount: result.data.length,
              workOrders: result.data.map((v): schemas.CoreWorkOrder => ({
                accessCaption: v.AccessCaption,
                caption: v.Caption,
                code: v.Code,
                dueDate: v.DueDate ? new Date(v.DueDate) : null,
                maintenanceTeam: v.MaintenanceTeam,
                contactCode: v.ContactCode,
                description: v.Description,
                detailsCaption: v.DetailsCaption,
                externalResource: v.ExternalResource,
                id: v.Id,
                lastChanged: new Date(v.LastChanged),
                priority: v.Priority,
                registered: new Date(v.Registered),
                rentalObjectCode: v.RentalObjectCode,
                status: v.Status,
                closeRequestPending: v.CloseRequestPending,
                url: v.Url,
                workOrderRows: v.WorkOrderRows.map((row) => ({
                  description: row.Description,
                  locationCode: row.LocationCode,
                  equipmentCode: row.EquipmentCode,
                })),
              })),
            },
            ...metadata,
          }
        } else {
          logger.error(
            {
              err: result.err,
              metadata,
            },
            'Error getting workOrders by maintenance unit code'
          )
          ctx.status = result.statusCode || 500
          ctx.body = { error: result.err, ...metadata }
        }
      } catch (error) {
        logger.error(error, 'Error getting workOrders by maintenance unit code')
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }
    }
  )

  /**
   * @swagger
   * /work-orders/xpand/by-contact-code/{contactCode}:
   *   get:
   *     summary: Get work orders by contact code from xpand
   *     tags:
   *       - Work Order Service
   *     description: Retrieves work orders from xpand based on the provided contact code.
   *     parameters:
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The contact code used to fetch work orders.
   *       - in: query
   *         name: skip
   *         required: false
   *         schema:
   *           type: number
   *         description: The number of work orders to skip.
   *       - in: query
   *         name: limit
   *         required: false
   *         schema:
   *           type: number
   *         description: The number of work orders to fetch.
   *       - in: query
   *         name: sortAscending
   *         required: false
   *         schema:
   *           type: boolean
   *         description: Whether to sort the work orders by ascending creation date.
   *     responses:
   *       '200':
   *         description: Successfully retrieved work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     totalCount:
   *                       type: integer
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/XpandWorkOrder'
   *       '500':
   *         description: Internal server error. Failed to retrieve work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('/work-orders/xpand/by-contact-code/:contactCode', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const parsedParams = schemas.GetWorkOrdersFromXpandQuerySchema.safeParse(
      ctx.query
    )
    if (!parsedParams.success) {
      ctx.status = 400
      ctx.body = {
        error: 'Invalid query parameters',
        ...metadata,
      }
      return
    }

    const { skip, limit, sortAscending } = parsedParams.data

    try {
      const result = await workOrderAdapter.getXpandWorkOrdersByContactCode(
        ctx.params.contactCode,
        { skip, limit, sortAscending }
      )

      if (result.ok) {
        ctx.status = 200
        ctx.body = {
          content: {
            totalCount: result.data.length,
            workOrders: result.data.map((v): schemas.CoreXpandWorkOrder => ({
              accessCaption: v.AccessCaption,
              caption: v.Caption,
              code: v.Code,
              contactCode: v.ContactCode,
              id: v.Id,
              lastChanged: new Date(v.LastChanged),
              priority: v.Priority,
              dueDate: v.DueDate ? new Date(v.DueDate) : null,
              registered: new Date(v.Registered),
              rentalObjectCode: v.RentalObjectCode,
              status: v.Status,
            })),
          },
          ...metadata,
        }
      } else {
        logger.error(
          {
            err: result.err,
            metadata,
          },
          'Error getting workOrders by contact code from xpand'
        )
        ctx.status = result.statusCode || 500
        ctx.body = { error: result.err, ...metadata }
      }
    } catch (error) {
      logger.error(error, 'Error getting workOrders by contact code from xpand')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
      return
    }
  })

  /**
   * @swagger
   * /work-orders/xpand/by-rental-property-id/{rentalPropertyId}:
   *   get:
   *     summary: Get work orders by rental property id from xpand
   *     tags:
   *       - Work Order Service
   *     description: Retrieves work orders based on the provided rental property id.
   *     parameters:
   *       - in: path
   *         name: rentalPropertyId
   *         required: true
   *         schema:
   *           type: string
   *         description: The rental property id used to fetch work orders.
   *     responses:
   *       '200':
   *         description: Successfully retrieved work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     totalCount:
   *                       type: integer
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/XpandWorkOrder'
   *       '500':
   *         description: Internal server error. Failed to retrieve work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get(
    '/work-orders/xpand/by-rental-property-id/:rentalPropertyId',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const parsedParams = schemas.GetWorkOrdersFromXpandQuerySchema.safeParse(
        ctx.query
      )
      if (!parsedParams.success) {
        ctx.status = 400
        ctx.body = {
          error: 'Invalid query parameters',
          ...metadata,
        }
        return
      }

      const { skip, limit, sortAscending } = parsedParams.data

      try {
        const result =
          await workOrderAdapter.getXpandWorkOrdersByRentalPropertyId(
            ctx.params.rentalPropertyId,
            { skip, limit, sortAscending }
          )

        if (result.ok) {
          ctx.status = 200
          ctx.body = {
            content: {
              totalCount: result.data.length,
              workOrders: result.data.map((v): schemas.CoreXpandWorkOrder => ({
                accessCaption: v.AccessCaption,
                caption: v.Caption,
                code: v.Code,
                contactCode: v.ContactCode,
                id: v.Id,
                lastChanged: new Date(v.LastChanged),
                priority: v.Priority,
                dueDate: v.DueDate ? new Date(v.DueDate) : null,
                registered: new Date(v.Registered),
                rentalObjectCode: v.RentalObjectCode,
                status: v.Status,
              })),
            },
            ...metadata,
          }
        } else {
          logger.error(
            {
              err: result.err,
              metadata,
            },
            'Error getting workOrders by rental property id from xpand'
          )
          ctx.status = result.statusCode || 500
          ctx.body = { error: result.err, ...metadata }
        }
      } catch (error) {
        logger.error(
          error,
          'Error getting workOrders by rental property id from xpand'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }
    }
  )

  /**
   * @swagger
   * /work-orders/xpand/by-property-id/{propertyId}:
   *   get:
   *     summary: Get work orders by property id from xpand
   *     tags:
   *       - Work Order Service
   *     description: Retrieves work orders based on the provided property id.
   *     parameters:
   *       - in: path
   *         name: propertyId
   *         required: true
   *         schema:
   *           type: string
   *         description: The property id used to fetch work orders.
   *     responses:
   *       '200':
   *         description: Successfully retrieved work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     totalCount:
   *                       type: integer
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/XpandWorkOrder'
   *       '500':
   *         description: Internal server error. Failed to retrieve work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('/work-orders/xpand/by-property-id/:propertyId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const parsedParams = schemas.GetWorkOrdersFromXpandQuerySchema.safeParse(
      ctx.query
    )
    if (!parsedParams.success) {
      ctx.status = 400
      ctx.body = {
        error: 'Invalid query parameters',
        ...metadata,
      }
      return
    }

    const { skip, limit, sortAscending } = parsedParams.data

    try {
      const result = await workOrderAdapter.getXpandWorkOrdersByPropertyId(
        ctx.params.propertyId,
        { skip, limit, sortAscending }
      )

      if (result.ok) {
        ctx.status = 200
        ctx.body = {
          content: {
            totalCount: result.data.length,
            workOrders: result.data.map((v): schemas.CoreXpandWorkOrder => ({
              accessCaption: v.AccessCaption,
              caption: v.Caption,
              code: v.Code,
              contactCode: v.ContactCode,
              id: v.Id,
              lastChanged: new Date(v.LastChanged),
              priority: v.Priority,
              dueDate: v.DueDate ? new Date(v.DueDate) : null,
              registered: new Date(v.Registered),
              rentalObjectCode: v.RentalObjectCode,
              status: v.Status,
            })),
          },
          ...metadata,
        }
      } else {
        logger.error(
          {
            err: result.err,
            metadata,
          },
          'Error getting workOrders by property id from xpand'
        )
        ctx.status = result.statusCode || 500
        ctx.body = { error: result.err, ...metadata }
      }
    } catch (error) {
      logger.error(error, 'Error getting workOrders by property id from xpand')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
      return
    }
  })

  /**
   * @swagger
   * /work-orders/xpand/by-building-id/{buildingId}:
   *   get:
   *     summary: Get work orders by building id from xpand
   *     tags:
   *       - Work Order Service
   *     description: Retrieves work orders based on the provided building id.
   *     parameters:
   *       - in: path
   *         name: buildingId
   *         required: true
   *         schema:
   *           type: string
   *         description: The building id used to fetch work orders.
   *     responses:
   *       '200':
   *         description: Successfully retrieved work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     totalCount:
   *                       type: integer
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/XpandWorkOrder'
   *       '500':
   *         description: Internal server error. Failed to retrieve work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('/work-orders/xpand/by-building-id/:buildingId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const parsedParams = schemas.GetWorkOrdersFromXpandQuerySchema.safeParse(
      ctx.query
    )
    if (!parsedParams.success) {
      ctx.status = 400
      ctx.body = {
        error: 'Invalid query parameters',
        ...metadata,
      }
      return
    }

    const { skip, limit, sortAscending } = parsedParams.data

    try {
      const result = await workOrderAdapter.getXpandWorkOrdersByBuildingId(
        ctx.params.buildingId,
        { skip, limit, sortAscending }
      )

      if (result.ok) {
        ctx.status = 200
        ctx.body = {
          content: {
            totalCount: result.data.length,
            workOrders: result.data.map((v): schemas.CoreXpandWorkOrder => ({
              accessCaption: v.AccessCaption,
              caption: v.Caption,
              code: v.Code,
              contactCode: v.ContactCode,
              id: v.Id,
              lastChanged: new Date(v.LastChanged),
              priority: v.Priority,
              dueDate: v.DueDate ? new Date(v.DueDate) : null,
              registered: new Date(v.Registered),
              rentalObjectCode: v.RentalObjectCode,
              status: v.Status,
            })),
          },
          ...metadata,
        }
      } else {
        logger.error(
          {
            err: result.err,
            metadata,
          },
          'Error getting workOrders by building id from xpand'
        )
        ctx.status = result.statusCode || 500
        ctx.body = { error: result.err, ...metadata }
      }
    } catch (error) {
      logger.error(error, 'Error getting workOrders by building id from xpand')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
      return
    }
  })

  /**
   * @swagger
   * /work-orders/xpand/by-maintenance-unit-code/{maintenanceUnitCode}:
   *   get:
   *     summary: Get work orders by maintenance unit code from xpand
   *     tags:
   *       - Work Order Service
   *     description: Retrieves work orders based on the provided maintenance unit code.
   *     parameters:
   *       - in: path
   *         name: maintenanceUnitCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The maintenance unit code used to fetch work orders.
   *       - in: query
   *         name: skip
   *         required: false
   *         schema:
   *           type: number
   *         description: The number of work orders to skip.
   *       - in: query
   *         name: limit
   *         required: false
   *         schema:
   *           type: number
   *         description: The number of work orders to fetch.
   *       - in: query
   *         name: sortAscending
   *         required: false
   *         schema:
   *           type: boolean
   *         description: Whether to sort the work orders by ascending creation date.
   *     responses:
   *       '200':
   *         description: Successfully retrieved work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     totalCount:
   *                       type: integer
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/XpandWorkOrder'
   *       '500':
   *         description: Internal server error. Failed to retrieve work orders.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get(
    '/work-orders/xpand/by-maintenance-unit-code/:maintenanceUnitCode',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const parsedParams = schemas.GetWorkOrdersFromXpandQuerySchema.safeParse(
        ctx.query
      )
      if (!parsedParams.success) {
        ctx.status = 400
        ctx.body = {
          error: 'Invalid query parameters',
          ...metadata,
        }
        return
      }

      const { skip, limit, sortAscending } = parsedParams.data

      try {
        const result =
          await workOrderAdapter.getXpandWorkOrdersByMaintenanceUnitCode(
            ctx.params.maintenanceUnitCode,
            { skip, limit, sortAscending }
          )

        if (result.ok) {
          ctx.status = 200
          ctx.body = {
            content: {
              totalCount: result.data.length,
              workOrders: result.data.map((v): schemas.CoreXpandWorkOrder => ({
                accessCaption: v.AccessCaption,
                caption: v.Caption,
                code: v.Code,
                contactCode: v.ContactCode,
                id: v.Id,
                lastChanged: new Date(v.LastChanged),
                priority: v.Priority,
                dueDate: v.DueDate ? new Date(v.DueDate) : null,
                registered: new Date(v.Registered),
                rentalObjectCode: v.RentalObjectCode,
                status: v.Status,
              })),
            },
            ...metadata,
          }
        } else {
          logger.error(
            {
              err: result.err,
              metadata,
            },
            'Error getting workOrders by maintenance unit code from xpand'
          )
          ctx.status = result.statusCode || 500
          ctx.body = { error: result.err, ...metadata }
        }
      } catch (error) {
        logger.error(
          error,
          'Error getting workOrders by maintenance unit code from xpand'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }
    }
  )

  /**
   * @swagger
   * /work-orders/by-code/{code}:
   *   get:
   *     summary: Get a single work order by its errand code
   *     tags:
   *       - Work Order Service
   *     description: >
   *       Retrieves a single Odoo work order (errand) by its code. The code may be
   *       provided with or without the `od-` prefix (e.g. `od-12345` or `12345`).
   *     parameters:
   *       - in: path
   *         name: code
   *         required: true
   *         schema:
   *           type: string
   *         description: The errand code, with or without the `od-` prefix.
   *     responses:
   *       '200':
   *         description: Successfully retrieved the work order.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/WorkOrder'
   *       '404':
   *         description: Work order not found.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Work order not found
   *       '500':
   *         description: Internal server error. Failed to retrieve the work order.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('/work-orders/by-code/:code', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    try {
      const result = await workOrderAdapter.getWorkOrderByCode(ctx.params.code)

      if (result.ok) {
        const v = result.data
        ctx.status = 200
        ctx.body = {
          content: {
            accessCaption: v.AccessCaption,
            caption: v.Caption,
            code: v.Code,
            dueDate: v.DueDate ? new Date(v.DueDate) : null,
            maintenanceTeam: v.MaintenanceTeam,
            contactCode: v.ContactCode,
            description: v.Description,
            detailsCaption: v.DetailsCaption,
            externalResource: v.ExternalResource,
            id: v.Id,
            lastChanged: new Date(v.LastChanged),
            priority: v.Priority,
            registered: new Date(v.Registered),
            rentalObjectCode: v.RentalObjectCode,
            status: v.Status,
            closeRequestPending: v.CloseRequestPending,
            url: v.Url,
            workOrderRows: v.WorkOrderRows.map((row) => ({
              description: row.Description,
              locationCode: row.LocationCode,
              equipmentCode: row.EquipmentCode,
            })),
          } satisfies schemas.CoreWorkOrder,
          ...metadata,
        }
        return
      }

      if (result.err === 'not-found') {
        ctx.status = 404
        ctx.body = { error: 'Work order not found', ...metadata }
        return
      }

      logger.error(
        { err: result.err, metadata },
        'Error getting work order by code'
      )
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    } catch (error) {
      logger.error(error, 'Error getting work order by code')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /work-orders/xpand/{code}:
   *   get:
   *     summary: Get work order details by rental property id from xpand
   *     tags:
   *       - Work Order Service
   *     description: Retrieves work order details.
   *     parameters:
   *       - in: path
   *         name: code
   *         required: true
   *         schema:
   *           type: string
   *         description: The work order code to fetch details for.
   *     responses:
   *       '200':
   *         description: Successfully retrieved work order.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/XpandWorkOrder'
   *       '404':
   *         description: Work order not found.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Work order not found
   *       '500':
   *         description: Internal server error. Failed to retrieve work order.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('/work-orders/xpand/:code', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    try {
      const result = await workOrderAdapter.getXpandWorkOrderDetails(
        ctx.params.code
      )
      if (result.ok) {
        ctx.status = 200
        ctx.body = {
          content: {
            id: result.data.Id,
            accessCaption: result.data.AccessCaption,
            caption: result.data.Caption,
            code: result.data.Code,
            contactCode: result.data.ContactCode,
            lastChanged: new Date(result.data.LastChanged),
            priority: result.data.Priority,
            registered: new Date(result.data.Registered),
            dueDate: result.data.DueDate ? new Date(result.data.DueDate) : null,
            rentalObjectCode: result.data.RentalObjectCode,
            status: result.data.Status,
            workOrderRows: result.data.WorkOrderRows.map((row) => ({
              description: row.Description,
              locationCode: row.LocationCode,
              equipmentCode: row.EquipmentCode,
            })),
            description: result.data.Description,
          } satisfies schemas.CoreXpandWorkOrderDetails,
          ...metadata,
        }
      } else {
        if (result.err === 'not-found') {
          ctx.status = 404
          ctx.body = { error: 'Work order not found', ...metadata }
          return
        }

        logger.error(
          {
            err: result.err,
            metadata,
          },
          'Error getting workOrders by rental property id from xpand'
        )
        ctx.status = result.statusCode || 500
        ctx.body = { error: result.err, ...metadata }
      }
    } catch (error) {
      logger.error(
        error,
        'Error getting workOrders by rental property id from xpand'
      )
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
      return
    }
  })

  /**
   * @swagger
   * /work-orders:
   *   post:
   *     summary: Create a new work order
   *     tags:
   *       - Work Order Service
   *     description: Creates a new work order.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               ContactCode:
   *                 type: string
   *                 description: The contact code of the tenant.
   *               RentalObjectCode:
   *                 type: string
   *                 description: The rental property ID.
   *               Rows:
   *                 type: array
   *                 items:
   *                   type: object
   *                   properties:
   *                     LocationCode:
   *                       type: string
   *                       description: The location code of the work order.
   *                     ComponentIds:
   *                       type: array
   *                       nullable: true
   *                       items:
   *                         type: string
   *                       description: Ids of the components the tenant picked for this row, from GET /work-orders/component-options.
   *                     # Add other work order properties here
   *               AccessOptions:
   *                 type: object
   *                 description: Access options for the work order.
   *               Pet:
   *                 type: object
   *                 description: Pet information for the work order.
   *               Images:
   *                 type: array
   *                 items:
   *                   type: string
   *                   format: uri
   *                   description: URLs of images related to the work order.
   *     responses:
   *       '200':
   *         description: Successfully created the work order.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 message:
   *                   type: string
   *                   example: Work order created
   *       '400':
   *         description: Bad request. Missing or invalid parameters.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 reason:
   *                   type: string
   *                   example: ContactCode is missing
   *       '404':
   *         description: Not found. Rental property or active lease not found.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 reason:
   *                   type: string
   *                   example: Rental property not found
   *       '500':
   *         description: Internal server error. Failed to create the work order.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Failed to create a new work order
   *     security:
   *       - bearerAuth: []
   */
  router.post('/work-orders', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    try {
      const {
        ContactCode,
        RentalObjectCode,
        Rows,
        AccessOptions,
        HearingImpaired,
        Pet,
        Images,
      } = ctx.request.body

      const reason = !ContactCode
        ? 'ContactCode is missing'
        : !RentalObjectCode
          ? 'RentalObjectCode is missing'
          : Rows.length === 0
            ? 'No work orders found in request'
            : null

      if (reason) {
        ctx.status = 400
        ctx.body = {
          reason,
          ...metadata,
        }
        return
      }

      // Get rental property info
      const rentalPropertyInfo =
        await propertyManagementAdapter.getRentalPropertyInfo(RentalObjectCode)
      if (!rentalPropertyInfo) {
        ctx.status = 404
        ctx.body = {
          reason: 'Rental property not found',
          ...metadata,
        }
        return
      }

      if (!rentalPropertyIsApartment(rentalPropertyInfo)) {
        ctx.status = 400
        ctx.body = {
          reason: 'Rental property is not an apartment',
          ...metadata,
        }
        return
      }

      // Get tenant with leases by contact code
      const tenant = await leasingAdapter.getTenantByContactCode(ContactCode)
      if (!tenant.ok) {
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      const lease = findActiveHousingContract(
        tenant.data.housingContracts,
        RentalObjectCode
      )

      if (!lease) {
        ctx.status = 404
        ctx.body = {
          reason: 'Cannot find active lease for rental property',
          ...metadata,
        }
        return
      }

      // Work-order API expects Xpand's 0/1 for isMainNumber (external consumers
      // depend on it) — convert from the boolean our contact endpoints now return
      const tenantForWorkOrder = {
        ...tenant.data,
        phoneNumbers: tenant.data.phoneNumbers?.map((p) => ({
          ...p,
          isMainNumber: Number(p.isMainNumber),
        })),
      }

      const result = await workOrderAdapter.createWorkOrder({
        rentalProperty: rentalPropertyInfo,
        tenant: tenantForWorkOrder,
        // @ts-expect-error leaseStartDate and other dates are typed as Date, but they are actually strings
        lease,
        details: {
          ContactCode,
          RentalObjectCode,
          AccessOptions,
          HearingImpaired,
          Pet,
          Images,
          Rows,
        },
      })

      if (!result.ok) {
        throw result.err
      }

      ctx.status = 200
      ctx.body = {
        message: `Work orders created`,
        // TODO better handling/response when there is an error with creating one or more work orders in the batch
        ...metadata,
      }
    } catch (error) {
      logger.error(error, 'Error creating new work orders')
      ctx.status = 500
      ctx.body = {
        error: 'Failed to create new work orders',
        ...metadata,
      }
    }
  })

  /**
   * @swagger
   * /work-orders/component-options:
   *   get:
   *     summary: List the appliance components a tenant can pick in a fault report
   *     tags:
   *       - Work Order Service
   *     description: |
   *       Returns the components in the rooms of the rental object whose type
   *       matches an appliance equipment code, with the codes each one matches.
   *       The contact must have an active lease on the rental object. Prices,
   *       serial numbers and warranty data are left out.
   *     parameters:
   *       - in: query
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The contact code of the tenant.
   *       - in: query
   *         name: rentalObjectCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The rental object code of the flat.
   *     responses:
   *       '200':
   *         description: The matching components; an empty list when none match.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/TenantComponentOption'
   *       '400':
   *         description: contactCode or rentalObjectCode is missing.
   *       '404':
   *         description: The contact is not found, is not a tenant, or has no active lease on the rental object.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 reason:
   *                   type: string
   *                   enum: [contact-not-found, contact-not-tenant, no-valid-housing-contract, no-active-lease]
   *       '500':
   *         description: Internal server error. Reading the tenant, rooms or components failed.
   *     security:
   *       - bearerAuth: []
   */
  router.get('/work-orders/component-options', async (ctx) => {
    const metadata = generateRouteMetadata(ctx, [
      'contactCode',
      'rentalObjectCode',
    ])

    const query = schemas.TenantComponentOptionsQuerySchema.safeParse(ctx.query)
    if (!query.success) {
      ctx.status = 400
      ctx.body = { error: query.error.errors, ...metadata }
      return
    }
    const { contactCode, rentalObjectCode } = query.data

    const tenant = await leasingAdapter.getTenantByContactCode(contactCode)
    if (!tenant.ok) {
      if (
        tenant.err === 'contact-not-found' ||
        tenant.err === 'contact-not-tenant' ||
        tenant.err === 'no-valid-housing-contract'
      ) {
        logger.warn(
          { reason: tenant.err },
          'GET /work-orders/component-options: no tenant'
        )
        ctx.status = 404
        ctx.body = { reason: tenant.err, ...metadata }
        return
      }
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
      return
    }

    const lease = findActiveHousingContract(
      tenant.data.housingContracts,
      rentalObjectCode
    )
    if (!lease) {
      logger.warn(
        'GET /work-orders/component-options: no active lease on rental object'
      )
      ctx.status = 404
      ctx.body = { reason: 'no-active-lease', ...metadata }
      return
    }

    const rooms = await propertyBaseAdapter.getRooms(rentalObjectCode)
    if (!rooms.ok) {
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
      return
    }

    const activeRooms = rooms.data.filter((room) => !room.deleted)
    const componentResults = await Promise.all(
      activeRooms.map((room) =>
        // Installations hang on the room's property object, not on room.id.
        propertyBaseAdapter.getComponentsByRoomId(room.propertyObjectId)
      )
    )

    const componentsByRoom: Record<string, RoomComponent[]> = {}
    for (const [index, result] of componentResults.entries()) {
      if (!result.ok) {
        logger.error(
          { err: result.err },
          'GET /work-orders/component-options: reading room components failed'
        )
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }
      componentsByRoom[activeRooms[index].id] = result.data
    }

    ctx.status = 200
    ctx.body = makeSuccessResponseBody(
      toTenantComponentOptions(activeRooms, componentsByRoom),
      metadata
    )
  })

  /**
   * @swagger
   * /work-orders/maintenance-teams:
   *   get:
   *     summary: List maintenance teams (resursgrupper)
   *     tags:
   *       - Work Order Service
   *     description: Returns the selectable Odoo maintenance teams (resursgrupper) for the inspection work-order picker.
   *     responses:
   *       '200':
   *         description: Maintenance teams retrieved successfully
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/MaintenanceTeam'
   *       '500':
   *         description: Internal server error.
   *     security:
   *       - bearerAuth: []
   */
  router.get('/work-orders/maintenance-teams', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const result = await workOrderAdapter.getMaintenanceTeams()

    if (!result.ok) {
      logger.error({ err: result.err }, 'Error fetching maintenance teams')
      ctx.status = 500
      ctx.body = { error: 'Failed to fetch maintenance teams', ...metadata }
      return
    }

    ctx.status = 200
    ctx.body = { content: result.data, ...metadata }
  })

  /**
   * @swagger
   * /work-orders/from-inspection:
   *   post:
   *     summary: Create work orders from an inspection (one per resursgrupp)
   *     tags:
   *       - Work Order Service
   *     description: >
   *       Resolves the apartment from rentalObjectCode, then creates one work order
   *       per resursgrupp group. Each group is an independent Odoo commit, so the
   *       response reports per-group success/failure.
   *       Each entry in a group's `components` becomes a component row on the
   *       work order with the inspector's note. The note is set only when the row
   *       is created; a re-submit adds new components and leaves existing rows
   *       (and notes edited in Odoo) untouched.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/CreateInspectionWorkOrdersRequest'
   *     responses:
   *       '200':
   *         description: Work orders processed (see per-group results)
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/CreateInspectionWorkOrdersResponse'
   *       '400':
   *         description: Bad request (invalid body or not an apartment).
   *       '404':
   *         description: Rental property not found.
   *       '500':
   *         description: Internal server error.
   *     security:
   *       - bearerAuth: []
   */
  router.post('/work-orders/from-inspection', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    try {
      const { rentalObjectCode, inspectionId, groups } =
        schemas.CreateInspectionWorkOrdersRequestSchema.parse(ctx.request.body)

      const rentalPropertyInfo =
        await propertyManagementAdapter.getRentalPropertyInfo(rentalObjectCode)
      if (!rentalPropertyInfo) {
        ctx.status = 404
        ctx.body = { reason: 'Rental property not found', ...metadata }
        return
      }

      if (!rentalPropertyIsApartment(rentalPropertyInfo)) {
        ctx.status = 400
        ctx.body = {
          reason: 'Rental property is not an apartment',
          ...metadata,
        }
        return
      }

      const result = await workOrderAdapter.createInspectionWorkOrders({
        rentalProperty: rentalPropertyInfo,
        inspectionId,
        groups,
      })

      if (!result.ok) {
        logger.error(
          { err: result.err },
          'Error creating inspection work orders'
        )
        ctx.status = 500
        ctx.body = {
          error: 'Failed to create inspection work orders',
          ...metadata,
        }
        return
      }

      ctx.status = 200
      ctx.body = { content: result.data, ...metadata }
    } catch (error) {
      if (error instanceof z.ZodError) {
        ctx.status = 400
        ctx.body = {
          reason: 'Invalid request body',
          error: error.issues.map(({ message, path }) => ({ message, path })),
          ...metadata,
        }
        return
      }
      logger.error({ err: error }, 'Error creating inspection work orders')
      ctx.status = 500
      ctx.body = {
        error: 'Failed to create inspection work orders',
        ...metadata,
      }
    }
  })

  /**
   * @swagger
   * /work-orders/{workOrderId}/update:
   *   post:
   *     summary: Update a work order with a message
   *     tags:
   *       - Work Order Service
   *     description: Adds a message to the specified work order.
   *     parameters:
   *       - in: path
   *         name: workOrderId
   *         required: true
   *         schema:
   *           type: string
   *         description: The ID of the work order to be updated.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               message:
   *                 type: string
   *                 description: The message to be added to the work order.
   *     responses:
   *       '200':
   *         description: Successfully added the message to the work order.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 message:
   *                   type: string
   *                   example: Message added to work order with ID {workOrderId}
   *       '400':
   *         description: Bad request. Missing or invalid parameters.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 reason:
   *                   type: string
   *                   example: Message is missing from the request body
   *       '500':
   *         description: Internal server error. Failed to add the message to the work order.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 message:
   *                   type: string
   *                   example: Failed to add message to work order with ID {workOrderId}
   *     security:
   *       - bearerAuth: []
   */
  router.post('/work-orders/:workOrderId/update', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { workOrderId } = ctx.params
    const { message } = ctx.request.body

    if (!message) {
      ctx.status = 400
      ctx.body = {
        reason: 'Message is missing from the request body',
        ...metadata,
      }
      return
    }

    try {
      await workOrderAdapter.updateWorkOrder(workOrderId, message)

      ctx.status = 200
      ctx.body = {
        message: `Message added to work order with ID ${workOrderId}`,
        ...metadata,
      }
    } catch (error) {
      logger.error(error, 'Error adding message to work order')

      ctx.status = 500
      ctx.body = {
        message: `Failed to add message to work order with ID ${workOrderId}`,
        ...metadata,
      }
    }
  })

  /**
   * @swagger
   * /work-orders/{workOrderId}/close:
   *   post:
   *     summary: Close a work order
   *     tags:
   *       - Work Order Service
   *     description: Closes a work order based on the provided work order ID.
   *     parameters:
   *       - in: path
   *         name: workOrderId
   *         required: true
   *         schema:
   *           type: string
   *         description: The ID of the work order to be closed.
   *     responses:
   *       '200':
   *         description: Successfully closed the work order.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     message:
   *                       type: string
   *                       example: Work order with ID {workOrderId} updated successfully
   *       '409':
   *         description: >
   *           The work order system refused to close the work order with a
   *           business rule, e.g. a component on the work order has no outcome.
   *           A work order that no longer exists is also refused.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required:
   *                 - error
   *               properties:
   *                 error:
   *                   type: string
   *                   enum: [refused]
   *                 reason:
   *                   type: string
   *                   description: Why the close was refused.
   *       '500':
   *         description: Internal server error. Failed to close the work order.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required:
   *                 - error
   *               properties:
   *                 error:
   *                   type: string
   *                   enum: [close-failed]
   *     security:
   *       - bearerAuth: []
   */
  router.post('/work-orders/:workOrderId/close', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { workOrderId } = ctx.params

    const result = await workOrderAdapter.closeWorkOrder(workOrderId)

    if (result.ok) {
      ctx.status = 200
      ctx.body = makeSuccessResponseBody(
        { message: `Work order with ID ${workOrderId} updated successfully` },
        metadata
      )
      return
    }

    if (result.err === 'refused') {
      ctx.status = 409
      ctx.body = { error: 'refused', reason: result.message, ...metadata }
      return
    }

    ctx.status = 500
    ctx.body = { error: 'close-failed', ...metadata }
  })

  /**
   * @swagger
   * /work-orders/{workOrderId}/close-request:
   *   post:
   *     summary: Request, on the tenant's behalf, that a work order be closed
   *     tags:
   *       - Work Order Service
   *     description: |
   *       Asks for the Odoo work order to be closed. The handler of the case
   *       decides in Odoo; nothing is closed here. Used by Mina sidor via the
   *       .NET API. Staff close with /work-orders/{workOrderId}/close.
   *     parameters:
   *       - in: path
   *         name: workOrderId
   *         required: true
   *         schema:
   *           type: string
   *         description: The Odoo id of the work order.
   *     requestBody:
   *       required: false
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               reason:
   *                 type: string
   *                 maxLength: 1000
   *                 description: Optional reason from the tenant, shown to the handler.
   *     responses:
   *       '200':
   *         description: Close request recorded.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 message:
   *                   type: string
   *                   example: Close requested for work order with ID {workOrderId}
   *       '400':
   *         description: The request body is malformed, or the reason is longer than 1000 characters.
   *       '409':
   *         description: Refused. A request is already pending, or the work order is closed or hidden from Mina sidor.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: close-request-conflict
   *                 reason:
   *                   type: string
   *                   enum: [already_pending, closed, hidden]
   *                   description: Why Odoo refused, so the caller can tell the tenant.
   *       '500':
   *         description: Internal server error. The work-order service or Odoo failed.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 message:
   *                   type: string
   *                   example: Failed to request close of work order with ID {workOrderId}
   *     security:
   *       - bearerAuth: []
   */
  router.post('/work-orders/:workOrderId/close-request', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { workOrderId } = ctx.params

    // An empty POST has no body at all. That is a request without a reason.
    const body = schemas.CloseWorkOrderRequestSchema.safeParse(
      ctx.request.body ?? {}
    )
    if (!body.success) {
      ctx.status = 400
      ctx.body = {
        error: body.error.issues.map(({ message, path }) => ({
          message,
          path,
        })),
        ...metadata,
      }
      return
    }

    const result = await workOrderAdapter.requestCloseWorkOrder(
      workOrderId,
      body.data.reason
    )

    if (result.ok) {
      ctx.status = 200
      ctx.body = {
        message: `Close requested for work order with ID ${workOrderId}`,
        ...metadata,
      }
      return
    }

    if (result.err === 'conflict') {
      ctx.status = 409
      ctx.body = {
        error: 'close-request-conflict',
        reason: result.reason,
        ...metadata,
      }
      return
    }

    ctx.status = 500
    ctx.body = {
      message: `Failed to request close of work order with ID ${workOrderId}`,
      ...metadata,
    }
  })

  /**
   * @swagger
   * /work-orders/send-sms:
   *   post:
   *     summary: Send SMS for a work order
   *     tags:
   *       - Work Order Service
   *     description: Sends an SMS message to the specified phone number for a work order.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               phoneNumber:
   *                 type: string
   *                 description: The phone number to send the SMS to.
   *               text:
   *                 type: string
   *                 description: The message to be sent via SMS.
   *               workOrderCode:
   *                 type: string
   *                 description: od-<odoo id> of the errand, used to link the communication-log entry to the Odoo errand.
   *     responses:
   *       '200':
   *         description: Successfully sent the SMS.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 message:
   *                   type: string
   *                   example: "Sms sent to {phoneNumber}"
   *       '400':
   *         description: Bad request. Missing or invalid parameters.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 reason:
   *                   type: string
   *                   example: "Bad request: phoneNumber and message are required"
   *       '500':
   *         description: Internal server error. Failed to send the SMS.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 message:
   *                   type: string
   *                   example: "Unexpected error sending sms to {phoneNumber}"
   *     security:
   *       - bearerAuth: []
   */
  router.post('/work-orders/send-sms', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const {
      phoneNumber,
      text,
      externalContractorName,
      contactCode,
      triggeredByUser,
      workOrderCode,
    } = ctx.request.body

    if (!phoneNumber || !text) {
      ctx.status = 400
      ctx.body = {
        reason: 'Bad request: phoneNumber and text are required',
        ...metadata,
      }
      return
    }

    try {
      const result = await communicationAdapter.sendWorkOrderSms({
        phoneNumber,
        text,
        externalContractorName,
        contactCode,
        triggeredByUser,
        workOrderCode,
      })

      if (result.ok) {
        ctx.status = 200
        ctx.body = {
          message: `Sms sent to ${phoneNumber}`,
          ...metadata,
        }
      } else {
        logger.error(
          { error: result.err },
          `Error sending sms to ${phoneNumber}, status: ${result.statusCode}`
        )
        ctx.status = result.statusCode ?? 500
        ctx.body = {
          message: `Failed to send sms to ${phoneNumber}, status: ${result.statusCode}`,
          ...metadata,
        }
      }
    } catch (error) {
      logger.error(error, `Unexpected error sending sms to ${phoneNumber}`)
      ctx.status = 500
      ctx.body = {
        message: `Unexpected error sending sms to ${phoneNumber}`,
        ...metadata,
      }
    }
  })

  /**
   * @swagger
   * /work-orders/send-email:
   *   post:
   *     summary: Send email for a work order
   *     tags:
   *       - Work Order Service
   *     description: Sends an email to the specified recipient for a work order.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               to:
   *                 type: string
   *                 description: The email address of the recipient.
   *               subject:
   *                 type: string
   *                 description: The subject of the email.
   *               text:
   *                 type: string
   *                 description: The message to be sent in the email.
   *               workOrderCode:
   *                 type: string
   *                 description: od-<odoo id> of the errand, used to link the communication-log entry to the Odoo errand.
   *     responses:
   *       '200':
   *         description: Successfully sent the email.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 message:
   *                   type: string
   *                   example: "Email sent to {to}"
   *       '400':
   *         description: Bad request. Missing or invalid parameters.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 reason:
   *                   type: string
   *                   example: "Bad request: to, subject, and message are required"
   *       '500':
   *         description: Internal server error. Failed to send the email.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 text:
   *                   type: string
   *                   example: "Failed to send email to {to}, status: {statusCode}"
   *     security:
   *       - bearerAuth: []
   */
  router.post('/work-orders/send-email', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const {
      to,
      subject,
      text,
      externalContractorName,
      contactCode,
      triggeredByUser,
      workOrderCode,
    } = ctx.request.body

    if (to === undefined || subject === undefined || text === undefined) {
      ctx.status = 400
      ctx.body = {
        reason: 'Bad request',
        ...metadata,
      }

      return
    }

    const result = await communicationAdapter.sendWorkOrderEmail({
      to,
      subject,
      text,
      externalContractorName,
      contactCode,
      triggeredByUser,
      workOrderCode,
    })

    if (result.ok) {
      ctx.status = 200
      ctx.body = {
        message: `Email sent to ${to}`,
        ...metadata,
      }
    } else {
      logger.error(
        { error: result.err },
        `Error sending email to ${to}, status: ${result.statusCode}`
      )

      ctx.status = result.statusCode ?? 500
      ctx.body = {
        message: `Failed to send email to ${to}, status: ${result.statusCode}`,
        ...metadata,
      }
    }
  })

  // Sender label on the dispatch row. Mirrors the SMS sender constant in the
  // communication service — a Mina sidor message has no real from-address.
  const MY_PAGES_FROM_ADDRESS = 'Mimer'
  // The column is NOT NULL and there is no address to publish to; the real
  // recipient is carried by contactCode.
  const MY_PAGES_TO_ADDRESS = 'Mina sidor'

  /**
   * @swagger
   * /work-orders/log-my-pages-message:
   *   post:
   *     summary: Log a message published to a tenant's Mina sidor
   *     tags:
   *       - Work Order Service
   *     description: >
   *       Records a work-order message that was published to Mina sidor without
   *       an SMS or email notification. Nothing is sent — the message is
   *       already visible to the tenant by existing in Odoo; this only writes
   *       the communication log entry. Called by Odoo.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [workOrderCode, contactCode, text]
   *             properties:
   *               workOrderCode:
   *                 type: string
   *                 description: od-<odoo id> of the errand, e.g. od-12345.
   *               contactCode:
   *                 type: string
   *                 description: The tenant the message was published to.
   *               text:
   *                 type: string
   *                 description: The message body.
   *               triggeredByUser:
   *                 type: string
   *                 description: The Odoo user who published the message.
   *     responses:
   *       '200':
   *         description: Log entry written.
   *       '400':
   *         description: Bad request. Missing or invalid parameters.
   *       '500':
   *         description: Failed to write the log entry.
   *     security:
   *       - bearerAuth: []
   */
  router.post('/work-orders/log-my-pages-message', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { workOrderCode, contactCode, text, triggeredByUser } =
      ctx.request.body

    if (!workOrderCode || !contactCode || !text) {
      ctx.status = 400
      ctx.body = {
        reason: 'Bad request: workOrderCode, contactCode and text are required',
        ...metadata,
      }
      return
    }

    const result = await logOutboundDispatch({
      channel: 'my-pages',
      fromAddress: MY_PAGES_FROM_ADDRESS,
      body: text,
      messageType: 'work_order_tenant_my_pages',
      provider: 'odoo',
      triggeredByUser,
      workOrderCode,
      recipients: [
        {
          contactCode,
          toAddress: MY_PAGES_TO_ADDRESS,
          // 'delivered' on write: a Mina sidor publication has no delivery
          // webhook, and 'sent' would read as in flight in the dispatch centre.
          status: 'delivered',
        },
      ],
    })

    if (result.ok) {
      ctx.status = 200
      ctx.body = {
        message: `Logged Mina sidor message for ${workOrderCode}`,
        ...metadata,
      }
      return
    }

    logger.error(
      { error: result.err, workOrderCode },
      'Failed to log Mina sidor message'
    )
    ctx.status = result.statusCode ?? 500
    ctx.body = {
      message: `Failed to log Mina sidor message for ${workOrderCode}`,
      ...metadata,
    }
  })

  // Sender label on the dispatch row (fromAddress is NOT NULL); a logged call
  // has no from-address of its own.
  const CALL_FROM_ADDRESS = 'Mimer'
  // Odoo was the first caller and predates the `source` field.
  const DEFAULT_CALL_SOURCE = 'odoo'

  /**
   * @swagger
   * /work-orders/log-call:
   *   post:
   *     summary: Log a phone call to a tenant about a work order
   *     tags:
   *       - Work Order Service
   *     description: >
   *       Records that an employee phoned a tenant about a work order. The
   *       call has already been made in the source system (e.g. Odoo); this
   *       only writes the communication log entry. Only an attempt is known,
   *       not whether the tenant answered.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/LogCallRequest'
   *     responses:
   *       '200':
   *         description: Log entry written.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     dispatchId:
   *                       type: string
   *                       format: uuid
   *       '400':
   *         description: Bad request. Missing or invalid parameters.
   *       '500':
   *         description: Failed to write the log entry.
   *     security:
   *       - bearerAuth: []
   */
  router.post('/work-orders/log-call', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    const parsed = schemas.LogCallRequestSchema.safeParse(ctx.request.body)
    if (!parsed.success) {
      ctx.status = 400
      ctx.body = {
        reason: `Bad request: invalid ${parsed.error.issues
          .map((issue) => issue.path.join('.'))
          .join(', ')}`,
        ...metadata,
      }
      return
    }
    const { workOrderCode, contactCode, phoneNumber, triggeredByUser, source } =
      parsed.data

    const result = await logOutboundDispatch({
      channel: 'call',
      fromAddress: CALL_FROM_ADDRESS,
      body: `Telefonsamtal gällande ärende ${workOrderCode}`,
      messageType: 'work_order_tenant_call',
      provider: source ?? DEFAULT_CALL_SOURCE,
      triggeredByUser,
      workOrderCode,
      recipients: [
        {
          contactCode,
          toAddress: phoneNumber,
          // 'delivered' on write: a logged call has no delivery webhook, and
          // 'sent' would read as in flight in the dispatch centre.
          status: 'delivered',
        },
      ],
    })

    if (result.ok) {
      ctx.status = 200
      ctx.body = makeSuccessResponseBody(result.data, metadata)
      return
    }

    logger.error(
      { error: result.err, status: result.statusCode, workOrderCode },
      'Failed to log call'
    )
    ctx.status = result.statusCode ?? 500
    ctx.body = {
      reason: `Failed to log call for ${workOrderCode}`,
      ...metadata,
    }
  })
}
