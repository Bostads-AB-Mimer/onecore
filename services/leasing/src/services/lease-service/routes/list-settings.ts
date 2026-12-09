import KoaRouter from '@koa/router'
import { z } from 'zod'
import { generateRouteMetadata, logger } from '@onecore/utilities'

import listSettingsAdapter from '../adapters/list-settings-adapter'
import { parseRequestBody } from '../../../middlewares/parse-request-body'

// The company's fixed lists (Listor in property-tree) that have settings.
const KNOWN_LIST_IDS = ['securitas', 'student-apartments', 'student-parking']

const UpdateListSettingsRequestSchema = z.object({
  recipient: z.string().min(1),
  updatedBy: z.string().nullable(),
})

const knownListOnly: KoaRouter.Middleware = async (ctx, next) => {
  if (!KNOWN_LIST_IDS.includes(ctx.params.listId)) {
    ctx.status = 400
    ctx.body = { error: 'Unknown list', ...generateRouteMetadata(ctx) }
    return
  }
  return next()
}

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
   *           enum: [securitas]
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
   *         description: Unknown list.
   *       404:
   *         description: The list has no settings yet.
   *       500:
   *         description: Internal server error.
   */
  router.get('(.*)/lists/:listId/settings', knownListOnly, async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const { listId } = ctx.params

    try {
      const settings = await listSettingsAdapter.get(listId)

      if (!settings) {
        ctx.status = 404
        ctx.body = { error: 'List has no settings', ...metadata }
        return
      }

      ctx.body = { content: settings, ...metadata }
    } catch (err) {
      logger.error({ err, listId }, 'Error getting list settings')
      ctx.status = 500
      ctx.body = { error: 'Failed to get list settings', ...metadata }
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
   *           enum: [securitas]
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
   *         description: Unknown list or invalid body.
   *       500:
   *         description: Internal server error.
   */
  router.put(
    '(.*)/lists/:listId/settings',
    knownListOnly,
    parseRequestBody(UpdateListSettingsRequestSchema),
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)
      const { listId } = ctx.params
      const { recipient, updatedBy } = ctx.request.body as z.infer<
        typeof UpdateListSettingsRequestSchema
      >

      try {
        const settings = await listSettingsAdapter.upsert({
          listId,
          recipient,
          updatedBy,
        })

        ctx.body = { content: settings, ...metadata }
      } catch (err) {
        logger.error({ err, listId }, 'Error saving list settings')
        ctx.status = 500
        ctx.body = { error: 'Failed to save list settings', ...metadata }
      }
    }
  )
}
