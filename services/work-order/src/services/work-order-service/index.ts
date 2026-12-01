import KoaRouter from '@koa/router'
import { z } from 'zod'
import {
  errorName,
  generateRouteMetadata,
  logger,
  redactedMessage,
} from '@onecore/utilities'
import {
  SyncContactToWorkOrderSchema,
  SyncContactToWorkOrderUndoSchema,
  AddWorkOrderMessageRequestSchema,
  WorkOrderInvalidAttachmentReasonSchema,
} from '@onecore/types'
import * as odooAdapter from './adapters/odoo-adapter'
import { checkMessageFiles } from './message-files'
import {
  CloseWorkOrderRequestSchema,
  CreateInspectionWorkOrdersBodySchema,
  CreateInspectionWorkOrdersResponseSchema,
  CreateWorkOrderBodySchema,
  CreateWorkOrderDetailsSchema,
  GetWorkOrdersFromXpandQuerySchema,
  LeaseSchema,
  MaintenanceTeamSchema,
  RentalPropertySchema,
  TenantSchema,
  WorkOrder,
  WorkOrderSchema,
  XpandWorkOrderDetails,
  XpandWorkOrderDetailsSchema,
  XpandWorkOrderSchema,
} from './schemas'
import * as xpandAdapter from './adapters/xpand-adapter'
import { registerSchema } from '../../middlewares/swagger-middleware'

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
  registerSchema('WorkOrder', WorkOrderSchema)
  registerSchema('XpandWorkOrder', XpandWorkOrderSchema)
  registerSchema('XpandWorkOrderDetails', XpandWorkOrderDetailsSchema)
  registerSchema('CreateWorkOrderBody', CreateWorkOrderBodySchema)
  registerSchema('CreateWorkOrderDetails', CreateWorkOrderDetailsSchema)
  registerSchema('Lease', LeaseSchema)
  registerSchema('Tenant', TenantSchema)
  registerSchema('RentalProperty', RentalPropertySchema)
  registerSchema('MaintenanceTeam', MaintenanceTeamSchema)
  registerSchema(
    'CreateInspectionWorkOrdersBody',
    CreateInspectionWorkOrdersBodySchema
  )
  registerSchema(
    'CreateInspectionWorkOrdersResponse',
    CreateInspectionWorkOrdersResponseSchema
  )
  registerSchema('AddWorkOrderMessageRequest', AddWorkOrderMessageRequestSchema)
  registerSchema(
    'WorkOrderInvalidAttachmentReason',
    WorkOrderInvalidAttachmentReasonSchema
  )

  /**
   * @swagger
   * /workOrders/contactCode/{contactCode}:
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
   *         description: The contact code to filter work orders.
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
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/WorkOrder'
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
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
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/workOrders/contactCode/:contactCode', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    try {
      const workOrders = await odooAdapter.getWorkOrdersByContactCode(
        ctx.params.contactCode
      )

      ctx.status = 200
      ctx.body = {
        content: {
          workOrders: workOrders satisfies WorkOrder[],
        },
        ...metadata,
      }
    } catch (error: unknown) {
      ctx.status = 500

      if (error instanceof Error) {
        ctx.body = {
          error: error.message,
          ...metadata,
        }
      }
    }
  })

  /**
   * @swagger
   * /workOrders/xpand/contactCode/{contactCode}:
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
   *         description: The contact code to filter work orders.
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
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/XpandWorkOrder'
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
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
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/workOrders/xpand/contactCode/:contactCode', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const parsedQuery = GetWorkOrdersFromXpandQuerySchema.safeParse(ctx.query)
    if (!parsedQuery.success) {
      ctx.status = 400
      ctx.body = {
        error: parsedQuery.error,
        ...metadata,
      }
      return
    }

    const { skip, limit, sortAscending } = parsedQuery.data

    try {
      const xpandWorkOrders = await xpandAdapter.getWorkOrdersByContactCode(
        ctx.params.contactCode,
        {
          skip,
          limit,
          sortAscending,
        }
      )

      if (!xpandWorkOrders.ok) {
        ctx.status = 500
        ctx.body = {
          error: `Failed to fetch work orders from Xpand: ${xpandWorkOrders.err}`,
          ...metadata,
        }
        return
      }

      ctx.status = 200
      ctx.body = {
        content: {
          workOrders: xpandWorkOrders.data,
        },
        ...metadata,
      }
    } catch (error) {
      logger.error(error, 'Error fetching work orders from Xpand')
      ctx.status = 500

      if (error instanceof Error) {
        ctx.body = {
          error: error.message,
          ...metadata,
        }
      }
    }
  })

  /**
   * @swagger
   * /workOrders/rentalId/{rentalId}:
   *   get:
   *     summary: Get work orders by rental id
   *     tags:
   *       - Work Order Service
   *     description: |
   *       Retrieves Odoo work orders for a rental object (Lägenhet, Lokal or Bilplats).
   *       Building-wide and maintenance unit work orders are excluded.
   *       Lokal and Bilplats work orders created before Odoo 1.0.118 are not found.
   *     parameters:
   *       - in: path
   *         name: rentalId
   *         required: true
   *         schema:
   *           type: string
   *         description: The rental object code to filter work orders.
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
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/WorkOrder'
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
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
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *     security:
   *       - bearerAuth: []
   */
  // Shared by the rentalId route and its deprecated residenceId alias.
  const getWorkOrdersByRentalIdHandler = async (
    ctx: KoaRouter.RouterContext,
    rentalId: string
  ) => {
    const metadata = generateRouteMetadata(ctx)
    try {
      const workOrders = await odooAdapter.getWorkOrdersByRentalId(rentalId)
      ctx.status = 200
      ctx.body = {
        content: {
          workOrders: workOrders satisfies WorkOrder[],
        },
        ...metadata,
      }
    } catch (error: unknown) {
      ctx.status = 500

      if (error instanceof Error) {
        ctx.body = {
          error: error.message,
          ...metadata,
        }
      }
    }
  }

  router.get('(.*)/workOrders/rentalId/:rentalId', (ctx) =>
    getWorkOrdersByRentalIdHandler(ctx, ctx.params.rentalId)
  )

  /**
   * @swagger
   * /workOrders/residenceId/{residenceId}:
   *   get:
   *     summary: Get work orders by residence id
   *     deprecated: true
   *     tags:
   *       - Work Order Service
   *     description: Deprecated alias of /workOrders/rentalId/{rentalId}, kept for callers outside core. Use /workOrders/rentalId/{rentalId} instead.
   *     parameters:
   *       - in: path
   *         name: residenceId
   *         required: true
   *         schema:
   *           type: string
   *         description: The rental object code to filter work orders.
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
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/WorkOrder'
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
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
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/workOrders/residenceId/:residenceId', (ctx) =>
    getWorkOrdersByRentalIdHandler(ctx, ctx.params.residenceId)
  )

  /**
   * @swagger
   * /workOrders/propertyId/{propertyId}:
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
   *         description: The property id to filter work orders.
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
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/WorkOrder'
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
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
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/workOrders/propertyId/:propertyId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    try {
      const workOrders = await odooAdapter.getWorkOrdersByPropertyId(
        ctx.params.propertyId
      )
      ctx.status = 200
      ctx.body = {
        content: {
          workOrders: workOrders satisfies WorkOrder[],
        },
        ...metadata,
      }
    } catch (error: unknown) {
      ctx.status = 500

      if (error instanceof Error) {
        ctx.body = {
          error: error.message,
          ...metadata,
        }
      }
    }
  })

  /**
   * @swagger
   * /workOrders/buildingId/{buildingId}:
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
   *         description: The building id to filter work orders.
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
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/WorkOrder'
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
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
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/workOrders/buildingId/:buildingId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    try {
      const workOrders = await odooAdapter.getWorkOrdersByBuildingId(
        ctx.params.buildingId
      )
      ctx.status = 200
      ctx.body = {
        content: {
          workOrders: workOrders satisfies WorkOrder[],
        },
        ...metadata,
      }
    } catch (error: unknown) {
      ctx.status = 500

      if (error instanceof Error) {
        ctx.body = {
          error: error.message,
          ...metadata,
        }
      }
    }
  })

  /**
   * @swagger
   * /workOrders/maintenanceUnitCode/{maintenanceUnitCode}:
   *   get:
   *     summary: Get work orders by maintenance unit code
   *     tags:
   *       - Work Order Service
   *     description: Retrieves a list of work orders based on maintenance unit code.
   *     parameters:
   *       - in: path
   *         name: maintenanceUnitCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The maintenance unit code to filter work orders.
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
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/WorkOrder'
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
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
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *     security:
   *       - bearerAuth: []
   */
  router.get(
    '(.*)/workOrders/maintenanceUnitCode/:maintenanceUnitCode',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      try {
        const workOrders = await odooAdapter.getWorkOrdersByMaintenanceUnitCode(
          ctx.params.maintenanceUnitCode
        )
        ctx.status = 200
        ctx.body = {
          content: {
            workOrders: workOrders satisfies WorkOrder[],
          },
          ...metadata,
        }
      } catch (error: unknown) {
        ctx.status = 500

        if (error instanceof Error) {
          ctx.body = {
            error: error.message,
            ...metadata,
          }
        }
      }
    }
  )

  /**
   * @swagger
   * /workOrders/id/{id}:
   *   get:
   *     summary: Get a single work order by its Odoo id
   *     tags:
   *       - Work Order Service
   *     description: Retrieves a single work order (errand) by its numeric Odoo id.
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *         description: The numeric Odoo id of the work order.
   *     responses:
   *       '200':
   *         description: Successfully retrieved the work order.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     workOrder:
   *                       $ref: '#/components/schemas/WorkOrder'
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *       '400':
   *         description: Bad request. The id is not a valid number.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Invalid id
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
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
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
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
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/workOrders/id/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    const id = Number(ctx.params.id)
    if (!Number.isInteger(id)) {
      ctx.status = 400
      ctx.body = { error: 'Invalid id', ...metadata }
      return
    }

    try {
      const workOrder = await odooAdapter.getWorkOrderById(id)

      if (!workOrder) {
        ctx.status = 404
        ctx.body = {
          error: `Work order with id ${id} not found`,
          ...metadata,
        }
        return
      }

      ctx.status = 200
      ctx.body = {
        content: {
          workOrder: workOrder satisfies WorkOrder,
        },
        ...metadata,
      }
    } catch (error: unknown) {
      ctx.status = 500

      if (error instanceof Error) {
        ctx.body = {
          error: error.message,
          ...metadata,
        }
      }
    }
  })

  /**
   * @swagger
   * /workOrders/xpand/residenceId/{residenceId}:
   *   get:
   *     summary: Get work orders by residence id from xpand
   *     tags:
   *       - Work Order Service
   *     description: Retrieves work orders from xpand based on the provided residence id.
   *     parameters:
   *       - in: path
   *         name: residenceId
   *         required: true
   *         schema:
   *           type: string
   *         description: The residence id to filter work orders.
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
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/XpandWorkOrder'
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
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
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/workOrders/xpand/residenceId/:residenceId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const parsedQuery = GetWorkOrdersFromXpandQuerySchema.safeParse(ctx.query)
    if (!parsedQuery.success) {
      ctx.status = 400
      ctx.body = {
        error: parsedQuery.error,
        ...metadata,
      }
      return
    }

    const { skip, limit, sortAscending } = parsedQuery.data

    try {
      const xpandWorkOrders = await xpandAdapter.getWorkOrdersByResidenceId(
        ctx.params.residenceId,
        {
          skip,
          limit,
          sortAscending,
        }
      )

      if (!xpandWorkOrders.ok) {
        ctx.status = 500
        ctx.body = {
          error: `Failed to fetch work orders from Xpand: ${xpandWorkOrders.err}`,
          ...metadata,
        }
        return
      }

      ctx.status = 200
      ctx.body = {
        content: {
          workOrders: xpandWorkOrders.data,
        },
        ...metadata,
      }
    } catch (error) {
      logger.error(error, 'Error fetching work orders from Xpand')
      ctx.status = 500

      if (error instanceof Error) {
        ctx.body = {
          error: error.message,
          ...metadata,
        }
      }
    }
  })

  /**
   * @swagger
   * /workOrders/xpand/propertyId/{propertyId}:
   *   get:
   *     summary: Get work orders by property id from xpand
   *     tags:
   *       - Work Order Service
   *     description: Retrieves work orders from xpand based on the provided property id.
   *     parameters:
   *       - in: path
   *         name: propertyId
   *         required: true
   *         schema:
   *           type: string
   *         description: The property id to filter work orders.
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
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/XpandWorkOrder'
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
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
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/workOrders/xpand/propertyId/:propertyId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const parsedQuery = GetWorkOrdersFromXpandQuerySchema.safeParse(ctx.query)
    if (!parsedQuery.success) {
      ctx.status = 400
      ctx.body = {
        error: parsedQuery.error,
        ...metadata,
      }
      return
    }

    const { skip, limit, sortAscending } = parsedQuery.data

    try {
      const xpandWorkOrders = await xpandAdapter.getWorkOrdersByPropertyId(
        ctx.params.propertyId,
        {
          skip,
          limit,
          sortAscending,
        }
      )

      if (!xpandWorkOrders.ok) {
        ctx.status = 500
        ctx.body = {
          error: `Failed to fetch work orders from Xpand: ${xpandWorkOrders.err}`,
          ...metadata,
        }
        return
      }

      ctx.status = 200
      ctx.body = {
        content: {
          workOrders: xpandWorkOrders.data,
        },
        ...metadata,
      }
    } catch (error) {
      logger.error(error, 'Error fetching work orders from Xpand')
      ctx.status = 500

      if (error instanceof Error) {
        ctx.body = {
          error: error.message,
          ...metadata,
        }
      }
    }
  })

  /**
   * @swagger
   * /workOrders/xpand/buildingId/{buildingId}:
   *   get:
   *     summary: Get work orders by building id from xpand
   *     tags:
   *       - Work Order Service
   *     description: Retrieves work orders from xpand based on the provided building id.
   *     parameters:
   *       - in: path
   *         name: buildingId
   *         required: true
   *         schema:
   *           type: string
   *         description: The building id to filter work orders.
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
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/XpandWorkOrder'
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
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
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/workOrders/xpand/buildingId/:buildingId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const parsedQuery = GetWorkOrdersFromXpandQuerySchema.safeParse(ctx.query)
    if (!parsedQuery.success) {
      ctx.status = 400
      ctx.body = {
        error: parsedQuery.error,
        ...metadata,
      }
      return
    }

    const { skip, limit, sortAscending } = parsedQuery.data

    try {
      const xpandWorkOrders = await xpandAdapter.getWorkOrdersByBuildingId(
        ctx.params.buildingId,
        {
          skip,
          limit,
          sortAscending,
        }
      )

      if (!xpandWorkOrders.ok) {
        ctx.status = 500
        ctx.body = {
          error: `Failed to fetch work orders from Xpand: ${xpandWorkOrders.err}`,
          ...metadata,
        }
        return
      }

      ctx.status = 200
      ctx.body = {
        content: {
          workOrders: xpandWorkOrders.data,
        },
        ...metadata,
      }
    } catch (error) {
      logger.error(error, 'Error fetching work orders from Xpand')
      ctx.status = 500

      if (error instanceof Error) {
        ctx.body = {
          error: error.message,
          ...metadata,
        }
      }
    }
  })

  /**
   * @swagger
   * /workOrders/xpand/maintenanceUnitCode/{maintenanceUnitCode}:
   *   get:
   *     summary: Get work orders by maintenance unit code from xpand
   *     tags:
   *       - Work Order Service
   *     description: Retrieves a list of work orders from xpand based on maintenance unit code.
   *     parameters:
   *       - in: path
   *         name: maintenanceUnitCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The maintenance unit code to filter work orders.
   *       - in: query
   *         name: skip
   *         required: false
   *         schema:
   *           type: integer
   *           default: 0
   *         description: Number of records to skip for pagination.
   *       - in: query
   *         name: limit
   *         required: false
   *         schema:
   *           type: integer
   *           default: 100
   *         description: Maximum number of records to return.
   *       - in: query
   *         name: sortAscending
   *         required: false
   *         schema:
   *           type: boolean
   *         description: Sort results in ascending order by creation time.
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
   *                     workOrders:
   *                       type: array
   *                       items:
   *                         $ref: '#/components/schemas/XpandWorkOrder'
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *       '400':
   *         description: Bad request. Invalid query parameters.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: object
   *                   description: Validation error details
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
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
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *     security:
   *       - bearerAuth: []
   */
  router.get(
    '(.*)/workOrders/xpand/maintenanceUnitCode/:maintenanceUnitCode',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const parsedQuery = GetWorkOrdersFromXpandQuerySchema.safeParse(ctx.query)
      if (!parsedQuery.success) {
        ctx.status = 400
        ctx.body = {
          error: parsedQuery.error,
          ...metadata,
        }
        return
      }

      const { skip, limit, sortAscending } = parsedQuery.data

      try {
        const xpandWorkOrders =
          await xpandAdapter.getWorkOrdersByMaintenanceUnitCode(
            ctx.params.maintenanceUnitCode,
            {
              skip,
              limit,
              sortAscending,
            }
          )

        if (!xpandWorkOrders.ok) {
          ctx.status = 500
          ctx.body = {
            error: `Failed to fetch work orders from Xpand: ${xpandWorkOrders.err}`,
            ...metadata,
          }
          return
        }

        ctx.status = 200
        ctx.body = {
          content: {
            workOrders: xpandWorkOrders.data,
          },
          ...metadata,
        }
      } catch (error) {
        logger.error(error, 'Error fetching work orders from Xpand')
        ctx.status = 500

        if (error instanceof Error) {
          ctx.body = {
            error: error.message,
            ...metadata,
          }
        }
      }
    }
  )

  /**
   * @swagger
   * /workOrders/xpand/{code}:
   *   get:
   *     summary: Get work order details by work order code from xpand
   *     tags:
   *       - Work Order Service
   *     description: Retrieves work order details from xpand.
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
   *                   $ref: '#/components/schemas/XpandWorkOrderDetails'
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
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
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/workOrders/xpand/:code', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    try {
      const xpandWorkOrder = await xpandAdapter.getWorkOrderDetails(
        ctx.params.code
      )

      if (!xpandWorkOrder.ok) {
        if (xpandWorkOrder.err === 'not-found') {
          ctx.status = 404
          ctx.body = {
            error: `Work order with code ${ctx.params.code} not found`,
            ...metadata,
          }
          return
        }

        ctx.status = 500
        ctx.body = {
          error: `Failed to fetch work order from Xpand: ${xpandWorkOrder.err}`,
          ...metadata,
        }
        return
      }

      ctx.status = 200
      ctx.body = {
        content: xpandWorkOrder.data satisfies XpandWorkOrderDetails,
        ...metadata,
      }
    } catch (error: unknown) {
      ctx.status = 500

      if (error instanceof Error) {
        ctx.body = {
          error: error.message,
          ...metadata,
        }
      }
    }
  })

  /**
   * @swagger
   * /workOrders:
   *   post:
   *     summary: Create a new work order
   *     tags:
   *       - Work Order Service
   *     description: Creates a new work order based on the provided request body.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             $ref: '#/components/schemas/CreateWorkOrderBody'
   *     responses:
   *       '200':
   *         description: Work order created successfully
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     newWorkOrderId:
   *                       type: number
   *                       example: 123
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *       '400':
   *         description: Bad request. Failed to create work order.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Error message from the adapter
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *       '500':
   *         description: Internal server error. Failed to create work order.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *     security:
   *       - bearerAuth: []
   */
  router.post('(.*)/workOrders', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    try {
      const parsedBody = CreateWorkOrderBodySchema.safeParse(ctx.request.body)
      if (!parsedBody.success) {
        ctx.status = 400
        ctx.body = {
          error: parsedBody.error,
          ...metadata,
        }
        return
      }
      const { rentalProperty, tenant, lease, details } = parsedBody.data

      const response = await odooAdapter.createWorkOrder(
        rentalProperty,
        tenant,
        lease,
        details
      )
      ctx.status = 200
      if (response.ok) {
        ctx.body = {
          content: { newWorkOrderId: response.data },
          ...metadata,
        }
      } else {
        ctx.status = 400
        ctx.body = {
          error: response.err,
          ...metadata,
        }
      }
    } catch (error: unknown) {
      ctx.status = 500

      if (error instanceof Error) {
        ctx.body = {
          error: error.message,
          ...metadata,
        }
      }
    }
  })

  /**
   * @swagger
   * /workOrders/maintenanceTeams:
   *   get:
   *     summary: List maintenance teams (resursgrupper)
   *     tags:
   *       - Work Order Service
   *     description: Returns the selectable Odoo maintenance teams (resursgrupper).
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
  router.get('(.*)/workOrders/maintenanceTeams', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const result = await odooAdapter.getMaintenanceTeams()
    if (result.ok) {
      ctx.status = 200
      ctx.body = { content: result.data, ...metadata }
    } else {
      ctx.status = 500
      ctx.body = { error: 'Failed to get maintenance teams', ...metadata }
    }
  })

  /**
   * @swagger
   * /workOrders/fromInspection:
   *   post:
   *     summary: Create work orders from an inspection (one per resursgrupp)
   *     tags:
   *       - Work Order Service
   *     description: >
   *       Creates one maintenance.request per resursgrupp group. Each group is an
   *       independent Odoo commit, so the response reports per-group success/failure.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/CreateInspectionWorkOrdersBody'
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
   *         description: Bad request. Invalid body.
   *       '500':
   *         description: Internal server error.
   *     security:
   *       - bearerAuth: []
   */
  router.post('(.*)/workOrders/fromInspection', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    try {
      const { rentalProperty, inspectionId, groups } =
        CreateInspectionWorkOrdersBodySchema.parse(ctx.request.body)

      const result = await odooAdapter.createInspectionWorkOrders(
        rentalProperty,
        groups,
        inspectionId
      )

      if (result.ok) {
        ctx.status = 200
        ctx.body = {
          content: { results: result.data },
          ...metadata,
        }
      } else {
        ctx.status = 500
        ctx.body = {
          error: 'Failed to create inspection work orders',
          ...metadata,
        }
      }
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        ctx.status = 400
        ctx.body = {
          error: error.issues.map(({ message, path }) => ({ message, path })),
          ...metadata,
        }
        return
      }
      logger.error(
        { err: error },
        'work-order-service.createInspectionWorkOrders'
      )
      ctx.status = 500
      ctx.body = {
        error:
          error instanceof Error
            ? error.message
            : 'Failed to create inspection work orders',
        ...metadata,
      }
    }
  })

  /**
   * @swagger
   * /workOrders/{workOrderId}/update:
   *   post:
   *     summary: Add a message to a work order
   *     tags:
   *       - Work Order Service
   *     description: |
   *       Adds a tenant's message, optionally with images, to the work order's
   *       log in one call. At most 5 images of at most 10 MB each. A file's type
   *       is decided from its content (JPEG, PNG or HEIC); ImageType is ignored.
   *       A message needs text or at least one image.
   *     parameters:
   *       - in: path
   *         name: workOrderId
   *         required: true
   *         schema:
   *           type: string
   *         description: The ID of the work order to which the message will be added.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/AddWorkOrderMessageRequest'
   *     responses:
   *       '200':
   *         description: Message added to the work order successfully
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 message:
   *                   type: string
   *                   example: Message added to work order with ID {workOrderId}
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *       '400':
   *         description: |
   *           The request body is malformed (no text and no images, or a
   *           malformed image), or an image was refused. A refused image gives
   *           error invalid-attachment with a reason and, when the reason
   *           concerns one file, its filename.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   oneOf:
   *                     - type: string
   *                       enum: [invalid-attachment]
   *                     - type: array
   *                       items:
   *                         type: object
   *                 reason:
   *                   oneOf:
   *                     - $ref: '#/components/schemas/WorkOrderInvalidAttachmentReason'
   *                     - type: string
   *                       example: Message is missing from the request body
   *                 filename:
   *                   type: string
   *                   description: The refused file, when the reason concerns one file.
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *       '500':
   *         description: Internal server error. Failed to add message to the work order.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *     security:
   *       - bearerAuth: []
   */
  router.post('(.*)/workOrders/:workOrderId/update', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { workOrderId } = ctx.params

    try {
      const { message, images = [] } = AddWorkOrderMessageRequestSchema.parse(
        ctx.request.body ?? {}
      )

      const checked = checkMessageFiles(images)
      if (!checked.ok) {
        ctx.status = 400
        ctx.body = {
          error: 'invalid-attachment',
          reason: checked.err,
          ...(checked.filename && { filename: checked.filename }),
          ...metadata,
        }
        return
      }

      await odooAdapter.addMessageToWorkOrder(
        parseInt(workOrderId, 10),
        message,
        checked.files
      )

      ctx.status = 200
      ctx.body = {
        message: `Message added to work order with ID ${workOrderId}`,
        ...metadata,
      }
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        ctx.status = 400
        ctx.body = {
          // The schema reports both a missing message and a message without
          // text or images on the message path.
          reason: error.issues.some(({ path }) => path[0] === 'message')
            ? 'Message is missing from the request body'
            : 'Invalid request body',
          error: error.issues.map(({ message, path }) => ({ message, path })),
          ...metadata,
        }
        return
      }

      // The adapter has logged the failure. The message may or may not have
      // been stored, so this is never reported as success.
      ctx.status = 500
      ctx.body = {
        error: error instanceof Error ? error.message : 'Internal server error',
        ...metadata,
      }
    }
  })

  /**
   * @swagger
   * /workOrders/{workOrderId}/close:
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
   *         description: Work order closed successfully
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
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *       '500':
   *         description: Internal server error. Failed to close work order.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 message:
   *                   type: string
   *                   example: Failed to update work order with ID {workOrderId}
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *     security:
   *       - bearerAuth: []
   */
  router.post('(.*)/workOrders/:workOrderId/close', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    try {
      const { workOrderId } = ctx.params

      await odooAdapter.closeWorkOrder(parseInt(workOrderId, 10))

      ctx.status = 200
      ctx.body = {
        message: `Work order with ID ${workOrderId} updated successfully`,
        ...metadata,
      }
    } catch (error: unknown) {
      ctx.status = 500

      if (error instanceof Error) {
        ctx.body = {
          error: error.message,
          ...metadata,
        }
      }
    }
  })

  /**
   * @swagger
   * /contacts/{contactCode}/sync:
   *   post:
   *     summary: Sync a contact to Odoo
   *     description: Updates tenant records in Odoo that match the provided contact code. If no matching tenants are found, the operation is skipped.
   *     tags: [Contacts]
   *     parameters:
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *         description: The contact code to sync
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - contactCode
   *               - fullName
   *             properties:
   *               contactCode:
   *                 type: string
   *               fullName:
   *                 type: string
   *               emailAddress:
   *                 type: string
   *                 nullable: true
   *               phoneNumber:
   *                 type: string
   *                 nullable: true
   *     responses:
   *       200:
   *         description: Contact synced successfully to Odoo
   *       400:
   *         description: Invalid request body
   *       500:
   *         description: Failed to sync contact to Odoo
   */
  router.post('(.*)/contacts/:contactCode/sync', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const parseResult = SyncContactToWorkOrderSchema.safeParse(ctx.request.body)

    if (!parseResult.success) {
      ctx.status = 400
      ctx.body = {
        error: 'Invalid request body',
        details: parseResult.error.issues,
        ...metadata,
      }
      return
    }

    const body = parseResult.data
    const { contactCode } = ctx.params as { contactCode: string }

    if (body.contactCode !== contactCode) {
      ctx.status = 400
      ctx.body = {
        error: 'Path contactCode must match body contactCode',
        ...metadata,
      }
      return
    }

    try {
      const result = await odooAdapter.syncContact(body)

      if (!result.ok) {
        ctx.status = 500
        ctx.body = {
          error: 'Failed to sync contact to Odoo',
          details: result.err,
          ...metadata,
        }
        return
      }

      ctx.status = 200
      ctx.body = {
        content: result.data && { updatedCount: result.data.updatedCount },
        skipped: result.data === null,
        ...(result.data && { undo: { tenants: result.data.previous } }),
        ...metadata,
      }
    } catch (err: unknown) {
      logger.error(
        {
          contactCode,
          errorName: errorName(err),
          message: redactedMessage(err, [
            body.fullName,
            body.emailAddress,
            body.phoneNumber,
          ]),
        },
        'Error syncing contact to Odoo'
      )
      ctx.status = 500
      ctx.body = {
        error: 'Internal server error',
        ...metadata,
      }
    }
  })

  /**
   * @swagger
   * /contacts/{contactCode}/undo-sync:
   *   post:
   *     summary: Restore tenant values in Odoo after a failed contact sync
   *     description: Writes back the values a contact sync replaced, as returned in its undo object. Tenants that no longer exist are skipped.
   *     tags: [Contacts]
   *     parameters:
   *       - in: path
   *         name: contactCode
   *         required: true
   *         schema:
   *           type: string
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - tenants
   *             properties:
   *               tenants:
   *                 type: array
   *                 items:
   *                   type: object
   *                   required: [id, fullName, emailAddress, phoneNumber]
   *                   properties:
   *                     id:
   *                       type: integer
   *                     fullName:
   *                       type: string
   *                     emailAddress:
   *                       type: string
   *                       nullable: true
   *                     phoneNumber:
   *                       type: string
   *                       nullable: true
   *     responses:
   *       200:
   *         description: Tenants restored
   *       400:
   *         description: Invalid request body, or a tenant belongs to another contact
   *       500:
   *         description: Failed to restore tenants in Odoo
   */
  router.post('(.*)/contacts/:contactCode/undo-sync', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { contactCode } = ctx.params as { contactCode: string }
    const parseResult = SyncContactToWorkOrderUndoSchema.safeParse(
      ctx.request.body
    )

    if (!parseResult.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid request body', ...metadata }
      return
    }

    const result = await odooAdapter.restoreContact(
      contactCode,
      parseResult.data.tenants
    )

    if (!result.ok) {
      logger.error(
        { contactCode, err: result.err },
        'Error undoing contact sync'
      )
      ctx.status = result.err === 'foreign-tenant' ? 400 : 500
      ctx.body = { error: result.err, ...metadata }
      return
    }

    ctx.status = 200
    ctx.body = { content: result.data, ...metadata }
  })

  /**
   * @swagger
   * /workOrders/{workOrderId}/close-request:
   *   post:
   *     summary: Request, on the tenant's behalf, that a work order be closed
   *     tags:
   *       - Work Order Service
   *     description: |
   *       Records that the tenant wants the work order closed. Nothing is closed
   *       here: Odoo posts a close_request_from_tenant message and flags the
   *       request, and whoever handles the case accepts or declines it. Staff
   *       who close a work order themselves use /workOrders/{workOrderId}/close.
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
   *                 example: The washing machine works again.
   *     responses:
   *       '200':
   *         description: Close request recorded in Odoo.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 message:
   *                   type: string
   *                   example: Close requested for work order with ID {workOrderId}
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *       '400':
   *         description: The request body is malformed, or the reason is longer than 1000 characters.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: array
   *                   items:
   *                     type: object
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *       '409':
   *         description: Odoo refused the request. One is already pending, the work order is closed, or it is hidden from Mina sidor.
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
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *       '500':
   *         description: Internal server error. Odoo could not be reached or failed.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Internal server error
   *                 metadata:
   *                   type: object
   *                   description: Route metadata
   *     security:
   *       - bearerAuth: []
   */
  router.post('(.*)/workOrders/:workOrderId/close-request', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { workOrderId } = ctx.params

    try {
      // An empty POST has no body at all. That is a request without a reason.
      const { reason } = CloseWorkOrderRequestSchema.parse(
        ctx.request.body ?? {}
      )

      await odooAdapter.requestCloseWorkOrder(parseInt(workOrderId, 10), reason)

      ctx.status = 200
      ctx.body = {
        message: `Close requested for work order with ID ${workOrderId}`,
        ...metadata,
      }
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        ctx.status = 400
        ctx.body = {
          error: error.issues.map(({ message, path }) => ({ message, path })),
          ...metadata,
        }
        return
      }

      // Odoo said no, for a reason the tenant can be told about. This is an
      // answer, not a failure.
      if (error instanceof odooAdapter.CloseRequestConflictError) {
        ctx.status = 409
        ctx.body = {
          error: 'close-request-conflict',
          reason: error.reason,
          ...metadata,
        }
        return
      }

      logger.error({ err: error }, 'work-order-service.requestCloseWorkOrder')
      ctx.status = 500
      ctx.body = {
        error: error instanceof Error ? error.message : 'Internal server error',
        ...metadata,
      }
    }
  })
}
