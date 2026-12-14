import KoaRouter from '@koa/router'
import { generateRouteMetadata, logger } from '@onecore/utilities'
import { property } from '@onecore/types'
import { parseRequest } from '../middleware/parse-request'
import { getActionsForComponents } from '../adapters/component-action-adapter'

/**
 * @swagger
 * tags:
 *   - name: Component Actions
 *     description: Actions (Byte, Reparation, ...) that can be picked for a component, from its type or subtype
 */
export const routes = (router: KoaRouter) => {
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
   *     tags: [Component Actions]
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
   */
  router.get(
    '(.*)/component-actions',
    parseRequest({ query: property.ComponentActionsQuerySchema }),
    async (ctx) => {
      const { componentIds } = ctx.request
        .parsedQuery as property.ComponentActionsQuery
      const metadata = generateRouteMetadata(ctx, ['componentIds'])

      try {
        const actions = await getActionsForComponents(componentIds)
        ctx.body = {
          content: property.ComponentActionsSchema.array().parse(actions),
          ...metadata,
        }
      } catch (err) {
        logger.error({ err }, 'componentActionRoutes.get')
        ctx.status = 500
        const errorMessage =
          err instanceof Error ? err.message : 'Unknown error'
        ctx.body = { error: errorMessage, ...metadata }
      }
    }
  )
}
