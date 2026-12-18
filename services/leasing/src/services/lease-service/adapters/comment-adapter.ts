import { Comment, CommentThread, CommentThreadId } from '@onecore/types'
import { logger } from '@onecore/utilities'
import { RequestError } from 'tedious'
import { AdapterResult, DbComment } from './types'
import { leasing } from '@onecore/types'
import z from 'zod'

import { db } from './db'

// SQL Server error numbers for a violated unique index (2601) or unique
// constraint (2627). On comment_pin that is the primary key
// (commentId, userId): the user has already pinned the comment.
const SQL_SERVER_DUPLICATE_KEY_ERROR_NUMBERS = [2601, 2627]

const isDuplicateKeyError = (err: unknown): boolean =>
  err instanceof RequestError &&
  err.number !== undefined &&
  SQL_SERVER_DUPLICATE_KEY_ERROR_NUMBERS.includes(err.number)

// IsPinned is 0/1 from a CASE expression; only selected when pinnedBy is set.
type DbCommentWithPin = DbComment & { IsPinned?: number }

/**
 * Reads a comment thread, newest first. With pinnedBy, each comment gets
 * isPinned for that user and that user's pinned comments come first.
 */
const getCommentThreadById = async (
  threadId: CommentThreadId,
  pinnedBy?: string,
  dbConnection = db
): Promise<CommentThread | undefined> => {
  try {
    const query = dbConnection
      .from('comment AS c')
      .select<Array<DbCommentWithPin>>(
        'c.id AS Id',
        'c.createdAt AS CreatedAt',
        'c.updatedAt AS UpdatedAt',
        'c.type AS Type',
        'c.authorId AS AuthorId',
        'c.authorName AS AuthorName',
        'c.comment AS Comment'
      )
      .where({
        'c.targetType': threadId.targetType,
        'c.targetId': threadId.targetId,
      })

    if (pinnedBy !== undefined) {
      query
        .leftJoin('comment_pin AS p', function () {
          this.on('p.commentId', '=', 'c.id').andOnVal(
            'p.userId',
            '=',
            pinnedBy
          )
        })
        .select(
          dbConnection.raw(
            'CASE WHEN p.commentId IS NULL THEN 0 ELSE 1 END AS IsPinned'
          )
        )
        .orderBy('IsPinned', 'desc')
    }

    const comments = await query.orderBy('c.createdAt', 'desc')

    return {
      id: threadId,
      comments: comments.map((c: DbCommentWithPin) => {
        return {
          id: c.Id,
          authorName: c.AuthorName,
          authorId: c.AuthorId,
          type: c.Type,
          comment: c.Comment,
          createdAt: c.CreatedAt,
          updatedAt: c.UpdatedAt ?? undefined,
          ...(pinnedBy !== undefined && { isPinned: c.IsPinned === 1 }),
        }
      }),
    }
  } catch (err: unknown) {
    logger.error({ err }, 'commentAdapter.getCommentThreadById')
    throw err
  }
}

/**
 * Pins a comment for one user. Pinning an already pinned comment succeeds.
 * The comment must belong to the thread, else comment-not-found.
 */
const pinComment = async (
  threadId: CommentThreadId,
  commentId: number,
  userId: string,
  dbConnection = db
): Promise<AdapterResult<void, 'comment-not-found' | 'database-error'>> => {
  try {
    // One statement: inserts only when the comment exists in this thread,
    // and OUTPUT tells whether a row was inserted.
    const inserted: Array<{ commentId: number }> = await dbConnection.raw(
      `INSERT INTO comment_pin (commentId, userId)
       OUTPUT inserted.commentId
       SELECT c.id, ?
       FROM comment AS c
       WHERE c.id = ? AND c.targetType = ? AND c.targetId = ?`,
      [userId, commentId, threadId.targetType, threadId.targetId]
    )

    if (inserted.length === 0) {
      return { ok: false, err: 'comment-not-found' }
    }

    return { ok: true, data: undefined }
  } catch (err: unknown) {
    if (isDuplicateKeyError(err)) {
      return { ok: true, data: undefined }
    }

    logger.error({ err }, 'commentAdapter.pinComment')
    return { ok: false, err: 'database-error' }
  }
}

/**
 * Removes one user's pin on a comment in the thread. Unpinning a comment
 * that is not pinned succeeds.
 */
const unpinComment = async (
  threadId: CommentThreadId,
  commentId: number,
  userId: string,
  dbConnection = db
): Promise<AdapterResult<void, 'database-error'>> => {
  try {
    await dbConnection
      .table('comment_pin')
      .where({ commentId, userId })
      .whereIn(
        'commentId',
        dbConnection.from('comment').select('id').where({
          targetType: threadId.targetType,
          targetId: threadId.targetId,
        })
      )
      .delete()

    return { ok: true, data: undefined }
  } catch (err: unknown) {
    logger.error({ err }, 'commentAdapter.unpinComment')
    return { ok: false, err: 'database-error' }
  }
}

type AddCommentRequest = z.infer<
  typeof leasing.v1.AddCommentRequestParamsSchema
>

const addComment = async (
  threadId: CommentThreadId,
  comment: AddCommentRequest,
  dbConnection = db
): Promise<Comment | undefined> => {
  const [inserted] = await dbConnection
    .table('comment')
    .insert({
      TargetType: threadId.targetType,
      TargetId: threadId.targetId,
      AuthorName: comment.authorName,
      AuthorId: comment.authorId,
      Type: comment.type,
      Comment: comment.comment,
    })
    .returning('*')

  return {
    id: inserted.id,
    authorName: inserted.authorName,
    authorId: inserted.authorId,
    type: inserted.type,
    comment: inserted.comment,
    createdAt: inserted.createdAt,
  }
}

const removeComment = async (
  threadId: CommentThreadId,
  commentId: number,
  dbConnection = db
): Promise<void | undefined> => {
  await dbConnection
    .table('comment')
    .where({
      Id: commentId,
      TargetType: threadId.targetType,
      TargetId: threadId.targetId,
    })
    .delete()

  return
}

type UpdateCommentRequest = z.infer<
  typeof leasing.v1.UpdateCommentRequestParamsSchema
>

const updateComment = async (
  threadId: CommentThreadId,
  commentId: number,
  comment: UpdateCommentRequest,
  dbConnection = db
): Promise<Comment | undefined> => {
  try {
    const [updated] = await dbConnection
      .table('comment')
      .where({
        Id: commentId,
        TargetType: threadId.targetType,
        TargetId: threadId.targetId,
      })
      .update({
        Type: comment.type,
        Comment: comment.comment,
        UpdatedAt: dbConnection.raw('SYSDATETIMEOFFSET()'),
      })
      .returning('*')

    if (!updated) {
      return undefined
    }

    return {
      id: updated.id,
      authorName: updated.authorName,
      authorId: updated.authorId,
      type: updated.type,
      comment: updated.comment,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt ?? undefined,
    }
  } catch (err) {
    logger.error({ err }, 'commentAdapter.updateComment')
    throw err
  }
}

export default {
  getCommentThreadById,
  addComment,
  removeComment,
  updateComment,
  pinComment,
  unpinComment,
}
