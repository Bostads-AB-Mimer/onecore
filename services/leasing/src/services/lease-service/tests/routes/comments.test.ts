import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'
import { Comment } from '@onecore/types'

import { routes } from '../../routes/comments'
import commentAdapter from '../../adapters/comment-adapter'

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(bodyParser())
app.use(router.routes())

beforeEach(jest.restoreAllMocks)

const buildComment = (overrides: Partial<Comment> = {}): Comment => ({
  id: 45,
  type: 'COMMENT',
  authorName: 'Test Author',
  authorId: 'test-user',
  comment: 'Updated text',
  createdAt: new Date('2026-07-01T10:00:00Z'),
  updatedAt: new Date('2026-07-27T10:00:00Z'),
  ...overrides,
})

describe('comments routes', () => {
  describe('PUT /comments/:targetType/thread/:targetId/:commentId', () => {
    it('responds with 200 and the updated comment on success', async () => {
      const updated = buildComment({ type: 'WARNING' })
      const spy = jest
        .spyOn(commentAdapter, 'updateComment')
        .mockResolvedValueOnce(updated)

      const res = await request(app.callback())
        .put('/comments/parkingspace/thread/123/45')
        .send({ type: 'WARNING', comment: 'Updated text' })

      expect(res.status).toBe(200)
      expect(res.body.content.id).toBe(updated.id)
      expect(res.body.content.type).toBe('WARNING')
      expect(spy).toHaveBeenCalledWith(
        { targetType: 'parkingspace', targetId: 123 },
        45,
        { type: 'WARNING', comment: 'Updated text' }
      )
    })

    it('responds with 404 when no comment matched the thread', async () => {
      jest
        .spyOn(commentAdapter, 'updateComment')
        .mockResolvedValueOnce(undefined)

      const res = await request(app.callback())
        .put('/comments/parkingspace/thread/123/999')
        .send({ type: 'COMMENT', comment: 'Whatever' })

      expect(res.status).toBe(404)
      expect(res.body.error).toBe('not-found')
    })

    it('responds with 400 for an invalid comment type', async () => {
      const spy = jest.spyOn(commentAdapter, 'updateComment')

      const res = await request(app.callback())
        .put('/comments/parkingspace/thread/123/45')
        .send({ type: 'NOT_A_TYPE', comment: 'Updated text' })

      expect(res.status).toBe(400)
      expect(res.body.error).toBe('Invalid request body')
      expect(spy).not.toHaveBeenCalled()
    })

    it('responds with 400 when the comment text is missing', async () => {
      const spy = jest.spyOn(commentAdapter, 'updateComment')

      const res = await request(app.callback())
        .put('/comments/parkingspace/thread/123/45')
        .send({ type: 'COMMENT' })

      expect(res.status).toBe(400)
      expect(res.body.error).toBe('Invalid request body')
      expect(spy).not.toHaveBeenCalled()
    })
  })

  describe('GET /comments/:targetType/thread/:targetId', () => {
    it('reads the thread with the pins of the user in pinnedBy', async () => {
      // Arrange
      const spy = jest
        .spyOn(commentAdapter, 'getCommentThreadById')
        .mockResolvedValueOnce({
          id: { targetType: 'listing', targetId: 42 },
          comments: [buildComment()],
        })

      // Act
      const res = await request(app.callback()).get(
        '/comments/listing/thread/42?pinnedBy=u-1'
      )

      // Assert
      expect(res.status).toBe(200)
      expect(spy).toHaveBeenCalledWith(
        { targetType: 'listing', targetId: 42 },
        'u-1'
      )
    })
  })

  describe('PUT /comments/:targetType/thread/:targetId/:commentId/pins/:userId', () => {
    it('pins the note for the user and responds with 200', async () => {
      // Arrange
      const spy = jest
        .spyOn(commentAdapter, 'pinComment')
        .mockResolvedValueOnce({ ok: true, data: undefined })

      // Act
      const res = await request(app.callback()).put(
        '/comments/listing/thread/42/45/pins/u-1'
      )

      // Assert
      expect(res.status).toBe(200)
      expect(spy).toHaveBeenCalledWith(
        { targetType: 'listing', targetId: 42 },
        45,
        'u-1'
      )
    })

    it('responds with 404 comment-not-found when the note is not in the thread', async () => {
      // Arrange
      jest
        .spyOn(commentAdapter, 'pinComment')
        .mockResolvedValueOnce({ ok: false, err: 'comment-not-found' })

      // Act
      const res = await request(app.callback()).put(
        '/comments/listing/thread/42/999/pins/u-1'
      )

      // Assert
      expect(res.status).toBe(404)
      expect(res.body.error).toBe('comment-not-found')
    })
  })

  describe('DELETE /comments/:targetType/thread/:targetId/:commentId/pins/:userId', () => {
    it('unpins the note for the user and responds with 200', async () => {
      // Arrange
      const spy = jest
        .spyOn(commentAdapter, 'unpinComment')
        .mockResolvedValueOnce({ ok: true, data: undefined })
      const removeSpy = jest.spyOn(commentAdapter, 'removeComment')

      // Act
      const res = await request(app.callback()).delete(
        '/comments/listing/thread/42/45/pins/u-1'
      )

      // Assert
      expect(res.status).toBe(200)
      expect(spy).toHaveBeenCalledWith(
        { targetType: 'listing', targetId: 42 },
        45,
        'u-1'
      )
      expect(removeSpy).not.toHaveBeenCalled()
    })
  })
})
