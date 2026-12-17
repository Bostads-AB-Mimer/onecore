import KoaRouter from '@koa/router'
import { z } from 'zod'

import * as propertyBaseAdapter from '../../adapters/property-base-adapter'

import { logger, generateRouteMetadata } from '@onecore/utilities'
import { property, ReplaceComponentErrorCodes } from '@onecore/types'
import * as schemas from './schemas'
import { addComponent, replaceComponent } from '../../processes/components'
import { ProcessStatus } from '../../common/types'

const componentCategoryErrorResponse = {
  conflict: [
    409,
    'Category has component types with a surface code, or models under it that a SURFACE category cannot have',
  ],
  not_found: [404, 'Component category not found'],
  upstream_error: [500, 'Internal server error'],
} as const

const componentTypeErrorResponse = {
  bad_request: [400, 'Invalid categoryId or code'],
  conflict: [
    409,
    'Another component type already has this code, or the type has models that a SURFACE category cannot have',
  ],
  not_found: [404, 'Component type not found'],
  upstream_error: [500, 'Internal server error'],
} as const

const componentSubtypeErrorResponse = {
  bad_request: [400, 'Invalid typeId'],
  conflict: [409, 'The subtype has models that a SURFACE category cannot have'],
  not_found: [404, 'Component subtype not found'],
  upstream_error: [500, 'Internal server error'],
} as const

const componentModelErrorResponse = {
  bad_request: [
    400,
    'Invalid componentSubtypeId or a model on a SURFACE subtype',
  ],
  not_found: [404, 'Component model not found'],
  upstream_error: [500, 'Internal server error'],
} as const

const componentErrorResponse = {
  bad_request: [
    400,
    'Invalid subtypeId or modelId, model under another subtype, or a model on a SURFACE component',
  ],
  not_found: [404, 'Component not found'],
  upstream_error: [500, 'Internal server error'],
} as const

const componentEventErrorResponse = {
  bad_request: [400, 'Invalid component event'],
  not_found: [404, 'Component not found'],
  upstream_error: [500, 'Internal server error'],
} as const

const componentActionsErrorResponse = {
  bad_request: [400, 'Invalid componentIds'],
  upstream_error: [500, 'Internal server error'],
} as const

const componentRenewalErrorResponse = {
  bad_request: [400, 'Invalid component renewal'],
  conflict: [
    409,
    'conflicting-event: a replacement is already recorded on the component for this work order',
  ],
  not_found: [404, 'Component not found'],
  upstream_error: [500, 'Internal server error'],
} as const

const componentInstallationErrorResponse = {
  conflict: [409, 'The component already has an active installation'],
  not_found: [404, 'Component installation not found'],
  upstream_error: [500, 'Internal server error'],
} as const
// How each analyze-image failure is reported to the caller. The AI service
// rejecting the platform's own credentials is a 503, never a 401: a 401 would
// tell the caller that their own token is invalid.
const ANALYZE_IMAGE_FAILURES: Record<
  propertyBaseAdapter.AnalyzeComponentImageError,
  { status: number; message: string }
> = {
  invalid_request: { status: 400, message: 'Invalid request' },
  ai_provider_unauthorized: {
    status: 503,
    message: 'AI analysis is not available',
  },
  ai_provider_rate_limited: {
    status: 429,
    message: 'AI analysis is rate limited, try again later',
  },
  ai_provider_timeout: { status: 504, message: 'AI analysis timed out' },
  invalid_ai_response: {
    status: 502,
    message: 'AI analysis returned an unusable result',
  },
  analysis_failed: { status: 500, message: 'AI analysis failed' },
}

export const routes = (router: KoaRouter) => {
  /**
   * @swagger
   * /components/by-room/{roomId}:
   *   get:
   *     summary: Get components by room ID
   *     tags:
   *       - Property-base/Components
   *     description: |
   *       Returns all components currently installed in a specific space via their installation records.
   *       Components are returned ordered by installation date (newest first).
   *     parameters:
   *       - in: path
   *         name: roomId
   *         required: true
   *         schema:
   *           type: string
   *         description: The ID of the room
   *     responses:
   *       '200':
   *         description: Successfully retrieved the components list
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/Component'
   *       '404':
   *         description: Room not found
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   example: Room not found
   *       '500':
   *         description: Internal server error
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
  router.get('/components/by-room/:roomId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { roomId } = ctx.params

    try {
      const result = await propertyBaseAdapter.getComponentsByRoomId(roomId)

      if (!result.ok) {
        if (result.err === 'not-found') {
          ctx.status = 404
          ctx.body = { error: 'Room not found', ...metadata }
          return
        }

        logger.error({ err: result.err, metadata }, 'Internal server error')
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentSchema.array().parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  // ==================== COMPONENT CATEGORIES ====================

  /**
   * @swagger
   * /component-categories:
   *   get:
   *     summary: Get all component categories
   *     description: Top-level groupings for building components (e.g., Ventilation, VVS, Vitvaror, Tak). Use categoryId to filter component types.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: query
   *         name: page
   *         schema:
   *           type: integer
   *           default: 1
   *       - in: query
   *         name: limit
   *         schema:
   *           type: integer
   *           default: 50
   *     responses:
   *       200:
   *         description: List of component categories
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/ComponentCategory'
   *     security:
   *       - bearerAuth: []
   */
  router.get('/component-categories', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const params = schemas.ComponentCategoriesQueryParamsSchema.safeParse(
      ctx.query
    )
    if (!params.success) {
      ctx.status = 400
      ctx.body = { error: params.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getComponentCategories(
        params.data.page,
        params.data.limit
      )

      if (!result.ok) {
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentCategorySchema.array().parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-categories/{id}:
   *   get:
   *     summary: Get component category by ID
   *     description: Returns a single category with its name and metadata.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     responses:
   *       200:
   *         description: Component category details
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ComponentCategory'
   *       404:
   *         description: Component category not found
   *     security:
   *       - bearerAuth: []
   */
  router.get('/component-categories/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getComponentCategoryById(id.data)

      if (!result.ok) {
        ctx.status = result.err === 'not_found' ? 404 : 500
        ctx.body = {
          error:
            result.err === 'not_found'
              ? 'Component category not found'
              : 'Internal server error',
          ...metadata,
        }
        return
      }

      ctx.body = {
        content: schemas.ComponentCategorySchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-categories:
   *   post:
   *     summary: Create a new component category
   *     description: Creates a new top-level category for organizing component types.
   *     tags:
   *       - Property-base/Components
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/CreateComponentCategoryRequest'
   *     responses:
   *       201:
   *         description: Component category created
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ComponentCategory'
   *     security:
   *       - bearerAuth: []
   */
  router.post('/component-categories', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const body = schemas.CreateComponentCategorySchema.safeParse(
      ctx.request.body
    )
    if (!body.success) {
      ctx.status = 400
      ctx.body = { error: body.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.createComponentCategory(
        body.data
      )

      if (!result.ok) {
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentCategorySchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-categories/{id}:
   *   put:
   *     summary: Update a component category
   *     description: Updates category name or metadata.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/UpdateComponentCategoryRequest'
   *     responses:
   *       200:
   *         description: Component category updated
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ComponentCategory'
   *       404:
   *         description: Component category not found
   *       409:
   *         description: Category has component types with a surface code, or is being made SURFACE while models exist under it. The error names the reason.
   *     security:
   *       - bearerAuth: []
   */
  router.put('/component-categories/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    const body = schemas.UpdateComponentCategorySchema.safeParse(
      ctx.request.body
    )
    if (!body.success) {
      ctx.status = 400
      ctx.body = { error: body.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.updateComponentCategory(
        id.data,
        body.data
      )

      if (!result.ok) {
        const [status, error] = componentCategoryErrorResponse[result.err]
        ctx.status = status
        ctx.body = { error: result.message ?? error, ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentCategorySchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-categories/{id}:
   *   delete:
   *     summary: Delete a component category
   *     description: Removes a category. Will fail if category has associated types.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     responses:
   *       204:
   *         description: Component category deleted
   *     security:
   *       - bearerAuth: []
   */
  router.delete('/component-categories/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    try {
      // Check for child types before deleting
      const childTypes = await propertyBaseAdapter.getComponentTypes(id.data)
      if (childTypes.ok && childTypes.data.length > 0) {
        ctx.status = 409
        ctx.body = {
          error: `Kan inte ta bort: kategorin har ${childTypes.data.length} typer`,
          ...metadata,
        }
        return
      }

      const result = await propertyBaseAdapter.deleteComponentCategory(id.data)

      if (!result.ok) {
        ctx.status = result.err === 'not_found' ? 404 : 500
        ctx.body = {
          error:
            result.err === 'not_found'
              ? 'Component category not found'
              : 'Internal server error',
          ...metadata,
        }
        return
      }

      ctx.status = 204
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  // ==================== COMPONENT TYPES ====================

  /**
   * @swagger
   * /component-types:
   *   get:
   *     summary: Get all component types
   *     description: Specific kinds of components within a category (e.g., Diskmaskin, Värmepump, Takbeläggning). Filter by categoryId to get types for a specific category.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: query
   *         name: categoryId
   *         required: false
   *         schema:
   *           type: string
   *           format: uuid
   *         description: Filter types by category ID
   *       - in: query
   *         name: page
   *         schema:
   *           type: integer
   *           default: 1
   *       - in: query
   *         name: limit
   *         schema:
   *           type: integer
   *           default: 20
   *     responses:
   *       200:
   *         description: List of component types
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/ComponentType'
   *     security:
   *       - bearerAuth: []
   */
  router.get('/component-types', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const params = schemas.ComponentTypesQueryParamsSchema.safeParse(ctx.query)
    if (!params.success) {
      ctx.status = 400
      ctx.body = { error: params.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getComponentTypes(
        params.data.categoryId,
        params.data.page,
        params.data.limit
      )

      if (!result.ok) {
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentTypeSchema.array().parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-types/{id}:
   *   get:
   *     summary: Get component type by ID
   *     description: Returns a single type with its category relationship.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     responses:
   *       200:
   *         description: Component type details
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ComponentType'
   *       404:
   *         description: Component type not found
   *     security:
   *       - bearerAuth: []
   */
  router.get('/component-types/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getComponentTypeById(id.data)

      if (!result.ok) {
        ctx.status = result.err === 'not_found' ? 404 : 500
        ctx.body = {
          error:
            result.err === 'not_found'
              ? 'Component type not found'
              : 'Internal server error',
          ...metadata,
        }
        return
      }

      ctx.body = {
        content: schemas.ComponentTypeSchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-types:
   *   post:
   *     summary: Create a new component type
   *     description: Creates a new type within a category. Requires categoryId.
   *     tags:
   *       - Property-base/Components
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/CreateComponentTypeRequest'
   *     responses:
   *       201:
   *         description: Component type created
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ComponentType'
   *       400:
   *         description: Invalid categoryId, or a surface code on a category that is not of type SURFACE
   *       409:
   *         description: Another component type already has this code
   *     security:
   *       - bearerAuth: []
   */
  router.post('/component-types', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const body = schemas.CreateComponentTypeSchema.safeParse(ctx.request.body)
    if (!body.success) {
      ctx.status = 400
      ctx.body = { error: body.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.createComponentType(body.data)

      if (!result.ok) {
        const [status, error] = componentTypeErrorResponse[result.err]
        ctx.status = status
        ctx.body = { error, ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentTypeSchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-types/{id}:
   *   put:
   *     summary: Update a component type
   *     description: Updates type name or category assignment.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/UpdateComponentTypeRequest'
   *     responses:
   *       200:
   *         description: Component type updated
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ComponentType'
   *       400:
   *         description: Invalid categoryId, or a surface code on a category that is not of type SURFACE
   *       404:
   *         description: Component type not found
   *       409:
   *         description: Another component type already has this code, or the type is being moved into a SURFACE category while models exist under it. The error names the reason.
   *     security:
   *       - bearerAuth: []
   */
  router.put('/component-types/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    const body = schemas.UpdateComponentTypeSchema.safeParse(ctx.request.body)
    if (!body.success) {
      ctx.status = 400
      ctx.body = { error: body.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.updateComponentType(
        id.data,
        body.data
      )

      if (!result.ok) {
        const [status, error] = componentTypeErrorResponse[result.err]
        ctx.status = status
        ctx.body = { error: result.message ?? error, ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentTypeSchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-types/{id}:
   *   delete:
   *     summary: Delete a component type
   *     description: Removes a type. Will fail if type has associated subtypes.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     responses:
   *       204:
   *         description: Component type deleted
   *     security:
   *       - bearerAuth: []
   */
  router.delete('/component-types/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    try {
      // Check for child subtypes before deleting
      const childSubtypes = await propertyBaseAdapter.getComponentSubtypes(
        id.data
      )
      if (childSubtypes.ok && childSubtypes.data.content.length > 0) {
        ctx.status = 409
        ctx.body = {
          error: `Kan inte ta bort: typen har ${childSubtypes.data.content.length} undertyper`,
          ...metadata,
        }
        return
      }

      const result = await propertyBaseAdapter.deleteComponentType(id.data)

      if (!result.ok) {
        ctx.status = result.err === 'not_found' ? 404 : 500
        ctx.body = {
          error:
            result.err === 'not_found'
              ? 'Component type not found'
              : 'Internal server error',
          ...metadata,
        }
        return
      }

      ctx.status = 204
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  // ==================== COMPONENT SUBTYPES ====================

  /**
   * @swagger
   * /component-subtypes:
   *   get:
   *     summary: Get all component subtypes
   *     description: "Variants of a type with lifecycle data including depreciation price, technical/economic lifespan, and replacement interval. Filter by typeId, subtypeName or categoryType."
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: query
   *         name: typeId
   *         required: false
   *         schema:
   *           type: string
   *           format: uuid
   *         description: Filter subtypes by type ID
   *       - in: query
   *         name: subtypeName
   *         required: false
   *         schema:
   *           type: string
   *         description: Search subtypes by name (case-insensitive)
   *       - in: query
   *         name: categoryType
   *         required: false
   *         schema:
   *           type: string
   *           enum: [EQUIPMENT, SURFACE]
   *         description: Only subtypes whose category has this type
   *       - in: query
   *         name: page
   *         schema:
   *           type: integer
   *           default: 1
   *       - in: query
   *         name: limit
   *         schema:
   *           type: integer
   *           default: 20
   *     responses:
   *       200:
   *         description: List of component subtypes
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/ComponentSubtype'
   *                 pagination:
   *                   type: object
   *                   properties:
   *                     page:
   *                       type: integer
   *                     limit:
   *                       type: integer
   *                     total:
   *                       type: integer
   *                     totalPages:
   *                       type: integer
   *     security:
   *       - bearerAuth: []
   */
  router.get('/component-subtypes', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const params = schemas.ComponentSubtypesQueryParamsSchema.safeParse(
      ctx.query
    )
    if (!params.success) {
      ctx.status = 400
      ctx.body = { error: params.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getComponentSubtypes(
        params.data.typeId,
        params.data.page,
        params.data.limit,
        params.data.subtypeName,
        params.data.categoryType
      )

      if (!result.ok) {
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentSubtypeSchema.array().parse(
          result.data.content
        ),
        pagination: result.data.pagination,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-subtypes/{id}:
   *   get:
   *     summary: Get component subtype by ID
   *     description: Returns subtype with full lifecycle and cost planning data.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     responses:
   *       200:
   *         description: Component subtype details
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ComponentSubtype'
   *       404:
   *         description: Component subtype not found
   *     security:
   *       - bearerAuth: []
   */
  router.get('/component-subtypes/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getComponentSubtypeById(id.data)

      if (!result.ok) {
        ctx.status = result.err === 'not_found' ? 404 : 500
        ctx.body = {
          error:
            result.err === 'not_found'
              ? 'Component subtype not found'
              : 'Internal server error',
          ...metadata,
        }
        return
      }

      ctx.body = {
        content: schemas.ComponentSubtypeSchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-subtypes:
   *   post:
   *     summary: Create a new component subtype
   *     description: Creates a subtype with lifecycle parameters. Requires typeId.
   *     tags:
   *       - Property-base/Components
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/CreateComponentSubtypeRequest'
   *     responses:
   *       201:
   *         description: Component subtype created
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ComponentSubtype'
   *     security:
   *       - bearerAuth: []
   */
  router.post('/component-subtypes', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const body = schemas.CreateComponentSubtypeSchema.safeParse(
      ctx.request.body
    )
    if (!body.success) {
      ctx.status = 400
      ctx.body = { error: body.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.createComponentSubtype(body.data)

      if (!result.ok) {
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentSubtypeSchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-subtypes/{id}:
   *   put:
   *     summary: Update a component subtype
   *     description: Updates subtype specifications or lifecycle data.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/UpdateComponentSubtypeRequest'
   *     responses:
   *       200:
   *         description: Component subtype updated
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ComponentSubtype'
   *       400:
   *         description: Invalid typeId
   *       404:
   *         description: Component subtype not found
   *       409:
   *         description: The subtype is being moved under a SURFACE category while it has models. The error gives the model count.
   *     security:
   *       - bearerAuth: []
   */
  router.put('/component-subtypes/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    const body = schemas.UpdateComponentSubtypeSchema.safeParse(
      ctx.request.body
    )
    if (!body.success) {
      ctx.status = 400
      ctx.body = { error: body.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.updateComponentSubtype(
        id.data,
        body.data
      )

      if (!result.ok) {
        const [status, error] = componentSubtypeErrorResponse[result.err]
        ctx.status = status
        ctx.body = { error: result.message ?? error, ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentSubtypeSchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-subtypes/{id}:
   *   delete:
   *     summary: Delete a component subtype
   *     description: Removes a subtype. Will fail if subtype has associated models.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     responses:
   *       204:
   *         description: Component subtype deleted
   *       404:
   *         description: Component subtype not found
   *     security:
   *       - bearerAuth: []
   */
  router.delete('/component-subtypes/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    try {
      // Check for child models before deleting
      const childModels = await propertyBaseAdapter.getComponentModels(
        undefined,
        id.data
      )
      if (childModels.ok && childModels.data.length > 0) {
        ctx.status = 409
        ctx.body = {
          error: `Kan inte ta bort: undertypen har ${childModels.data.length} modeller`,
          ...metadata,
        }
        return
      }

      const result = await propertyBaseAdapter.deleteComponentSubtype(id.data)

      if (!result.ok) {
        ctx.status = result.err === 'not_found' ? 404 : 500
        ctx.body = {
          error:
            result.err === 'not_found'
              ? 'Component subtype not found'
              : 'Internal server error',
          ...metadata,
        }
        return
      }

      ctx.status = 204
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  // ==================== COMPONENT MODELS ====================

  /**
   * @swagger
   * /component-models:
   *   get:
   *     summary: Get all component models
   *     description: Specific manufacturer products with pricing, warranty, specifications, and dimensions. Filter by subtypeId, manufacturer, or modelName.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: query
   *         name: componentTypeId
   *         required: false
   *         schema:
   *           type: string
   *           format: uuid
   *         description: Filter models by component type ID
   *       - in: query
   *         name: subtypeId
   *         required: false
   *         schema:
   *           type: string
   *           format: uuid
   *         description: Filter models by subtype ID
   *       - in: query
   *         name: manufacturer
   *         required: false
   *         schema:
   *           type: string
   *         description: Filter models by manufacturer name
   *       - in: query
   *         name: page
   *         schema:
   *           type: integer
   *           default: 1
   *       - in: query
   *         name: limit
   *         schema:
   *           type: integer
   *           default: 20
   *     responses:
   *       200:
   *         description: List of component models
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/ComponentModel'
   *                 pagination:
   *                   type: object
   *                   properties:
   *                     page:
   *                       type: integer
   *                     limit:
   *                       type: integer
   *                     total:
   *                       type: integer
   *                     totalPages:
   *                       type: integer
   *     security:
   *       - bearerAuth: []
   */
  router.get('/component-models', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const params = schemas.ComponentModelsQueryParamsSchema.safeParse(ctx.query)
    if (!params.success) {
      ctx.status = 400
      ctx.body = { error: params.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getComponentModels(
        params.data.componentTypeId,
        params.data.subtypeId,
        params.data.manufacturer,
        params.data.page,
        params.data.limit,
        params.data.modelName
      )

      if (!result.ok) {
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentModelSchema.array().parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /documents/component-models/{id}:
   *   get:
   *     summary: Get all documents for a component model
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *         description: Component model ID
   *     responses:
   *       200:
   *         description: Array of documents with presigned URLs
   *         content:
   *           application/json:
   *             schema:
   *               type: array
   *               items:
   *                 $ref: '#/components/schemas/DocumentWithUrl'
   *       404:
   *         description: Component model not found
   *       500:
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('/documents/component-models/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getComponentModelDocuments(
        id.data
      )

      if (!result.ok) {
        ctx.status = result.err === 'not_found' ? 404 : 500
        ctx.body = {
          error:
            result.err === 'not_found'
              ? 'Component model not found'
              : 'Internal server error',
          ...metadata,
        }
        return
      }

      ctx.body = result.data
    } catch (error) {
      logger.error(
        { error, metadata },
        'Failed to get component model documents'
      )
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-models/{id}:
   *   get:
   *     summary: Get component model by ID
   *     description: Returns full model details including specs and current pricing.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     responses:
   *       200:
   *         description: Component model details
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ComponentModel'
   *       404:
   *         description: Component model not found
   *     security:
   *       - bearerAuth: []
   */
  /**
   * @swagger
   * /component-models/surface:
   *   get:
   *     summary: Get surface component models
   *     description: Returns all ComponentModels under categories of type SURFACE with full Subtype → Type → Category hierarchy populated. Subtypes whose name starts with "Ospecificera" sort first within each Type.
   *     tags:
   *       - Property-base/Components
   *     responses:
   *       200:
   *         description: List of surface component models
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/ComponentModel'
   *       500:
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  // Registered before `/component-models/:id` so Koa router matches the
  // literal path first; otherwise `surface` would be captured as the `:id`
  // param.
  router.get('/component-models/surface', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    try {
      const result = await propertyBaseAdapter.getSurfaceModels()

      if (!result.ok) {
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentModelSchema.array().parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  router.get('/component-models/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getComponentModelById(id.data)

      if (!result.ok) {
        ctx.status = result.err === 'not_found' ? 404 : 500
        ctx.body = {
          error:
            result.err === 'not_found'
              ? 'Component model not found'
              : 'Internal server error',
          ...metadata,
        }
        return
      }

      ctx.body = {
        content: schemas.ComponentModelSchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-models:
   *   post:
   *     summary: Create a new component model
   *     description: Creates a manufacturer product entry. Requires subtypeId.
   *     tags:
   *       - Property-base/Components
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/CreateComponentModelRequest'
   *     responses:
   *       201:
   *         description: Component model created
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ComponentModel'
   *       400:
   *         description: Invalid componentSubtypeId, or the subtype is in a SURFACE category
   *     security:
   *       - bearerAuth: []
   */
  router.post('/component-models', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const body = schemas.CreateComponentModelSchema.safeParse(ctx.request.body)
    if (!body.success) {
      ctx.status = 400
      ctx.body = { error: body.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.createComponentModel(body.data)

      if (!result.ok) {
        const [status, error] = componentModelErrorResponse[result.err]
        ctx.status = status
        ctx.body = { error, ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentModelSchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-models/{id}:
   *   put:
   *     summary: Update a component model
   *     description: Updates model pricing, specs, or warranty info.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/UpdateComponentModelRequest'
   *     responses:
   *       200:
   *         description: Component model updated
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ComponentModel'
   *       400:
   *         description: Invalid componentSubtypeId, or the subtype is in a SURFACE category
   *       404:
   *         description: Component model not found
   *     security:
   *       - bearerAuth: []
   */
  router.put('/component-models/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    const body = schemas.UpdateComponentModelSchema.safeParse(ctx.request.body)
    if (!body.success) {
      ctx.status = 400
      ctx.body = { error: body.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.updateComponentModel(
        id.data,
        body.data
      )

      if (!result.ok) {
        const [status, error] = componentModelErrorResponse[result.err]
        ctx.status = status
        ctx.body = { error, ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentModelSchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-models/{id}:
   *   delete:
   *     summary: Delete a component model
   *     description: Removes a model. Will fail if model has associated components.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     responses:
   *       204:
   *         description: Component model deleted
   *       404:
   *         description: Component model not found
   *     security:
   *       - bearerAuth: []
   */
  router.delete('/component-models/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    try {
      // Check for child components before deleting
      const childComponents = await propertyBaseAdapter.getComponents({
        modelId: id.data,
        page: 1,
        limit: 1,
      })
      if (!childComponents.ok) {
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }
      const childCount =
        childComponents.data.pagination?.total ??
        childComponents.data.content.length
      if (childCount > 0) {
        ctx.status = 409
        ctx.body = {
          error: `Kan inte ta bort: modellen har ${childCount} komponenter`,
          ...metadata,
        }
        return
      }

      const result = await propertyBaseAdapter.deleteComponentModel(id.data)

      if (!result.ok) {
        ctx.status = result.err === 'not_found' ? 404 : 500
        ctx.body = {
          error:
            result.err === 'not_found'
              ? 'Component model not found'
              : 'Internal server error',
          ...metadata,
        }
        return
      }

      ctx.status = 204
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  // ==================== COMPONENTS ====================

  /**
   * @swagger
   * /components:
   *   get:
   *     summary: Get all components
   *     description: Physical units with serial numbers and status. Filter by modelId, withoutModel, notInstalled, subtypeId, status (ACTIVE/INACTIVE/MAINTENANCE/DECOMMISSIONED), serialNumber, specifications, installation or installedBefore, and sort with sortBy and sortOrder.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: query
   *         name: modelId
   *         schema:
   *           type: string
   *       - in: query
   *         name: withoutModel
   *         schema:
   *           type: boolean
   *         description: Only components that have no model. Cannot be combined with modelId.
   *       - in: query
   *         name: notInstalled
   *         schema:
   *           type: boolean
   *         description: Only components without an active installation
   *       - in: query
   *         name: subtypeId
   *         required: false
   *         schema:
   *           type: string
   *           format: uuid
   *         description: Filter by subtype
   *       - in: query
   *         name: status
   *         schema:
   *           type: string
   *           enum: [ACTIVE, INACTIVE, MAINTENANCE, DECOMMISSIONED]
   *       - in: query
   *         name: serialNumber
   *         schema:
   *           type: string
   *         description: Search by serial number (case-insensitive partial match)
   *       - in: query
   *         name: specifications
   *         schema:
   *           type: string
   *         description: Search the specification text (case-insensitive partial match, 2 characters minimum)
   *       - in: query
   *         name: installation
   *         schema:
   *           type: string
   *           enum: [installed, notInstalled, unknownDate]
   *         description: Filter on the active installation. unknownDate means installed with no date or the 1900 placeholder. Cannot be combined with notInstalled=true.
   *       - in: query
   *         name: installedBefore
   *         schema:
   *           type: integer
   *           minimum: 1902
   *         description: Only components whose known installation date falls before 1 January of this year
   *       - in: query
   *         name: sortBy
   *         schema:
   *           type: string
   *           enum: [installed, model, serialNumber, specifications, quantity]
   *         description: Sort column. Blank and unknown values always sort last. Without it, newest installation first.
   *       - in: query
   *         name: sortOrder
   *         schema:
   *           type: string
   *           enum: [asc, desc]
   *           default: asc
   *       - in: query
   *         name: page
   *         schema:
   *           type: integer
   *           default: 1
   *       - in: query
   *         name: limit
   *         schema:
   *           type: integer
   *           default: 20
   *     responses:
   *       200:
   *         description: List of components
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/Component'
   *                 pagination:
   *                   type: object
   *                   properties:
   *                     page:
   *                       type: integer
   *                     limit:
   *                       type: integer
   *                     total:
   *                       type: integer
   *                     totalPages:
   *                       type: integer
   *     security:
   *       - bearerAuth: []
   */
  router.get('/components', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const params = schemas.ComponentsQueryParamsSchema.safeParse(ctx.query)
    if (!params.success) {
      ctx.status = 400
      ctx.body = { error: params.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getComponents(params.data)

      if (!result.ok) {
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentSchema.array().parse(result.data.content),
        pagination: result.data.pagination,
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /components/{id}:
   *   get:
   *     summary: Get component by ID
   *     description: Returns full component details including purchase info, warranty dates, and current status.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     responses:
   *       200:
   *         description: Component details
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/Component'
   *       404:
   *         description: Component not found
   *     security:
   *       - bearerAuth: []
   */
  router.get('/components/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getComponentById(id.data)

      if (!result.ok) {
        ctx.status = result.err === 'not_found' ? 404 : 500
        ctx.body = {
          error:
            result.err === 'not_found'
              ? 'Component not found'
              : 'Internal server error',
          ...metadata,
        }
        return
      }

      ctx.body = {
        content: schemas.ComponentSchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /components:
   *   post:
   *     summary: Create a new component
   *     description: Registers a new physical unit. Requires subtypeId; modelId is optional and must belong to the same subtype, and components in a SURFACE category take no model.
   *     tags:
   *       - Property-base/Components
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/CreateComponentRequest'
   *     responses:
   *       201:
   *         description: Component created
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/Component'
   *       400:
   *         description: Invalid subtypeId or modelId, model under another subtype, or a model on a SURFACE component
   *     security:
   *       - bearerAuth: []
   */
  router.post('/components', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const body = schemas.CreateComponentSchema.safeParse(ctx.request.body)
    if (!body.success) {
      ctx.status = 400
      ctx.body = { error: body.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.createComponent({
        ...body.data,
        warrantyStartDate: body.data.warrantyStartDate?.toISOString(),
      })

      if (!result.ok) {
        const [status, error] = componentErrorResponse[result.err]
        ctx.status = status
        ctx.body = { error, ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentSchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /components/{id}:
   *   put:
   *     summary: Update a component
   *     description: Updates component status, warranty dates, or other attributes.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *         description: Component ID
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/UpdateComponentRequest'
   *     responses:
   *       200:
   *         description: Component updated
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/Component'
   *       400:
   *         description: Invalid subtypeId or modelId, model under another subtype, or a model on a SURFACE component
   *       404:
   *         description: Component not found
   *     security:
   *       - bearerAuth: []
   */
  router.put('/components/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    const body = schemas.UpdateComponentSchema.safeParse(ctx.request.body)
    if (!body.success) {
      logger.warn(
        { errors: body.error.errors, requestBody: ctx.request.body },
        'component.update.validationFailed'
      )
      ctx.status = 400
      ctx.body = { error: body.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.updateComponent(id.data, {
        ...body.data,
        warrantyStartDate: body.data.warrantyStartDate?.toISOString(),
      })

      if (!result.ok) {
        const [status, error] = componentErrorResponse[result.err]
        ctx.status = status
        ctx.body = { error, ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentSchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /components/{id}:
   *   delete:
   *     summary: Delete a component
   *     description: Removes a component record. Automatically deletes associated installation records.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     responses:
   *       204:
   *         description: Component deleted
   *       404:
   *         description: Component not found
   *     security:
   *       - bearerAuth: []
   */
  router.delete('/components/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    try {
      // Check for active installations before deleting
      const installations = await propertyBaseAdapter.getComponentInstallations(
        id.data
      )
      if (installations.ok) {
        const activeInstallation = installations.data.find(
          (i) => !i.deinstallationDate
        )
        if (activeInstallation) {
          ctx.status = 409
          ctx.body = {
            error: 'Kan inte ta bort: komponenten är installerad',
            ...metadata,
          }
          return
        }
      }

      const result = await propertyBaseAdapter.deleteComponent(id.data)

      if (!result.ok) {
        ctx.status = result.err === 'not_found' ? 404 : 500
        ctx.body = {
          error:
            result.err === 'not_found'
              ? 'Component not found'
              : 'Internal server error',
          ...metadata,
        }
        return
      }

      ctx.status = 204
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /components/{id}/inspection-state:
   *   put:
   *     summary: Update component inspection state
   *     description: Updates component condition and last inspection date
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *         description: Component instance ID
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [condition, lastInspectionDate]
   *             properties:
   *               condition:
   *                 type: string
   *                 enum: [GOOD, FAIR, DAMAGED]
   *               lastInspectionDate:
   *                 type: string
   *                 format: date-time
   *     responses:
   *       '200':
   *         description: Component inspection state updated
   *       '400':
   *         description: Invalid request
   *       '404':
   *         description: Component not found
   *       '500':
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.put('/components/:id/inspection-state', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { id } = ctx.params

    const idValidation = z.string().uuid().safeParse(id)
    if (!idValidation.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid UUID format', ...metadata }
      return
    }

    const body = property.UpdateComponentInspectionStateSchema.safeParse(
      ctx.request.body
    )

    if (!body.success) {
      ctx.status = 400
      ctx.body = { error: body.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.updateComponentInspectionState(
        id,
        body.data
      )

      if (!result.ok) {
        ctx.status = result.err === 'not_found' ? 404 : 500
        ctx.body = {
          error:
            result.err === 'not_found'
              ? 'Component not found'
              : 'Internal server error',
          ...metadata,
        }
        return
      }

      ctx.body = {
        content: schemas.ComponentSchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  // ==================== COMPONENT EVENTS ====================

  /**
   * @swagger
   * /components/{id}/events:
   *   post:
   *     summary: Record an event on a component
   *     description: |
   *       Stores what happened to a component (repaired, replaced, inspected, ...).
   *       Idempotent on (sourceType, sourceId, componentId, eventType) when sourceId is set:
   *       a repeated request returns the stored event unchanged with 200 instead of 201.
   *       sourceId is required unless sourceType is MANUAL.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/CreateComponentEventRequest'
   *     responses:
   *       201:
   *         description: Event created
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ComponentEvent'
   *       200:
   *         description: The event already existed and is returned unchanged
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ComponentEvent'
   *       400:
   *         description: Invalid request, or relatedComponentId does not exist
   *       404:
   *         description: Component not found
   *       500:
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.post('/components/:id/events', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { id } = ctx.params

    const idValidation = z.string().uuid().safeParse(id)
    if (!idValidation.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid UUID format', ...metadata }
      return
    }

    const body = schemas.CreateComponentEventSchema.safeParse(ctx.request.body)
    if (!body.success) {
      ctx.status = 400
      ctx.body = { error: body.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.createComponentEvent(
        id,
        body.data
      )

      if (!result.ok) {
        const [status, error] = componentEventErrorResponse[result.err]
        ctx.status = status
        ctx.body = { error: result.message ?? error, ...metadata }
        return
      }

      ctx.status = result.statusCode === 201 ? 201 : 200
      ctx.body = {
        content: schemas.ComponentEventSchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /components/{id}/renewals:
   *   post:
   *     summary: Renew a component (a surface marked Förnyad)
   *     description: |
   *       Records a REPLACED event, closes the active installation on occurredAt and
   *       opens a new one in the same space from occurredAt (orderNumber = sourceId, cost 0).
   *       ncsCode sets the colour code; subtypeId moves the component to another subtype of
   *       the same type and drops a model that belongs to the old subtype. Left out, null or
   *       empty, both keep the current value.
   *       Idempotent on (sourceType, sourceId, componentId) when sourceId is set:
   *       a repeated request returns the stored event and the active installation with 200.
   *       A replacement already recorded on the component for the same work order
   *       refuses the renewal with 409 conflicting-event and writes nothing.
   *       sourceId is required unless sourceType is MANUAL.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [occurredAt, sourceType, actor]
   *             properties:
   *               occurredAt:
   *                 type: string
   *                 format: date
   *               sourceType:
   *                 type: string
   *                 enum: [WORK_ORDER, INSPECTION, MANUAL]
   *               sourceId:
   *                 type: string
   *                 nullable: true
   *                 maxLength: 100
   *               actor:
   *                 type: string
   *                 maxLength: 255
   *               note:
   *                 type: string
   *                 nullable: true
   *               ncsCode:
   *                 type: string
   *                 nullable: true
   *                 maxLength: 15
   *               subtypeId:
   *                 type: string
   *                 format: uuid
   *                 nullable: true
   *     responses:
   *       201:
   *         description: Component renewed
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     event:
   *                       $ref: '#/components/schemas/ComponentEvent'
   *                     installationId:
   *                       type: string
   *                       format: uuid
   *       200:
   *         description: The renewal already existed and is returned unchanged
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     event:
   *                       $ref: '#/components/schemas/ComponentEvent'
   *                     installationId:
   *                       type: string
   *                       format: uuid
   *       400:
   *         description: |
   *           Invalid request, or the renewal is refused. error starts with
   *           no-active-installation, date-before-installation or subtype-other-type.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error: {}
   *       404:
   *         description: Component not found
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *       409:
   *         description: |
   *           A replacement is already recorded on the component for this work order.
   *           error starts with conflicting-event.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *       500:
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.post('/components/:id/renewals', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { id } = ctx.params

    const idValidation = z.string().uuid().safeParse(id)
    if (!idValidation.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid UUID format', ...metadata }
      return
    }

    const body = schemas.RenewComponentRequestSchema.safeParse(ctx.request.body)
    if (!body.success) {
      ctx.status = 400
      ctx.body = { error: body.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.renewComponent(id, body.data)

      if (!result.ok) {
        const [status, error] = componentRenewalErrorResponse[result.err]
        ctx.status = status
        ctx.body = { error: result.message ?? error, ...metadata }
        return
      }

      ctx.status = result.statusCode === 201 ? 201 : 200
      ctx.body = {
        content: schemas.RenewComponentResponseSchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /components/{id}/events:
   *   get:
   *     summary: List a component's events
   *     description: All events recorded on the component, newest first.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     responses:
   *       200:
   *         description: The component's events
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/ComponentEvent'
   *       400:
   *         description: Invalid UUID format
   *       404:
   *         description: Component not found
   *       500:
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('/components/:id/events', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { id } = ctx.params

    const idValidation = z.string().uuid().safeParse(id)
    if (!idValidation.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid UUID format', ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getComponentEvents(id)

      if (!result.ok) {
        const [status, error] = componentEventErrorResponse[result.err]
        ctx.status = status
        ctx.body = { error: result.message ?? error, ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentEventSchema.array().parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-events:
   *   get:
   *     summary: List the component events of one work order or inspection
   *     description: All events with the given source, newest first. An unknown source gives an empty list.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: query
   *         name: sourceType
   *         required: true
   *         schema:
   *           type: string
   *           enum: [WORK_ORDER, INSPECTION, MANUAL]
   *       - in: query
   *         name: sourceId
   *         required: true
   *         schema:
   *           type: string
   *         description: Work order id (e.g. od-123) or inspection id
   *     responses:
   *       200:
   *         description: The events
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/ComponentEvent'
   *       400:
   *         description: Invalid query parameters
   *       500:
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('/component-events', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const params = schemas.ComponentEventsBySourceQueryParamsSchema.safeParse(
      ctx.query
    )
    if (!params.success) {
      ctx.status = 400
      ctx.body = { error: params.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getComponentEventsBySource(
        params.data.sourceType,
        params.data.sourceId
      )

      if (!result.ok) {
        const [status, error] = componentEventErrorResponse[result.err]
        ctx.status = status
        ctx.body = { error: result.message ?? error, ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentEventSchema.array().parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  // ==================== COMPONENT ACTIONS ====================

  /**
   * @swagger
   * /component-actions:
   *   get:
   *     summary: List the actions available for each of the given components
   *     description: |
   *       The subtype's action list when it has one, otherwise the type's, sorted by name.
   *       `actionOutcomes` gives each action's outcome (REPAIRED or REPLACED) in the same
   *       order as `actions`.
   *       One entry per distinct id, in request order. An unknown id gets empty lists.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: query
   *         name: componentIds
   *         required: true
   *         schema:
   *           type: string
   *         description: Comma-separated component ids (uuid), at most 100
   *     responses:
   *       200:
   *         description: The actions per component
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/ComponentActions'
   *       400:
   *         description: Invalid query parameters
   *       500:
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('/component-actions', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const params = schemas.ComponentActionsQueryParamsSchema.safeParse(
      ctx.query
    )
    if (!params.success) {
      ctx.status = 400
      ctx.body = { error: params.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getComponentActions(
        params.data.componentIds
      )

      if (!result.ok) {
        const [status, error] = componentActionsErrorResponse[result.err]
        ctx.status = status
        ctx.body = { error: result.message ?? error, ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentActionsSchema.array().parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  // ==================== COMPONENT INSTALLATIONS ====================

  /**
   * @swagger
   * /component-installations:
   *   get:
   *     summary: Get all component installations
   *     description: Placement records linking components to property locations (spaceId). A component can be moved between locations over time. Filter by componentId, spaceId, or buildingPartId.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: query
   *         name: componentId
   *         schema:
   *           type: string
   *           format: uuid
   *       - in: query
   *         name: spaceId
   *         schema:
   *           type: string
   *           format: uuid
   *       - in: query
   *         name: buildingPartId
   *         schema:
   *           type: string
   *           format: uuid
   *       - in: query
   *         name: page
   *         schema:
   *           type: integer
   *           default: 1
   *       - in: query
   *         name: limit
   *         schema:
   *           type: integer
   *           default: 20
   *     responses:
   *       200:
   *         description: List of component installations
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/ComponentInstallation'
   *                 pagination:
   *                   type: object
   *                   properties:
   *                     page:
   *                       type: integer
   *                     limit:
   *                       type: integer
   *                     total:
   *                       type: integer
   *                     totalPages:
   *                       type: integer
   *     security:
   *       - bearerAuth: []
   */
  router.get('/component-installations', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const params = schemas.ComponentInstallationsQueryParamsSchema.safeParse(
      ctx.query
    )
    if (!params.success) {
      ctx.status = 400
      ctx.body = { error: params.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getComponentInstallations(
        params.data.componentId,
        params.data.spaceId,
        undefined,
        params.data.page,
        params.data.limit
      )

      if (!result.ok) {
        ctx.status = 500
        ctx.body = { error: 'Internal server error', ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentInstallationSchema.array().parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-installations/{id}:
   *   get:
   *     summary: Get component installation by ID
   *     description: Returns installation record with dates, location, order number, and cost.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     responses:
   *       200:
   *         description: Component installation details
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ComponentInstallation'
   *       404:
   *         description: Component installation not found
   *     security:
   *       - bearerAuth: []
   */
  router.get('/component-installations/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getComponentInstallationById(
        id.data
      )

      if (!result.ok) {
        ctx.status = result.err === 'not_found' ? 404 : 500
        ctx.body = {
          error:
            result.err === 'not_found'
              ? 'Component installation not found'
              : 'Internal server error',
          ...metadata,
        }
        return
      }

      ctx.body = {
        content: schemas.ComponentInstallationSchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-installations:
   *   post:
   *     summary: Create a new component installation
   *     description: Records a component being installed at a location. Requires componentId and spaceId.
   *     tags:
   *       - Property-base/Components
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/CreateComponentInstallationRequest'
   *     responses:
   *       201:
   *         description: Component installation created
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ComponentInstallation'
   *       409:
   *         description: The component already has an active installation
   *     security:
   *       - bearerAuth: []
   */
  router.post('/component-installations', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const body = schemas.CreateComponentInstallationSchema.safeParse(
      ctx.request.body
    )
    if (!body.success) {
      ctx.status = 400
      ctx.body = { error: body.error.errors, ...metadata }
      return
    }

    try {
      // Check for existing active installation before creating new one
      const existingInstallations =
        await propertyBaseAdapter.getComponentInstallations(
          body.data.componentId
        )
      if (existingInstallations.ok) {
        const activeInstallation = existingInstallations.data.find(
          (i) => !i.deinstallationDate
        )
        if (activeInstallation) {
          ctx.status = 409
          ctx.body = {
            error: 'Komponenten har redan en aktiv installation',
            ...metadata,
          }
          return
        }
      }

      const result = await propertyBaseAdapter.createComponentInstallation({
        ...body.data,
        installationDate: body.data.installationDate?.toISOString(),
        deinstallationDate: body.data.deinstallationDate?.toISOString(),
      })

      if (!result.ok) {
        const [status, error] = componentInstallationErrorResponse[result.err]
        ctx.status = status
        ctx.body = { error, ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentInstallationSchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-installations/{id}:
   *   put:
   *     summary: Update a component installation
   *     description: Updates installation details or records deinstallation date.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *         description: Component installation ID
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/UpdateComponentInstallationRequest'
   *     responses:
   *       200:
   *         description: Component installation updated
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/ComponentInstallation'
   *       404:
   *         description: Component installation not found
   *       409:
   *         description: The change would give the component a second active installation
   *     security:
   *       - bearerAuth: []
   */
  router.put('/component-installations/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    const body = schemas.UpdateComponentInstallationSchema.safeParse(
      ctx.request.body
    )
    if (!body.success) {
      ctx.status = 400
      ctx.body = { error: body.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.updateComponentInstallation(
        id.data,
        {
          ...body.data,
          installationDate: body.data.installationDate?.toISOString(),
          deinstallationDate: body.data.deinstallationDate?.toISOString(),
        }
      )

      if (!result.ok) {
        const [status, error] = componentInstallationErrorResponse[result.err]
        ctx.status = status
        ctx.body = { error, ...metadata }
        return
      }

      ctx.body = {
        content: schemas.ComponentInstallationSchema.parse(result.data),
        ...metadata,
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /component-installations/{id}:
   *   delete:
   *     summary: Delete a component installation
   *     description: Removes an installation record.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     responses:
   *       204:
   *         description: Component installation deleted
   *       404:
   *         description: Component installation not found
   *     security:
   *       - bearerAuth: []
   */
  router.delete('/component-installations/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.deleteComponentInstallation(
        id.data
      )

      if (!result.ok) {
        ctx.status = result.err === 'not_found' ? 404 : 500
        ctx.body = {
          error:
            result.err === 'not_found'
              ? 'Component installation not found'
              : 'Internal server error',
          ...metadata,
        }
        return
      }

      ctx.status = 204
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  // ==================== COMPONENT FILE UPLOAD ROUTES ====================

  /**
   * @swagger
   * /components/{id}/upload:
   *   post:
   *     summary: Upload a file to a component
   *     description: Attach photos or documents to a specific component (e.g., installation photos, receipts).
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *         description: Component ID
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - fileData
   *               - fileName
   *               - contentType
   *             properties:
   *               fileData:
   *                 type: string
   *                 description: Base64 encoded file data
   *               fileName:
   *                 type: string
   *                 description: Original file name
   *               contentType:
   *                 type: string
   *                 description: MIME type of the file
   *               caption:
   *                 type: string
   *                 description: Optional caption for the file
   *     responses:
   *       200:
   *         description: File uploaded successfully
   *       400:
   *         description: Bad request
   *       500:
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.post('/components/:id/upload', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    try {
      const { fileData, fileName, contentType, caption } = ctx.request.body as {
        fileData?: string
        fileName?: string
        contentType?: string
        caption?: string
      }

      if (!fileData || !fileName || !contentType) {
        ctx.status = 400
        ctx.body = {
          error: 'fileData, fileName, and contentType are required',
          ...metadata,
        }
        return
      }

      const fileBuffer = Buffer.from(fileData, 'base64')

      const result = await propertyBaseAdapter.uploadComponentFile(
        id.data,
        fileBuffer,
        fileName,
        contentType,
        caption
      )

      if (!result.ok) {
        ctx.status = 500
        ctx.body = { error: 'Upload failed', ...metadata }
        return
      }

      ctx.body = { content: result.data, ...metadata }
    } catch (error) {
      logger.error({ error, metadata }, 'Failed to upload component file')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /documents/component-instances/{id}:
   *   get:
   *     summary: Get all documents for a component
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *         description: Component ID
   *     responses:
   *       200:
   *         description: Array of documents with presigned URLs
   *         content:
   *           application/json:
   *             schema:
   *               type: array
   *               items:
   *                 $ref: '#/components/schemas/DocumentWithUrl'
   *       404:
   *         description: Component not found
   *       500:
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('/documents/component-instances/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.getComponentFiles(id.data)

      if (!result.ok) {
        ctx.status = result.err === 'not_found' ? 404 : 500
        ctx.body = {
          error:
            result.err === 'not_found'
              ? 'Component not found'
              : 'Internal server error',
          ...metadata,
        }
        return
      }

      ctx.body = result.data
    } catch (error) {
      logger.error({ error, metadata }, 'Failed to get component files')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /documents/{id}:
   *   delete:
   *     summary: Delete a document by ID
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *         description: Document ID
   *     responses:
   *       204:
   *         description: Document deleted successfully
   *       404:
   *         description: Document not found
   *       500:
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.delete('/documents/:id', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid document ID format', ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.deleteComponentFile(id.data)

      if (!result.ok) {
        ctx.status = result.err === 'not_found' ? 404 : 500
        ctx.body = {
          error:
            result.err === 'not_found'
              ? 'Document not found'
              : 'Internal server error',
          ...metadata,
        }
        return
      }

      ctx.status = 204
    } catch (error) {
      logger.error({ error, metadata }, 'Failed to delete document')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  // ==================== COMPONENT MODEL DOCUMENT UPLOAD ROUTES ====================

  /**
   * @swagger
   * /component-models/{id}/upload:
   *   post:
   *     summary: Upload a document to a component model
   *     description: Attach product documentation, manuals, or spec sheets to a model for reference.
   *     tags:
   *       - Property-base/Components
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *         description: Component model ID
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - fileData
   *               - fileName
   *               - contentType
   *             properties:
   *               fileData:
   *                 type: string
   *                 description: Base64 encoded file data
   *               fileName:
   *                 type: string
   *                 description: Original file name
   *               contentType:
   *                 type: string
   *                 description: MIME type of the file
   *     responses:
   *       200:
   *         description: Document uploaded successfully
   *       400:
   *         description: Bad request
   *       500:
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.post('/component-models/:id/upload', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    const id = z.string().uuid().safeParse(ctx.params.id)
    if (!id.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid ID format', ...metadata }
      return
    }

    try {
      const { fileData, fileName, contentType } = ctx.request.body as {
        fileData?: string
        fileName?: string
        contentType?: string
      }

      if (!fileData || !fileName || !contentType) {
        ctx.status = 400
        ctx.body = {
          error: 'fileData, fileName, and contentType are required',
          ...metadata,
        }
        return
      }

      const fileBuffer = Buffer.from(fileData, 'base64')

      // Normalize Swedish characters to ASCII equivalents
      // This avoids encoding issues entirely by removing non-ASCII characters
      const normalizeFilename = (filename: string): string => {
        return filename
          .replace(/Ö/g, 'O')
          .replace(/Ä/g, 'A')
          .replace(/Å/g, 'A')
          .replace(/ö/g, 'o')
          .replace(/ä/g, 'a')
          .replace(/å/g, 'a')
      }

      const normalizedFilename = normalizeFilename(fileName)

      const result = await propertyBaseAdapter.uploadComponentModelDocument(
        id.data,
        fileBuffer,
        normalizedFilename,
        contentType
      )

      if (!result.ok) {
        ctx.status = 500
        ctx.body = { error: 'Upload failed', ...metadata }
        return
      }

      ctx.body = { content: result.data, ...metadata }
    } catch (error) {
      logger.error(
        { error, metadata },
        'Failed to upload component model document'
      )
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /components/analyze-image:
   *   post:
   *     summary: Analyze component image(s) using AI
   *     description: Upload photos to identify component type, model, or condition using AI image analysis. Can accept a typeplate/label image, product photo, or both for improved accuracy.
   *     tags:
   *       - Property-base/Components
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/AnalyzeComponentImageRequest'
   *     responses:
   *       200:
   *         description: Component analysis successful
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/AIComponentAnalysis'
   *       400:
   *         description: Invalid request (e.g., image too large, missing required fields)
   *       429:
   *         description: The AI service is rate limited (reason ai_provider_rate_limited)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/AnalyzeComponentImageError'
   *       500:
   *         description: AI analysis failed (reason analysis_failed)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/AnalyzeComponentImageError'
   *       502:
   *         description: The AI service did not return a usable analysis (reason invalid_ai_response)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/AnalyzeComponentImageError'
   *       503:
   *         description: The AI service is not available (reason ai_provider_unauthorized)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/AnalyzeComponentImageError'
   *       504:
   *         description: The AI service timed out (reason ai_provider_timeout)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/AnalyzeComponentImageError'
   *     security:
   *       - bearerAuth: []
   */
  router.post('/components/analyze-image', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const body = property.AnalyzeComponentImageRequestSchema.safeParse(
      ctx.request.body
    )

    if (!body.success) {
      ctx.status = 400
      ctx.body = { error: body.error.errors, ...metadata }
      return
    }

    try {
      const result = await propertyBaseAdapter.analyzeComponentImage(body.data)

      if (!result.ok) {
        const failure = ANALYZE_IMAGE_FAILURES[result.err]
        ctx.status = failure.status
        ctx.body = { error: failure.message, reason: result.err, ...metadata }
        return
      }

      ctx.body = { content: result.data, ...metadata }
    } catch (error) {
      logger.error({ error, metadata }, 'Internal server error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  // ==================== PROCESSES ====================

  /**
   * @swagger
   * /processes/add-component:
   *   post:
   *     summary: Add a component with model, instance, and installation
   *     tags:
   *       - Property-base/Components
   *     description: |
   *       Unified process to add a component. This handles:
   *       1. Resolving the component model
   *       2. Creating a component instance
   *       3. Creating a component installation
   *
   *       For appliances the model is found by exact name within the subtype, or created
   *       when the model fields are given. Surfaces (subtypes in a SURFACE category) take
   *       no model; omit modelName.
   *
   *       Categories, types, and subtypes must be created manually beforehand.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - componentSubtypeId
   *               - spaceId
   *               - spaceType
   *               - installationDate
   *               - installationCost
   *             properties:
   *               modelName:
   *                 type: string
   *                 description: Model name. Omit for surfaces.
   *               componentSubtypeId:
   *                 type: string
   *                 format: uuid
   *                 description: Subtype ID (must exist)
   *               manufacturer:
   *                 type: string
   *                 description: Required if model doesn't exist
   *               currentPrice:
   *                 type: number
   *                 description: Required if model doesn't exist
   *               currentInstallPrice:
   *                 type: number
   *                 description: Required if model doesn't exist
   *               modelWarrantyMonths:
   *                 type: integer
   *                 description: Required if model doesn't exist
   *               technicalSpecification:
   *                 type: string
   *               dimensions:
   *                 type: string
   *               coclassCode:
   *                 type: string
   *               serialNumber:
   *                 type: string
   *               specifications:
   *                 type: string
   *               additionalInformation:
   *                 type: string
   *               warrantyStartDate:
   *                 type: string
   *                 format: date-time
   *                 description: ISO-8601 DateTime format (e.g., 2026-01-01T00:00:00.000Z)
   *               componentWarrantyMonths:
   *                 type: integer
   *               priceAtPurchase:
   *                 type: number
   *               depreciationPriceAtPurchase:
   *                 type: number
   *               economicLifespan:
   *                 type: number
   *               quantity:
   *                 type: number
   *                 default: 1
   *               ncsCode:
   *                 type: string
   *                 description: NCS color code
   *               status:
   *                 type: string
   *                 enum: [ACTIVE, INACTIVE, MAINTENANCE, DECOMMISSIONED]
   *                 default: ACTIVE
   *               condition:
   *                 type: string
   *                 enum: [NEW, GOOD, FAIR, POOR, DAMAGED]
   *                 nullable: true
   *                 description: Physical condition of the component (optional)
   *               spaceId:
   *                 type: string
   *                 description: Where to install the component
   *               spaceType:
   *                 type: string
   *                 enum: [OBJECT, PropertyObject]
   *               installationDate:
   *                 type: string
   *               orderNumber:
   *                 type: string
   *               installationCost:
   *                 type: number
   *     responses:
   *       201:
   *         description: Component added successfully
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     modelCreated:
   *                       type: boolean
   *                     model:
   *                       type: object
   *                       nullable: true
   *                       properties:
   *                         id:
   *                           type: string
   *                         modelName:
   *                           type: string
   *                         manufacturer:
   *                           type: string
   *                     component:
   *                       type: object
   *                       properties:
   *                         id:
   *                           type: string
   *                         serialNumber:
   *                           type: string
   *                           nullable: true
   *                         status:
   *                           type: string
   *                     installation:
   *                       type: object
   *                       properties:
   *                         id:
   *                           type: string
   *                         spaceId:
   *                           type: string
   *                         installationDate:
   *                           type: string
   *       400:
   *         description: Subtype not found, model on a surface subtype, missing model fields, or component rejected by the property service
   *       500:
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.post('/processes/add-component', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const body = schemas.AddComponentRequestSchema.safeParse(ctx.request.body)

    if (!body.success) {
      ctx.status = 400
      ctx.body = { error: body.error.errors, ...metadata }
      return
    }

    try {
      const result = await addComponent(body.data)

      ctx.status = result.httpStatus
      if (result.processStatus === ProcessStatus.successful) {
        ctx.body = {
          content: result.data,
          ...result.response,
          ...metadata,
        }
      } else {
        ctx.body = {
          error: result.error,
          ...result.response,
          ...metadata,
        }
      }
    } catch (error) {
      logger.error({ error, metadata }, 'Add component process error')
      ctx.status = 500
      ctx.body = { error: 'Internal server error', ...metadata }
    }
  })

  /**
   * @swagger
   * /processes/replace-component:
   *   post:
   *     summary: Replace a component with a new one (a component marked Utbytt on a work order)
   *     tags:
   *       - Property-base/Components
   *     description: |
   *       Deinstalls the old component on installationDate and installs a new component
   *       of the same subtype in the same space from installationDate (orderNumber =
   *       sourceId). A REPLACED event on the old component and an INSTALLED event on the
   *       new one point at each other through relatedComponentId. Property does this in
   *       one transaction.
   *
   *       Give exactly one of modelId and modelName. A modelName is looked up within the
   *       old component's subtype; if it does not exist it is created there, which needs
   *       manufacturer, currentPrice, currentInstallPrice and modelWarrantyMonths.
   *
   *       Idempotent on (sourceId, componentId): a repeated request returns the stored
   *       replacement with 200 and alreadyApplied true.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [componentId, installationDate, sourceType, sourceId, actor]
   *             properties:
   *               componentId:
   *                 type: string
   *                 format: uuid
   *                 description: The component being replaced
   *               installationDate:
   *                 type: string
   *                 format: date
   *                 description: Deinstallation date of the old and installation date of the new component (YYYY-MM-DD)
   *               sourceType:
   *                 type: string
   *                 enum: [WORK_ORDER]
   *               sourceId:
   *                 type: string
   *                 maxLength: 100
   *                 description: Work order id
   *               actor:
   *                 type: string
   *                 maxLength: 255
   *               modelId:
   *                 type: string
   *                 format: uuid
   *                 description: Model of the new component. Give this or modelName.
   *               modelName:
   *                 type: string
   *                 description: Model of the new component by exact name. Give this or modelId.
   *               manufacturer:
   *                 type: string
   *                 description: Required if the model named by modelName does not exist
   *               currentPrice:
   *                 type: number
   *                 minimum: 0
   *                 description: Required if the model named by modelName does not exist
   *               currentInstallPrice:
   *                 type: number
   *                 minimum: 0
   *                 description: Required if the model named by modelName does not exist
   *               modelWarrantyMonths:
   *                 type: integer
   *                 minimum: 0
   *                 description: Required if the model named by modelName does not exist
   *               serialNumber:
   *                 type: string
   *                 nullable: true
   *                 description: Serial number of the new component. Empty or left out stores null.
   *     responses:
   *       201:
   *         description: Component replaced
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     component:
   *                       $ref: '#/components/schemas/Component'
   *                     installationId:
   *                       type: string
   *                       format: uuid
   *                     events:
   *                       type: object
   *                       properties:
   *                         replaced:
   *                           $ref: '#/components/schemas/ComponentEvent'
   *                         installed:
   *                           $ref: '#/components/schemas/ComponentEvent'
   *                     alreadyApplied:
   *                       type: boolean
   *       200:
   *         description: The replacement already existed and is returned unchanged (alreadyApplied true)
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     component:
   *                       $ref: '#/components/schemas/Component'
   *                     installationId:
   *                       type: string
   *                       format: uuid
   *                     events:
   *                       type: object
   *                       properties:
   *                         replaced:
   *                           $ref: '#/components/schemas/ComponentEvent'
   *                         installed:
   *                           $ref: '#/components/schemas/ComponentEvent'
   *                     alreadyApplied:
   *                       type: boolean
   *       400:
   *         description: |
   *           Invalid request, a new model without all its fields (missingFields lists
   *           them), a date before the active installation, or a model of another subtype.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   enum: [validation-error, missing-model-fields, date-before-installation, model-subtype-mismatch]
   *                 reason:
   *                   type: string
   *                 missingFields:
   *                   type: array
   *                   items:
   *                     type: string
   *       404:
   *         description: Component, model or active installation not found
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   enum: [component-not-found, model-not-found, no-active-installation]
   *                 reason:
   *                   type: string
   *       409:
   *         description: A renewal is already recorded on the component for this work order
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   enum: [conflicting-event]
   *                 reason:
   *                   type: string
   *       500:
   *         description: The model could not be created or the replacement failed
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   enum: [model-creation-failed, internal-error]
   *                 reason:
   *                   type: string
   *     security:
   *       - bearerAuth: []
   */
  router.post('/processes/replace-component', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const body = schemas.ReplaceComponentProcessRequestSchema.safeParse(
      ctx.request.body
    )

    if (!body.success) {
      ctx.status = 400
      ctx.body = {
        error: ReplaceComponentErrorCodes.ValidationError,
        reason: body.error.issues
          .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
          .join('; '),
        ...metadata,
      }
      return
    }

    try {
      const result = await replaceComponent(body.data)

      ctx.status = result.httpStatus
      if (result.processStatus === ProcessStatus.successful) {
        ctx.body = {
          content: schemas.ReplaceComponentProcessResponseSchema.parse(
            result.data
          ),
          ...metadata,
        }
      } else {
        ctx.body = {
          error: result.error,
          ...result.response,
          ...metadata,
        }
      }
    } catch (err: unknown) {
      logger.error({ err, metadata }, 'Replace component process error')
      ctx.status = 500
      ctx.body = {
        error: ReplaceComponentErrorCodes.InternalError,
        reason: 'Internal server error',
        ...metadata,
      }
    }
  })
}
