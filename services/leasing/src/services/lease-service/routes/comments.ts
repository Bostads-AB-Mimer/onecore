import KoaRouter from '@koa/router'
import { generateRouteMetadata } from '@onecore/utilities'
import commentAdapter from '../adapters/comment-adapter'
import { leasing } from '@onecore/types'

export const routes = (router: KoaRouter) => {
  /**
   * @swagger
   * /comments/{targetType}/thread/{targetId}:
   *   get:
   *     summary: Get comment thread for an object
   *     description: |
   *       Fetch the entire comment thread for a specific object,
   *       identified by the logical threadId of targetType/targetId.
   *       All valid threadIds implicitly have a valid comment thread
   *       resource even if no comments exists, in which case an empty
   *       thread will be returned rather than 404 Not Found.
   *     tags: [Comment]
   *     parameters:
   *       - in: path
   *         name: targetType
   *         required: true
   *         schema:
   *           type: string
   *         description: |
   *           The object type that the comment thread belongs to.
   *       - in: path
   *         name: targetId
   *         required: true
   *         schema:
   *           type: number
   *         description: |
   *           The object id that the comment thread belongs to.
   *       - in: query
   *         name: pinnedBy
   *         required: false
   *         schema:
   *           type: string
   *         description: |
   *           A user id. When given, each comment gets isPinned for that
   *           user and that user's pinned comments are listed first.
   *           Without it the comments are newest first and have no isPinned.
   *     responses:
   *       200:
   *         description: Comment thread object
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 data:
   *                   type: object
   *                   description: The comment thread
   *       500:
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/comments/:targetType/thread/:targetId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const threadId = {
      targetType: ctx.params.targetType,
      targetId: Number(ctx.params.targetId),
    }

    const { pinnedBy } = ctx.query
    if (pinnedBy !== undefined && typeof pinnedBy !== 'string') {
      ctx.status = 400
      ctx.body = { error: 'invalid-pinned-by', ...metadata }
      return
    }

    const thread = await commentAdapter.getCommentThreadById(threadId, pinnedBy)
    if (thread == undefined) {
      ctx.status = 200
      ctx.body = { content: { id: threadId, comments: [] }, ...metadata }
      return
    }

    ctx.body = { content: thread, ...metadata }
  })

  /**
   * @swagger
   * /comments/{targetType}/thread/{targetId}:
   *   get:
   *     summary: Add a Comment to a CommentThread
   *     description: |
   *       Add a new comment to the comment thread for a specific object,
   *       identified by the logical threadId of targetType/targetId.
   *       All valid threadIds implicitly have a valid comment thread
   *       resource even if no comments exists, which means that adding
   *       a comment to a physically non-existing thread implicitly creates
   *       it.
   *     tags: [Comment]
   *     parameters:
   *       - in: path
   *         name: targetType
   *         required: true
   *         schema:
   *           type: string
   *         description: |
   *           The object type that the comment thread belongs to.
   *       - in: path
   *         name: targetId
   *         required: true
   *         schema:
   *           type: number
   *         description: |
   *           The object id that the comment thread belongs to.
   *     requestBody:
   *       required: true
   *       content:
   *          application/json:
   *             schema:
   *               type: object
   *     responses:
   *       201:
   *         description: The comment was successfully created
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 data:
   *                   type: object
   *                   description: The created comment
   *       500:
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.post('(.*)/comments/:targetType/thread/:targetId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)
    const threadId = {
      targetType: ctx.params.targetType,
      targetId: Number(ctx.params.targetId),
    }
    const parseResult = leasing.v1.AddCommentRequestParamsSchema.safeParse(
      ctx.request.body
    )

    if (!parseResult.success) {
      ctx.status = 400
      ctx.body = {
        error: 'Invalid request body',
        invalid: ctx.request.body,
        detail: parseResult.error,
        ...metadata,
      }
      return
    }

    const result = await commentAdapter.addComment(threadId, parseResult.data)

    ctx.status = 201
    ctx.body = { content: result, ...metadata }
  })

  /**
   * @swagger
   * /comments/{targetType}/thread/{targetId}/{commentId}:
   *   get:
   *     summary: Add a Comment to a CommentThread
   *     description: |
   *       Delete a comment from a comment thread.
   *     tags: [Comment]
   *     parameters:
   *       - in: path
   *         name: targetType
   *         required: true
   *         schema:
   *           type: string
   *         description: |
   *           The object type that the comment thread belongs to.
   *       - in: path
   *         name: targetId
   *         required: true
   *         schema:
   *           type: number
   *         description: |
   *           The object id that the comment thread belongs to.
   *       - in: path
   *         name: commentId
   *         required: true
   *         schema:
   *           type: number
   *         description: |
   *           The unique ID of the comment to delete.
   *     responses:
   *       201:
   *         description: The comment was successfully created
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 data:
   *                   type: object
   *                   description: The created comment
   *       500:
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.delete(
    '(.*)/comments/:targetType/thread/:targetId/:commentId',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)

      const { targetType, targetId, commentId } = ctx.params
      const threadId = { targetType, targetId: Number(targetId) }

      try {
        await commentAdapter.removeComment(threadId, Number(commentId))

        ctx.status = 200
        ctx.body = { content: null, ...metadata }
      } catch {
        ctx.status = 500
        ctx.body = { error: 'unknown', ...metadata }
      }
    }
  )

  /**
   * @swagger
   * /comments/{targetType}/thread/{targetId}/{commentId}:
   *   put:
   *     summary: Update a Comment in a CommentThread
   *     description: |
   *       Update the text and/or type of an existing comment in a comment
   *       thread, identified by the logical threadId of targetType/targetId
   *       together with the comment id.
   *     tags: [Comment]
   *     parameters:
   *       - in: path
   *         name: targetType
   *         required: true
   *         schema:
   *           type: string
   *         description: |
   *           The object type that the comment thread belongs to.
   *       - in: path
   *         name: targetId
   *         required: true
   *         schema:
   *           type: number
   *         description: |
   *           The object id that the comment thread belongs to.
   *       - in: path
   *         name: commentId
   *         required: true
   *         schema:
   *           type: number
   *         description: |
   *           The unique ID of the comment to update.
   *     requestBody:
   *       required: true
   *       content:
   *          application/json:
   *             schema:
   *               type: object
   *               required:
   *                 - type
   *                 - comment
   *               properties:
   *                 type:
   *                   type: string
   *                   enum: [COMMENT, WARNING, STOP]
   *                 comment:
   *                   type: string
   *     responses:
   *       200:
   *         description: The comment was successfully updated
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 data:
   *                   type: object
   *                   description: The updated comment
   *       400:
   *         description: Invalid request body
   *       404:
   *         description: The comment was not found in the given thread
   *       500:
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.put(
    '(.*)/comments/:targetType/thread/:targetId/:commentId',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)

      const { targetType, targetId, commentId } = ctx.params
      const threadId = { targetType, targetId: Number(targetId) }

      const parseResult = leasing.v1.UpdateCommentRequestParamsSchema.safeParse(
        ctx.request.body
      )

      if (!parseResult.success) {
        ctx.status = 400
        ctx.body = {
          error: 'Invalid request body',
          invalid: ctx.request.body,
          detail: parseResult.error,
          ...metadata,
        }
        return
      }

      const updated = await commentAdapter.updateComment(
        threadId,
        Number(commentId),
        parseResult.data
      )

      if (!updated) {
        ctx.status = 404
        ctx.body = { error: 'not-found', ...metadata }
        return
      }

      ctx.status = 200
      ctx.body = { content: updated, ...metadata }
    }
  )

  /**
   * @swagger
   * /comments/{targetType}/thread/{targetId}/{commentId}/pins/{userId}:
   *   put:
   *     summary: Pin a comment for a user
   *     description: |
   *       Pins a comment in a comment thread for one user. Pins are
   *       personal. Pinning an already pinned comment succeeds.
   *     tags: [Comment]
   *     parameters:
   *       - in: path
   *         name: targetType
   *         required: true
   *         schema:
   *           type: string
   *         description: The object type that the comment thread belongs to.
   *       - in: path
   *         name: targetId
   *         required: true
   *         schema:
   *           type: number
   *         description: The object id that the comment thread belongs to.
   *       - in: path
   *         name: commentId
   *         required: true
   *         schema:
   *           type: number
   *         description: The unique ID of the comment to pin.
   *       - in: path
   *         name: userId
   *         required: true
   *         schema:
   *           type: string
   *         description: The id of the user who pins the comment.
   *     responses:
   *       200:
   *         description: The comment is pinned for the user
   *       404:
   *         description: |
   *           comment-not-found - the comment is not in the given thread
   *       500:
   *         description: database-error
   *     security:
   *       - bearerAuth: []
   */
  router.put(
    '(.*)/comments/:targetType/thread/:targetId/:commentId/pins/:userId',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)

      const { targetType, targetId, commentId, userId } = ctx.params
      const threadId = { targetType, targetId: Number(targetId) }

      const result = await commentAdapter.pinComment(
        threadId,
        Number(commentId),
        userId
      )

      if (!result.ok) {
        ctx.status = result.err === 'comment-not-found' ? 404 : 500
        ctx.body = { error: result.err, ...metadata }
        return
      }

      ctx.status = 200
      ctx.body = { content: null, ...metadata }
    }
  )

  /**
   * @swagger
   * /comments/{targetType}/thread/{targetId}/{commentId}/pins/{userId}:
   *   delete:
   *     summary: Unpin a comment for a user
   *     description: |
   *       Removes one user's pin on a comment in a comment thread.
   *       Unpinning a comment that is not pinned succeeds.
   *     tags: [Comment]
   *     parameters:
   *       - in: path
   *         name: targetType
   *         required: true
   *         schema:
   *           type: string
   *         description: The object type that the comment thread belongs to.
   *       - in: path
   *         name: targetId
   *         required: true
   *         schema:
   *           type: number
   *         description: The object id that the comment thread belongs to.
   *       - in: path
   *         name: commentId
   *         required: true
   *         schema:
   *           type: number
   *         description: The unique ID of the comment to unpin.
   *       - in: path
   *         name: userId
   *         required: true
   *         schema:
   *           type: string
   *         description: The id of the user whose pin is removed.
   *     responses:
   *       200:
   *         description: The comment is not pinned for the user
   *       500:
   *         description: database-error
   *     security:
   *       - bearerAuth: []
   */
  router.delete(
    '(.*)/comments/:targetType/thread/:targetId/:commentId/pins/:userId',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)

      const { targetType, targetId, commentId, userId } = ctx.params
      const threadId = { targetType, targetId: Number(targetId) }

      const result = await commentAdapter.unpinComment(
        threadId,
        Number(commentId),
        userId
      )

      if (!result.ok) {
        ctx.status = 500
        ctx.body = { error: result.err, ...metadata }
        return
      }

      ctx.status = 200
      ctx.body = { content: null, ...metadata }
    }
  )
}
