import KoaRouter from '@koa/router'
import { generateRouteMetadata, logger } from '@onecore/utilities'
import {
  property,
  ReplaceComponentErrorCodes,
  replaceComponentErrorStatus,
} from '@onecore/types'
import { parseRequest } from '../middleware/parse-request'
import { z } from 'zod'
import {
  ComponentEventSchema,
  ComponentEventsBySourceQuerySchema,
  ComponentSchema,
} from '../types/component'
import {
  componentExists,
  findRepeatedComponentEvent,
  createComponentEvent,
  getComponentEvents,
  getComponentEventsBySource,
  renewComponent,
  RenewComponentError,
  replaceComponent,
} from '../adapters/component-adapter'
import { prismaErrorCode } from '../utils/prisma-errors'

/**
 * @swagger
 * tags:
 *   - name: Component Events
 *     description: History of what happened to a component (installed, repaired, replaced, inspected, ...)
 */
export const routes = (router: KoaRouter) => {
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
   *     tags: [Component Events]
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *         description: Component instance ID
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
   */
  router.post(
    '(.*)/components/:id/events',
    parseRequest({ body: property.CreateComponentEventSchema }),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)

      const idResult = z.string().uuid().safeParse(ctx.params.id)
      if (!idResult.success) {
        ctx.status = 400
        ctx.body = { error: 'Invalid UUID format', ...metadata }
        return
      }
      const id = idResult.data
      // parseRequest has already validated the body against this schema
      const body = ctx.request.parsedBody as property.CreateComponentEvent

      try {
        if (!(await componentExists(id))) {
          ctx.status = 404
          ctx.body = { error: 'Component not found', ...metadata }
          return
        }

        // A retry gets the stored event back before anything else is
        // validated, so it still succeeds if the related component is gone
        const repeated = await findRepeatedComponentEvent(id, body)
        if (repeated) {
          ctx.status = 200
          ctx.body = {
            content: ComponentEventSchema.parse(repeated),
            ...metadata,
          }
          return
        }

        if (body.relatedComponentId) {
          if (body.relatedComponentId.toLowerCase() === id.toLowerCase()) {
            ctx.status = 400
            ctx.body = {
              error: 'relatedComponentId cannot be the component itself',
              ...metadata,
            }
            return
          }
          if (!(await componentExists(body.relatedComponentId))) {
            ctx.status = 400
            ctx.body = {
              error: 'Invalid relatedComponentId: component does not exist',
              ...metadata,
            }
            return
          }
        }

        const { created, event } = await createComponentEvent(id, body)
        ctx.status = created ? 201 : 200
        ctx.body = {
          content: ComponentEventSchema.parse(event),
          ...metadata,
        }
      } catch (err) {
        // The component was deleted between the check and the insert
        if (prismaErrorCode(err) === 'P2003') {
          ctx.status = 404
          ctx.body = { error: 'Component not found', ...metadata }
          return
        }
        logger.error({ err }, 'componentEventRoutes.create')
        ctx.status = 500
        const errorMessage =
          err instanceof Error ? err.message : 'Unknown error'
        ctx.body = { error: errorMessage, ...metadata }
      }
    }
  )

  const renewalErrors: Record<RenewComponentError, string> = {
    'no-active-installation':
      'no-active-installation: the component has no active installation',
    'date-before-installation':
      'date-before-installation: occurredAt is before the active installation date',
    'subtype-other-type':
      'subtype-other-type: subtypeId belongs to another component type',
    [ReplaceComponentErrorCodes.ConflictingEvent]:
      'conflicting-event: a replacement is already recorded on the component for this work order',
  }

  const renewalErrorStatus: Record<RenewComponentError, 400 | 409> = {
    'no-active-installation': 400,
    'date-before-installation': 400,
    'subtype-other-type': 400,
    [ReplaceComponentErrorCodes.ConflictingEvent]: 409,
  }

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
   *     tags: [Component Events]
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *         description: Component instance ID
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
   *                   required: [event, installationId]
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
   *                   required: [event, installationId]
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
   *                 error:
   *                   type: string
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
   */
  router.post(
    '(.*)/components/:id/renewals',
    parseRequest({ body: property.RenewComponentRequestSchema }),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)

      const idResult = z.string().uuid().safeParse(ctx.params.id)
      if (!idResult.success) {
        ctx.status = 400
        ctx.body = { error: 'Invalid UUID format', ...metadata }
        return
      }
      const id = idResult.data
      // parseRequest has already validated the body against this schema
      const body = ctx.request.parsedBody as property.RenewComponentRequest

      try {
        if (!(await componentExists(id))) {
          ctx.status = 404
          ctx.body = { error: 'Component not found', ...metadata }
          return
        }

        const result = await renewComponent(id, body)
        if ('error' in result) {
          ctx.status = renewalErrorStatus[result.error]
          ctx.body = { error: renewalErrors[result.error], ...metadata }
          return
        }

        ctx.status = result.created ? 201 : 200
        ctx.body = {
          content: property.RenewComponentResponseSchema.parse({
            event: result.event,
            installationId: result.installationId,
          }),
          ...metadata,
        }
      } catch (err) {
        if (prismaErrorCode(err) === 'P2003') {
          ctx.status = 404
          ctx.body = { error: 'Component not found', ...metadata }
          return
        }
        logger.error({ err }, 'componentEventRoutes.renew')
        ctx.status = 500
        const errorMessage =
          err instanceof Error ? err.message : 'Unknown error'
        ctx.body = { error: errorMessage, ...metadata }
      }
    }
  )

  const replacementReasons: Record<ReplaceComponentErrorCodes, string> = {
    [ReplaceComponentErrorCodes.ValidationError]: 'The request is invalid',
    [ReplaceComponentErrorCodes.MissingModelFields]:
      'The new model is missing required fields',
    [ReplaceComponentErrorCodes.DateBeforeInstallation]:
      'installationDate is before the active installation date',
    [ReplaceComponentErrorCodes.ModelSubtypeMismatch]:
      'The model belongs to another subtype than the component',
    [ReplaceComponentErrorCodes.ComponentNotFound]: 'Component not found',
    [ReplaceComponentErrorCodes.NoActiveInstallation]:
      'The component has no active installation',
    [ReplaceComponentErrorCodes.ModelNotFound]: 'Model not found',
    [ReplaceComponentErrorCodes.ConflictingEvent]:
      'A renewal is already recorded on the component for this work order',
    [ReplaceComponentErrorCodes.ModelCreationFailed]:
      'The new model could not be created',
    [ReplaceComponentErrorCodes.InternalError]: 'Internal server error',
  }

  const replacementError = (code: ReplaceComponentErrorCodes) => ({
    status: replaceComponentErrorStatus[code],
    body: { error: code, reason: replacementReasons[code] },
  })

  /**
   * @swagger
   * /components/{id}/replacements:
   *   post:
   *     summary: Replace a component with a new one (a component marked Utbytt)
   *     description: |
   *       In one transaction: closes the old component's active installation on
   *       installationDate, creates a new component of the same subtype with the given
   *       model (warranty and prices from the model, lifespan and depreciation price
   *       from the subtype), installs it in the same space from installationDate
   *       (orderNumber = sourceId, cost = the model's install price) and records a
   *       REPLACED event on the old component and an INSTALLED event on the new one,
   *       each pointing at the other through relatedComponentId.
   *       Idempotent on (sourceType, sourceId, componentId): a repeated request returns
   *       the stored replacement with 200 and alreadyApplied true.
   *     tags: [Component Events]
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *         description: ID of the component being replaced
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [installationDate, sourceType, sourceId, actor, modelId]
   *             properties:
   *               installationDate:
   *                 type: string
   *                 format: date
   *               sourceType:
   *                 type: string
   *                 enum: [WORK_ORDER]
   *               sourceId:
   *                 type: string
   *                 minLength: 1
   *                 maxLength: 100
   *               actor:
   *                 type: string
   *                 minLength: 1
   *                 maxLength: 255
   *               modelId:
   *                 type: string
   *                 format: uuid
   *               serialNumber:
   *                 type: string
   *                 nullable: true
   *                 description: Empty or left out stores null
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
   *                   required: [component, installationId, events, alreadyApplied]
   *                   properties:
   *                     component:
   *                       $ref: '#/components/schemas/Component'
   *                     installationId:
   *                       type: string
   *                       format: uuid
   *                     events:
   *                       type: object
   *                       required: [replaced, installed]
   *                       properties:
   *                         replaced:
   *                           $ref: '#/components/schemas/ComponentEvent'
   *                         installed:
   *                           $ref: '#/components/schemas/ComponentEvent'
   *                     alreadyApplied:
   *                       type: boolean
   *       200:
   *         description: The replacement already existed and is returned unchanged
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   required: [component, installationId, events, alreadyApplied]
   *                   properties:
   *                     component:
   *                       $ref: '#/components/schemas/Component'
   *                     installationId:
   *                       type: string
   *                       format: uuid
   *                     events:
   *                       type: object
   *                       required: [replaced, installed]
   *                       properties:
   *                         replaced:
   *                           $ref: '#/components/schemas/ComponentEvent'
   *                         installed:
   *                           $ref: '#/components/schemas/ComponentEvent'
   *                     alreadyApplied:
   *                       type: boolean
   *       400:
   *         description: Invalid request, date before the active installation, or a model of another subtype
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   enum: [validation-error, date-before-installation, model-subtype-mismatch]
   *                 reason:
   *                   type: string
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
   *         description: Internal server error
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 error:
   *                   type: string
   *                   enum: [internal-error]
   *                 reason:
   *                   type: string
   */
  router.post(
    '(.*)/components/:id/replacements',
    parseRequest({ body: property.ReplaceComponentRequestSchema }),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)

      const idResult = z.string().uuid().safeParse(ctx.params.id)
      if (!idResult.success) {
        const { status, body } = replacementError(
          ReplaceComponentErrorCodes.ValidationError
        )
        ctx.status = status
        ctx.body = { ...body, reason: 'Invalid UUID format', ...metadata }
        return
      }
      const id = idResult.data
      // parseRequest has already validated the body against this schema
      const body = ctx.request.parsedBody as property.ReplaceComponentRequest

      const refuse = (code: ReplaceComponentErrorCodes) => {
        const refusal = replacementError(code)
        ctx.status = refusal.status
        ctx.body = { ...refusal.body, ...metadata }
      }

      try {
        if (!(await componentExists(id))) {
          refuse(ReplaceComponentErrorCodes.ComponentNotFound)
          return
        }

        const result = await replaceComponent(id, body)
        if ('error' in result) {
          refuse(result.error)
          return
        }

        ctx.status = result.alreadyApplied ? 200 : 201
        ctx.body = {
          content: property.ReplaceComponentResponseSchema.parse({
            component: ComponentSchema.parse(result.component),
            installationId: result.installationId,
            events: { replaced: result.replaced, installed: result.installed },
            alreadyApplied: result.alreadyApplied,
          }),
          ...metadata,
        }
      } catch (err: unknown) {
        // The component was deleted between the check and the insert
        if (prismaErrorCode(err) === 'P2003') {
          refuse(ReplaceComponentErrorCodes.ComponentNotFound)
          return
        }
        logger.error({ err }, 'componentEventRoutes.replace')
        refuse(ReplaceComponentErrorCodes.InternalError)
      }
    }
  )

  /**
   * @swagger
   * /components/{id}/events:
   *   get:
   *     summary: List a component's events
   *     description: All events recorded on the component, newest first.
   *     tags: [Component Events]
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *         description: Component instance ID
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
   */
  router.get('(.*)/components/:id/events', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    const idResult = z.string().uuid().safeParse(ctx.params.id)
    if (!idResult.success) {
      ctx.status = 400
      ctx.body = { error: 'Invalid UUID format', ...metadata }
      return
    }
    const id = idResult.data

    try {
      const events = await getComponentEvents(id)
      // Only an empty history needs telling apart from an unknown component
      if (events.length === 0 && !(await componentExists(id))) {
        ctx.status = 404
        ctx.body = { error: 'Component not found', ...metadata }
        return
      }

      ctx.body = {
        content: ComponentEventSchema.array().parse(events),
        ...metadata,
      }
    } catch (err) {
      logger.error({ err }, 'componentEventRoutes.getByComponent')
      ctx.status = 500
      const errorMessage = err instanceof Error ? err.message : 'Unknown error'
      ctx.body = { error: errorMessage, ...metadata }
    }
  })

  /**
   * @swagger
   * /component-events:
   *   get:
   *     summary: List the component events of one work order or inspection
   *     description: All events with the given source, newest first. An unknown source gives an empty list.
   *     tags: [Component Events]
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
   */
  router.get(
    '(.*)/component-events',
    parseRequest({ query: ComponentEventsBySourceQuerySchema }),
    async (ctx) => {
      // parseRequest has already validated the query against this schema
      const { sourceType, sourceId } = ctx.request
        .parsedQuery as property.ComponentEventsBySourceQuery
      const metadata = generateRouteMetadata(ctx, ['sourceType', 'sourceId'])

      try {
        const events = await getComponentEventsBySource(sourceType, sourceId)
        ctx.body = {
          content: ComponentEventSchema.array().parse(events),
          ...metadata,
        }
      } catch (err) {
        logger.error({ err }, 'componentEventRoutes.getBySource')
        ctx.status = 500
        const errorMessage =
          err instanceof Error ? err.message : 'Unknown error'
        ctx.body = { error: errorMessage, ...metadata }
      }
    }
  )
}
