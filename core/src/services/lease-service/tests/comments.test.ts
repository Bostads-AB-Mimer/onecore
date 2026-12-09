import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'
import { Comment, CommentThread } from '@onecore/types'

import { routes } from '../index'
import * as leasingAdapter from '../../../adapters/leasing-adapter'

type TestUser =
  | {
      id: string
      name?: string
      preferred_username?: string
      email?: string
      source: 'keycloak'
    }
  | { id: string; username: string; source: 'legacy-jwt' }

const KEYCLOAK_USER: TestUser = {
  id: 'u-1',
  name: 'Anna Uthyrare',
  preferred_username: 'annau',
  email: 'anna@mimer.se',
  source: 'keycloak',
}

const LEGACY_USER: TestUser = {
  id: 'legacy-sub',
  username: 'parkingofficer',
  source: 'legacy-jwt',
}

let mockUser: TestUser = KEYCLOAK_USER

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(bodyParser())
app.use((ctx, next) => {
  ctx.state.user = mockUser
  return next()
})
app.use(router.routes())

const buildComment = (overrides: Partial<Comment> = {}): Comment => ({
  id: 1,
  type: 'COMMENT',
  authorId: 'u-1',
  authorName: 'Anna Uthyrare',
  comment: 'Ringde Eva',
  createdAt: new Date('2026-09-29T13:55:00.000Z'),
  ...overrides,
})

const buildThread = (comments: Comment[]): CommentThread => ({
  id: { targetType: 'listing', targetId: 42 },
  comments,
})

beforeEach(() => {
  jest.resetAllMocks()
  mockUser = KEYCLOAK_USER
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('POST /comments/:targetType/thread/:targetId', () => {
  it('takes the author from the Keycloak login, not from the request body', async () => {
    // Arrange
    const addSpy = jest
      .spyOn(leasingAdapter, 'addComment')
      .mockResolvedValueOnce({ ok: true, data: buildComment() })

    // Act
    const res = await request(app.callback())
      .post('/comments/listing/thread/42')
      .send({ comment: 'Ringde Eva', authorId: 'x', authorName: 'Mallory' })

    // Assert
    expect(res.status).toBe(200)
    expect(addSpy).toHaveBeenCalledWith(
      { targetType: 'listing', targetId: 42 },
      {
        comment: 'Ringde Eva',
        authorId: 'u-1',
        authorName: 'Anna Uthyrare',
        type: 'COMMENT',
      }
    )
  })

  it('cuts a long Keycloak name to the first 50 characters', async () => {
    // Arrange
    const longName = 'A'.repeat(50) + 'B'.repeat(10)
    mockUser = { ...KEYCLOAK_USER, name: longName }
    const addSpy = jest
      .spyOn(leasingAdapter, 'addComment')
      .mockResolvedValueOnce({ ok: true, data: buildComment() })

    // Act
    await request(app.callback())
      .post('/comments/listing/thread/42')
      .send({ comment: 'Ringde Eva' })

    // Assert
    expect(addSpy).toHaveBeenCalledWith(
      { targetType: 'listing', targetId: 42 },
      expect.objectContaining({ authorName: 'A'.repeat(50) })
    )
  })

  it('refuses a blank comment from a Keycloak user with 400', async () => {
    // Arrange
    const addSpy = jest.spyOn(leasingAdapter, 'addComment')

    // Act
    const res = await request(app.callback())
      .post('/comments/listing/thread/42')
      .send({ comment: '   ' })

    // Assert
    expect(res.status).toBe(400)
    expect(addSpy).not.toHaveBeenCalled()
  })

  it('guard: passes a legacy-jwt body through unchanged', async () => {
    // Arrange
    mockUser = LEGACY_USER
    const body = {
      type: 'COMMENT',
      comment: 'Parkering ok',
      authorId: 'parkingofficer',
      authorName: 'Per Parkering',
    }
    const addSpy = jest
      .spyOn(leasingAdapter, 'addComment')
      .mockResolvedValueOnce({ ok: true, data: buildComment() })

    // Act
    const res = await request(app.callback())
      .post('/comments/parking/thread/7')
      .send(body)

    // Assert
    expect(res.status).toBe(200)
    expect(addSpy).toHaveBeenCalledWith(
      { targetType: 'parking', targetId: 7 },
      body
    )
  })
})

describe('PUT /comments/:targetType/thread/:targetId/:commentId', () => {
  it('refuses a blank comment from a Keycloak user with 400', async () => {
    // Arrange
    jest
      .spyOn(leasingAdapter, 'getCommentThread')
      .mockResolvedValue({ ok: true, data: buildThread([buildComment()]) })
    const updateSpy = jest.spyOn(leasingAdapter, 'updateComment')

    // Act
    const res = await request(app.callback())
      .put('/comments/listing/thread/42/1')
      .send({ type: 'COMMENT', comment: '   ' })

    // Assert
    expect(res.status).toBe(400)
    expect(updateSpy).not.toHaveBeenCalled()
  })

  it("refuses to update another author's note with 403 access-denied", async () => {
    // Arrange
    const threadSpy = jest.spyOn(leasingAdapter, 'getCommentThread')
    threadSpy.mockResolvedValueOnce({
      ok: true,
      data: buildThread([buildComment({ id: 1, authorId: 'u-2' })]),
    })
    const updateSpy = jest.spyOn(leasingAdapter, 'updateComment')

    // Act
    const res = await request(app.callback())
      .put('/comments/listing/thread/42/1')
      .send({ type: 'COMMENT', comment: 'Ny text' })

    // Assert
    expect(res.status).toBe(403)
    expect(res.body.error).toBe('access-denied')
    expect(threadSpy).toHaveBeenCalledWith({
      targetType: 'listing',
      targetId: 42,
    })
    expect(updateSpy).not.toHaveBeenCalled()
  })

  it('updates the Keycloak user’s own note after checking the author', async () => {
    // Arrange
    const updated = buildComment({ comment: 'Ny text' })
    const threadSpy = jest
      .spyOn(leasingAdapter, 'getCommentThread')
      .mockResolvedValueOnce({
        ok: true,
        data: buildThread([buildComment({ id: 1, authorId: 'u-1' })]),
      })
    const updateSpy = jest
      .spyOn(leasingAdapter, 'updateComment')
      .mockResolvedValueOnce({ ok: true, data: updated })

    // Act
    const res = await request(app.callback())
      .put('/comments/listing/thread/42/1')
      .send({ type: 'COMMENT', comment: 'Ny text' })

    // Assert
    expect(res.status).toBe(200)
    expect(threadSpy).toHaveBeenCalledWith({
      targetType: 'listing',
      targetId: 42,
    })
    expect(updateSpy).toHaveBeenCalledWith(
      { targetType: 'listing', targetId: 42 },
      1,
      { type: 'COMMENT', comment: 'Ny text' }
    )
  })

  it('answers 404 comment-not-found for a note id that is not in the thread', async () => {
    // Arrange
    jest.spyOn(leasingAdapter, 'getCommentThread').mockResolvedValueOnce({
      ok: true,
      data: buildThread([buildComment({ id: 1, authorId: 'u-1' })]),
    })
    const updateSpy = jest.spyOn(leasingAdapter, 'updateComment')

    // Act
    const res = await request(app.callback())
      .put('/comments/listing/thread/42/999')
      .send({ type: 'COMMENT', comment: 'Ny text' })

    // Assert
    expect(res.status).toBe(404)
    expect(res.body.error).toBe('comment-not-found')
    expect(updateSpy).not.toHaveBeenCalled()
  })
})

describe('DELETE /comments/:targetType/thread/:targetId/:commentId', () => {
  it("refuses to delete another author's note with 403 access-denied", async () => {
    // Arrange
    jest.spyOn(leasingAdapter, 'getCommentThread').mockResolvedValueOnce({
      ok: true,
      data: buildThread([buildComment({ id: 1, authorId: 'u-2' })]),
    })
    const removeSpy = jest.spyOn(leasingAdapter, 'removeComment')

    // Act
    const res = await request(app.callback()).delete(
      '/comments/listing/thread/42/1'
    )

    // Assert
    expect(res.status).toBe(403)
    expect(res.body.error).toBe('access-denied')
    expect(removeSpy).not.toHaveBeenCalled()
  })

  it('deletes the Keycloak user’s own note after reading the thread', async () => {
    // Arrange
    const threadSpy = jest
      .spyOn(leasingAdapter, 'getCommentThread')
      .mockResolvedValueOnce({
        ok: true,
        data: buildThread([buildComment({ id: 1, authorId: 'u-1' })]),
      })
    const removeSpy = jest
      .spyOn(leasingAdapter, 'removeComment')
      .mockResolvedValueOnce({ ok: true, data: undefined })

    // Act
    const res = await request(app.callback()).delete(
      '/comments/listing/thread/42/1'
    )

    // Assert
    expect(res.status).toBe(200)
    expect(threadSpy).toHaveBeenCalledWith({
      targetType: 'listing',
      targetId: 42,
    })
    expect(removeSpy).toHaveBeenCalledWith(
      { targetType: 'listing', targetId: 42 },
      1
    )
  })

  it('guard: deletes for a legacy-jwt user without reading the thread', async () => {
    // Arrange
    mockUser = LEGACY_USER
    const threadSpy = jest.spyOn(leasingAdapter, 'getCommentThread')
    const removeSpy = jest
      .spyOn(leasingAdapter, 'removeComment')
      .mockResolvedValueOnce({ ok: true, data: undefined })

    // Act
    const res = await request(app.callback()).delete(
      '/comments/parking/thread/7/3'
    )

    // Assert
    expect(res.status).toBe(200)
    expect(threadSpy).not.toHaveBeenCalled()
    expect(removeSpy).toHaveBeenCalledWith(
      { targetType: 'parking', targetId: 7 },
      3
    )
  })
})
