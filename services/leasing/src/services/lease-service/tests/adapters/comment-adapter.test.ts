import assert from 'node:assert'
import { Knex } from 'knex'
import { CommentThreadId } from '@onecore/types'

import commentAdapter from '../../adapters/comment-adapter'
import * as factory from '../factories'
import { CommentRow } from '../factories/comment-row'
import { withContext } from '../testUtils'

const LISTING_THREAD: CommentThreadId = { targetType: 'listing', targetId: 42 }

const insertComment = async (
  db: Knex.Transaction,
  row: CommentRow
): Promise<number> => {
  const [inserted] = await db('comment').insert(row).returning('id')
  return inserted.id
}

/** Inserts an old, a middle and a new note in listing/42; returns their ids. */
const insertThreeNotes = async (db: Knex.Transaction) => {
  const oldest = await insertComment(
    db,
    factory.commentRow.build({
      createdAt: new Date('2026-09-01T08:00:00.000Z'),
    })
  )
  const middle = await insertComment(
    db,
    factory.commentRow.build({
      createdAt: new Date('2026-09-02T08:00:00.000Z'),
    })
  )
  const newest = await insertComment(
    db,
    factory.commentRow.build({
      createdAt: new Date('2026-09-03T08:00:00.000Z'),
    })
  )
  return { oldest, middle, newest }
}

const countPins = async (db: Knex.Transaction, commentId: number) => {
  const [{ count }] = await db('comment_pin')
    .where({ commentId })
    .count<Array<{ count: number }>>({ count: '*' })
  return Number(count)
}

describe('comment-adapter', () => {
  describe(commentAdapter.getCommentThreadById, () => {
    it('lists the user’s pinned note first, then the rest newest first', () =>
      withContext(async (ctx) => {
        // Arrange
        const { oldest, middle, newest } = await insertThreeNotes(ctx.db)
        const pinResult = await commentAdapter.pinComment(
          LISTING_THREAD,
          oldest,
          'u-1',
          ctx.db
        )
        expect(pinResult.ok).toBe(true)

        // Act
        const thread = await commentAdapter.getCommentThreadById(
          LISTING_THREAD,
          'u-1',
          ctx.db
        )

        // Assert
        expect(
          thread?.comments.map(({ id, isPinned }) => ({ id, isPinned }))
        ).toEqual([
          { id: oldest, isPinned: true },
          { id: newest, isPinned: false },
          { id: middle, isPinned: false },
        ])
      }))

    it('does not show another user’s pin', () =>
      withContext(async (ctx) => {
        // Arrange
        const { oldest, middle, newest } = await insertThreeNotes(ctx.db)
        await commentAdapter.pinComment(LISTING_THREAD, oldest, 'u-1', ctx.db)

        // Act
        const thread = await commentAdapter.getCommentThreadById(
          LISTING_THREAD,
          'u-2',
          ctx.db
        )

        // Assert
        expect(
          thread?.comments.map(({ id, isPinned }) => ({ id, isPinned }))
        ).toEqual([
          { id: newest, isPinned: false },
          { id: middle, isPinned: false },
          { id: oldest, isPinned: false },
        ])
      }))

    it('lists the newer of two pinned notes first', () =>
      withContext(async (ctx) => {
        // Arrange
        const { oldest, middle, newest } = await insertThreeNotes(ctx.db)
        await commentAdapter.pinComment(LISTING_THREAD, oldest, 'u-1', ctx.db)
        await commentAdapter.pinComment(LISTING_THREAD, middle, 'u-1', ctx.db)

        // Act
        const thread = await commentAdapter.getCommentThreadById(
          LISTING_THREAD,
          'u-1',
          ctx.db
        )

        // Assert
        expect(
          thread?.comments.map(({ id, isPinned }) => ({ id, isPinned }))
        ).toEqual([
          { id: middle, isPinned: true },
          { id: oldest, isPinned: true },
          { id: newest, isPinned: false },
        ])
      }))

    it('guard: without pinnedBy lists notes newest first with no isPinned', () =>
      withContext(async (ctx) => {
        // Arrange
        const { oldest, middle, newest } = await insertThreeNotes(ctx.db)
        await commentAdapter.pinComment(LISTING_THREAD, oldest, 'u-1', ctx.db)

        // Act
        const thread = await commentAdapter.getCommentThreadById(
          LISTING_THREAD,
          undefined,
          ctx.db
        )

        // Assert
        assert(thread)
        expect(thread.comments.map(({ id }) => id)).toEqual([
          newest,
          middle,
          oldest,
        ])
        for (const comment of thread.comments) {
          expect(comment).not.toHaveProperty('isPinned')
        }
      }))
  })

  describe(commentAdapter.pinComment, () => {
    it('succeeds twice for the same user and note and stores one pin', () =>
      withContext(async (ctx) => {
        // Arrange
        const noteId = await insertComment(ctx.db, factory.commentRow.build())

        // Act
        const first = await commentAdapter.pinComment(
          LISTING_THREAD,
          noteId,
          'u-1',
          ctx.db
        )
        const second = await commentAdapter.pinComment(
          LISTING_THREAD,
          noteId,
          'u-1',
          ctx.db
        )

        // Assert
        expect(first).toEqual({ ok: true, data: undefined })
        expect(second).toEqual({ ok: true, data: undefined })
        expect(await countPins(ctx.db, noteId)).toBe(1)
      }))

    it('answers comment-not-found for a note in another thread', () =>
      withContext(async (ctx) => {
        // Arrange
        const otherThreadNoteId = await insertComment(
          ctx.db,
          factory.commentRow.build({ targetId: 43 })
        )

        // Act
        const result = await commentAdapter.pinComment(
          LISTING_THREAD,
          otherThreadNoteId,
          'u-1',
          ctx.db
        )

        // Assert
        expect(result).toEqual({ ok: false, err: 'comment-not-found' })
        expect(await countPins(ctx.db, otherThreadNoteId)).toBe(0)
      }))
  })

  describe(commentAdapter.unpinComment, () => {
    it('removes the user’s pin', () =>
      withContext(async (ctx) => {
        // Arrange
        const noteId = await insertComment(ctx.db, factory.commentRow.build())
        await commentAdapter.pinComment(LISTING_THREAD, noteId, 'u-1', ctx.db)

        // Act
        const result = await commentAdapter.unpinComment(
          LISTING_THREAD,
          noteId,
          'u-1',
          ctx.db
        )

        // Assert
        expect(result).toEqual({ ok: true, data: undefined })
        const thread = await commentAdapter.getCommentThreadById(
          LISTING_THREAD,
          'u-1',
          ctx.db
        )
        expect(thread?.comments).toEqual([
          expect.objectContaining({ id: noteId, isPinned: false }),
        ])
      }))
  })

  describe(commentAdapter.removeComment, () => {
    it('removes every user’s pin on the deleted note', () =>
      withContext(async (ctx) => {
        // Arrange
        const noteId = await insertComment(ctx.db, factory.commentRow.build())
        await commentAdapter.pinComment(LISTING_THREAD, noteId, 'u-1', ctx.db)
        await commentAdapter.pinComment(LISTING_THREAD, noteId, 'u-2', ctx.db)
        expect(await countPins(ctx.db, noteId)).toBe(2)

        // Act
        await commentAdapter.removeComment(LISTING_THREAD, noteId, ctx.db)

        // Assert
        expect(await countPins(ctx.db, noteId)).toBe(0)
      }))
  })
})
