import KoaRouter from '@koa/router'
import { leasing } from '@onecore/types'
import { generateRouteMetadata } from '@onecore/utilities'

import listSettingsAdapter, {
  ListSettings,
  ListSettingsLogEntry,
} from '../adapters/list-settings-adapter'
import { parseRequestBody } from '../../../middlewares/parse-request-body'

// The company's fixed lists (Listor in property-tree) that have settings.
const KNOWN_LIST_IDS = ['securitas', 'student-apartments', 'student-parking']

const knownListOnly: KoaRouter.Middleware = async (ctx, next) => {
  if (!KNOWN_LIST_IDS.includes(ctx.params.listId)) {
    ctx.status = 400
    ctx.body = {
      error: 'Unknown list',
      reason: 'unknown-list' satisfies leasing.ListSettingsErrorCode,
      ...generateRouteMetadata(ctx),
    }
    return
  }
  return next()
}

const toResponse = (settings: ListSettings): leasing.ListSettings => ({
  ...settings,
  updatedAt: settings.updatedAt.toISOString(),
})

const toLogResponse = (
  entry: ListSettingsLogEntry
): leasing.ListSettingsLogEntry => ({
  ...entry,
  changedAt: entry.changedAt.toISOString(),
})

/**
 * @swagger
 * tags:
 *   - name: ListSettings
 *     description: Settings for the company's fixed lists, such as who a list is sent to.
 */
export const routes = (router: KoaRouter) => {
  /**
   * @swagger
   * /lists/{listId}/settings:
   *   get:
   *     summary: Get a list's settings
   *     description: Who the list is sent to, and who changed that last and when.
   *     tags: [ListSettings]
   *     parameters:
   *       - in: path
   *         name: listId
   *         required: true
   *         schema:
   *           type: string
   *           enum: [securitas, student-apartments, student-parking]
   *     responses:
   *       200:
   *         description: The list's settings.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   properties:
   *                     listId:
   *                       type: string
   *                     recipient:
   *                       type: string
   *                     updatedBy:
   *                       type: string
   *                       nullable: true
   *                     updatedAt:
   *                       type: string
   *                       format: date-time
   *       400:
   *         description: Unknown list (reason unknown-list).
   *       404:
   *         description: The list has no settings yet (reason list-settings-not-found).
   *       500:
   *         description: The settings could not be read (reason get-list-settings-failed).
   */
  router.get('(.*)/lists/:listId/settings', knownListOnly, async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { listId } = ctx.params

    try {
      const settings = await listSettingsAdapter.get(listId)

      if (!settings) {
        ctx.status = 404
        ctx.body = {
          error: 'List has no settings',
          reason:
            'list-settings-not-found' satisfies leasing.ListSettingsErrorCode,
          ...metadata,
        }
        return
      }

      ctx.body = { content: toResponse(settings), ...metadata }
    } catch {
      // The adapter has logged the error.
      ctx.status = 500
      ctx.body = {
        error: 'Failed to get list settings',
        reason:
          'get-list-settings-failed' satisfies leasing.ListSettingsErrorCode,
        ...metadata,
      }
    }
  })

  /**
   * @swagger
   * /lists/{listId}/settings:
   *   put:
   *     summary: Save a list's settings
   *     description: Creates the list's settings, or replaces them if it already has some.
   *     tags: [ListSettings]
   *     parameters:
   *       - in: path
   *         name: listId
   *         required: true
   *         schema:
   *           type: string
   *           enum: [securitas, student-apartments, student-parking]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [recipient, updatedBy]
   *             properties:
   *               recipient:
   *                 type: string
   *               updatedBy:
   *                 type: string
   *                 nullable: true
   *     responses:
   *       200:
   *         description: The saved settings.
   *       400:
   *         description: Unknown list (reason unknown-list) or invalid body.
   *       500:
   *         description: The settings could not be saved (reason save-list-settings-failed).
   */
  router.put(
    '(.*)/lists/:listId/settings',
    knownListOnly,
    parseRequestBody(leasing.UpdateListSettingsRequestSchema),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const { listId } = ctx.params
      // parseRequestBody has checked the body against the schema.
      const { recipient, updatedBy } = ctx.request
        .body as leasing.UpdateListSettingsRequest

      try {
        const settings = await listSettingsAdapter.upsert({
          listId,
          recipient,
          updatedBy,
        })

        ctx.body = { content: toResponse(settings), ...metadata }
      } catch {
        // The adapter has logged the error.
        ctx.status = 500
        ctx.body = {
          error: 'Failed to save list settings',
          reason:
            'save-list-settings-failed' satisfies leasing.ListSettingsErrorCode,
          ...metadata,
        }
      }
    }
  )
  /**
   * @swagger
   * /lists/{listId}/settings/log:
   *   get:
   *     summary: Get a list's log
   *     description: Every change of who the list is sent to, and every time it was sent, newest first.
   *     tags: [ListSettings]
   *     parameters:
   *       - in: path
   *         name: listId
   *         required: true
   *         schema:
   *           type: string
   *           enum: [securitas, student-apartments, student-parking]
   *     responses:
   *       200:
   *         description: The log entries, an empty array if there are none.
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
   *                       event:
   *                         type: string
   *                         enum: [recipient-changed, sent]
   *                       previousRecipient:
   *                         type: string
   *                         nullable: true
   *                       recipient:
   *                         type: string
   *                       rowCount:
   *                         type: integer
   *                         nullable: true
   *                       changedBy:
   *                         type: string
   *                         nullable: true
   *                       changedAt:
   *                         type: string
   *                         format: date-time
   *       400:
   *         description: Unknown list (reason unknown-list).
   *       500:
   *         description: The log could not be read (reason get-list-settings-log-failed).
   */
  router.get('(.*)/lists/:listId/settings/log', knownListOnly, async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    try {
      const log = await listSettingsAdapter.getLog(ctx.params.listId)
      ctx.body = { content: log.map(toLogResponse), ...metadata }
    } catch {
      // The adapter has logged the error.
      ctx.status = 500
      ctx.body = {
        error: 'Failed to get list settings log',
        reason:
          'get-list-settings-log-failed' satisfies leasing.ListSettingsErrorCode,
        ...metadata,
      }
    }
  })

  /**
   * @swagger
   * /lists/{listId}/settings/log/sent:
   *   post:
   *     summary: Log that a list was sent
   *     description: Adds a sent entry to the list's log. Core calls this after the e-mail has gone out.
   *     tags: [ListSettings]
   *     parameters:
   *       - in: path
   *         name: listId
   *         required: true
   *         schema:
   *           type: string
   *           enum: [securitas, student-apartments, student-parking]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [recipient, rowCount, sentBy]
   *             properties:
   *               recipient:
   *                 type: string
   *               rowCount:
   *                 type: integer
   *                 minimum: 0
   *               sentBy:
   *                 type: string
   *                 nullable: true
   *     responses:
   *       201:
   *         description: The send was logged.
   *       400:
   *         description: Unknown list (reason unknown-list) or invalid body.
   *       500:
   *         description: The send could not be logged (reason log-list-sent-failed).
   */
  router.post(
    '(.*)/lists/:listId/settings/log/sent',
    knownListOnly,
    parseRequestBody(leasing.LogListSentRequestSchema),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      // parseRequestBody has checked the body against the schema.
      const { recipient, rowCount, sentBy } = ctx.request
        .body as leasing.LogListSentRequest

      try {
        await listSettingsAdapter.logSent({
          listId: ctx.params.listId,
          recipient,
          rowCount,
          sentBy,
        })

        ctx.status = 201
        ctx.body = { content: null, ...metadata }
      } catch {
        // The adapter has logged the error.
        ctx.status = 500
        ctx.body = {
          error: 'Failed to log the sent list',
          reason:
            'log-list-sent-failed' satisfies leasing.ListSettingsErrorCode,
          ...metadata,
        }
      }
    }
  )
}
