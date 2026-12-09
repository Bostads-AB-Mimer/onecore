import KoaRouter from '@koa/router'
import { Comment, CommentThreadId, leasing, schemas } from '@onecore/types'
import * as leasingAdapter from '../../adapters/leasing-adapter'
import { generateRouteMetadata, logger } from '@onecore/utilities'
import z from 'zod'

// The comments table stores the author name in a 50 character column.
const AUTHOR_NAME_MAX_LENGTH = 50

const NonBlankCommentSchema = z
  .string()
  .refine((comment) => comment.trim().length > 0, 'Comment must not be blank')

// Body sent by a personal (Keycloak) login. The author is taken from the
// login, so any author fields in the body are ignored.
const PersonalAddCommentBodySchema = z.object({
  comment: NonBlankCommentSchema,
  type: schemas.v1.CommentTypeSchema.default('COMMENT'),
})

const PersonalUpdateCommentBodySchema =
  leasing.v1.UpdateCommentRequestParamsSchema.extend({
    comment: NonBlankCommentSchema,
  })

type CommentUser = {
  id: string
  name?: string
  preferred_username?: string
  email?: string
}

/**
 * Builds the comment author from the signed-in Keycloak user: the id is the
 * user id and the name is the first non-empty of name, username, email and id,
 * cut to the column length.
 */
export const commentAuthorFromUser = (
  user: CommentUser
): { authorId: string; authorName: string } => {
  const authorName =
    [user.name, user.preferred_username, user.email, user.id].find(
      (candidate) => typeof candidate === 'string' && candidate.trim() !== ''
    ) ?? user.id

  return {
    authorId: user.id,
    authorName: authorName.slice(0, AUTHOR_NAME_MAX_LENGTH),
  }
}

// ctx.state.user is set by the auth middleware; 'keycloak' marks a personal
// login, 'legacy-jwt' the shared login used by the internal portal.
const isPersonalLogin = (ctx: KoaRouter.RouterContext): boolean =>
  ctx.state.user?.source === 'keycloak'

/**
 * Checks that the comment exists in the thread and was written by the
 * signed-in user. On failure the error response (404 comment-not-found,
 * 403 access-denied or 500 comment-thread-unavailable) is written to ctx and
 * false is returned; callers must return immediately.
 */
const isOwnComment = async (
  ctx: KoaRouter.RouterContext,
  threadId: CommentThreadId,
  commentId: number,
  metadata: ReturnType<typeof generateRouteMetadata>
): Promise<boolean> => {
  let comments: Comment[]
  try {
    const threadResult = await leasingAdapter.getCommentThread(threadId)
    if (!threadResult.ok) {
      ctx.status = 500
      ctx.body = { error: 'comment-thread-unavailable', ...metadata }
      return false
    }
    comments = threadResult.data.comments
  } catch (err: unknown) {
    logger.error(
      { error: err instanceof Error ? err.message : String(err) },
      'comments.isOwnComment: failed to read comment thread'
    )
    ctx.status = 500
    ctx.body = { error: 'comment-thread-unavailable', ...metadata }
    return false
  }

  const comment = comments.find((c) => c.id === commentId)
  if (!comment) {
    ctx.status = 404
    ctx.body = { error: 'comment-not-found', ...metadata }
    return false
  }

  if (comment.authorId !== ctx.state.user?.id) {
    ctx.status = 403
    ctx.body = { error: 'access-denied', ...metadata }
    return false
  }

  return true
}

export const routes = (router: KoaRouter) => {
  /**
   * @swagger
   * /comments/{targetType}/thread/{targetId}:
   *   get:
   *     summary: Get the comment thread for an object
   *     description: |
   *       Returns the comments of the thread, newest first. For a personal
   *       login each comment has isPinned for the signed-in user, and that
   *       user's pinned comments come first. Pins are personal.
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
   *     responses:
   *       200:
   *         description: The comment thread
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   description: The comment thread
   *       500:
   *         description: Internal server error
   *     security:
   *       - bearerAuth: []
   */
  router.get('(.*)/comments/:targetType/thread/:targetId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    const { targetType, targetId } = ctx.params
    const threadId = { targetType, targetId: Number(targetId) }

    // Pins are personal: only a personal login reads its own pins, and the
    // user id always comes from the login.
    const result = isPersonalLogin(ctx)
      ? await leasingAdapter.getCommentThread(threadId, ctx.state.user.id)
      : await leasingAdapter.getCommentThread(threadId)

    if (!result.ok) {
      ctx.status = 500
      ctx.body = { error: 'Unknown error', ...metadata }
      return
    }

    ctx.status = 200
    ctx.body = { content: result.data, ...metadata }
  })

  type AddCommentRequest = z.infer<
    typeof leasing.v1.AddCommentRequestParamsSchema
  >

  router.post('(.*)/comments/:targetType/thread/:targetId', async (ctx) => {
    const metadata = generateRouteMetadata(ctx)

    const { targetType, targetId } = ctx.params

    let comment: AddCommentRequest
    if (isPersonalLogin(ctx)) {
      const parseResult = PersonalAddCommentBodySchema.safeParse(
        ctx.request.body
      )
      if (!parseResult.success) {
        ctx.status = 400
        ctx.body = {
          error: 'invalid-request-body',
          detail: parseResult.error,
          ...metadata,
        }
        return
      }
      comment = {
        ...parseResult.data,
        ...commentAuthorFromUser(ctx.state.user),
      }
    } else {
      comment = <AddCommentRequest>ctx.request.body
    }

    const result = await leasingAdapter.addComment(
      { targetType, targetId: Number(targetId) },
      comment
    )

    if (!result.ok) {
      ctx.status = 500
      ctx.body = { error: 'Unknown error', ...metadata }
      return
    }

    ctx.status = 200
    ctx.body = { content: result.data, ...metadata }
  })

  router.delete(
    '(.*)/comments/:targetType/thread/:targetId/:commentId',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)

      const { targetType, targetId, commentId } = ctx.params
      const threadId = { targetType, targetId: Number(targetId) }

      if (
        isPersonalLogin(ctx) &&
        !(await isOwnComment(ctx, threadId, Number(commentId), metadata))
      ) {
        return
      }

      const result = await leasingAdapter.removeComment(
        threadId,
        Number(commentId)
      )

      if (!result.ok) {
        ctx.status = result.statusCode || 500
        ctx.body = { error: result.err, ...metadata }
        return
      }

      ctx.status = 200
      ctx.body = { content: null, ...metadata }
    }
  )

  /**
   * @swagger
   * /comments/{targetType}/thread/{targetId}/{commentId}:
   *   put:
   *     summary: Update a comment in a comment thread
   *     description: |
   *       Update the text and/or type of an existing comment in the comment
   *       thread identified by targetType/targetId and the comment id.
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
   *         description: The unique ID of the comment to update.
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
   *         description: The updated comment
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: object
   *                   description: The updated comment
   *       400:
   *         description: Invalid request body, or a blank comment from a personal login
   *       403:
   *         description: |
   *           access-denied: a personal login may only update comments it wrote
   *       404:
   *         description: comment-not-found, the comment was not found in the given thread
   *       500:
   *         description: |
   *           Internal server error, or comment-thread-unavailable when the
   *           thread could not be read to check the author
   *     security:
   *       - bearerAuth: []
   */
  router.put(
    '(.*)/comments/:targetType/thread/:targetId/:commentId',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)

      const { targetType, targetId, commentId } = ctx.params
      const threadId = { targetType, targetId: Number(targetId) }

      const bodySchema = isPersonalLogin(ctx)
        ? PersonalUpdateCommentBodySchema
        : leasing.v1.UpdateCommentRequestParamsSchema
      const parseResult = bodySchema.safeParse(ctx.request.body)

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

      if (
        isPersonalLogin(ctx) &&
        !(await isOwnComment(ctx, threadId, Number(commentId), metadata))
      ) {
        return
      }

      const result = await leasingAdapter.updateComment(
        threadId,
        Number(commentId),
        parseResult.data
      )

      if (!result.ok) {
        ctx.status = result.statusCode || 500
        ctx.body = { error: result.err, ...metadata }
        return
      }

      ctx.status = 200
      ctx.body = { content: result.data, ...metadata }
    }
  )

  /**
   * @swagger
   * /comments/{targetType}/thread/{targetId}/{commentId}/pin:
   *   put:
   *     summary: Pin a comment for the signed-in user
   *     description: |
   *       Pins a comment for the signed-in user only; pins are personal and
   *       any comment in the thread can be pinned. Pinning an already pinned
   *       comment succeeds. Requires a personal login.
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
   *     responses:
   *       200:
   *         description: The comment is pinned for the signed-in user
   *       403:
   *         description: personal-login-required, a shared login cannot pin
   *       404:
   *         description: comment-not-found, the comment is not in the given thread
   *       500:
   *         description: leasing-error, the pin could not be saved
   *     security:
   *       - bearerAuth: []
   */
  router.put(
    '(.*)/comments/:targetType/thread/:targetId/:commentId/pin',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)

      if (!isPersonalLogin(ctx)) {
        ctx.status = 403
        ctx.body = { error: 'personal-login-required', ...metadata }
        return
      }

      const { targetType, targetId, commentId } = ctx.params

      const result = await leasingAdapter.pinComment(
        { targetType, targetId: Number(targetId) },
        Number(commentId),
        ctx.state.user.id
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
   * /comments/{targetType}/thread/{targetId}/{commentId}/pin:
   *   delete:
   *     summary: Unpin a comment for the signed-in user
   *     description: |
   *       Removes the signed-in user's pin on a comment. Other users' pins
   *       are kept. Unpinning a comment that is not pinned succeeds.
   *       Requires a personal login.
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
   *     responses:
   *       200:
   *         description: The comment is not pinned for the signed-in user
   *       403:
   *         description: personal-login-required, a shared login cannot unpin
   *       500:
   *         description: leasing-error, the pin could not be removed
   *     security:
   *       - bearerAuth: []
   */
  router.delete(
    '(.*)/comments/:targetType/thread/:targetId/:commentId/pin',
    async (ctx) => {
      const metadata = generateRouteMetadata(ctx)

      if (!isPersonalLogin(ctx)) {
        ctx.status = 403
        ctx.body = { error: 'personal-login-required', ...metadata }
        return
      }

      const { targetType, targetId, commentId } = ctx.params

      const result = await leasingAdapter.unpinComment(
        { targetType, targetId: Number(targetId) },
        Number(commentId),
        ctx.state.user.id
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
