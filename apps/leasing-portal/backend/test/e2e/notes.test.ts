import request from 'supertest'
import { makeTestApp } from './app-fixture'

type CoreComment = {
  id: number
  type: 'COMMENT'
  authorId: string
  authorName: string
  comment: string
  createdAt: string
  updatedAt?: string
  isPinned?: boolean
}

const buildCoreComment = (
  overrides: Partial<CoreComment> = {}
): CoreComment => ({
  id: 7,
  type: 'COMMENT',
  authorId: 'u-1',
  authorName: 'Anna Uthyrare',
  comment: 'Ringde Eva',
  createdAt: '2026-09-29T13:55:00.000Z',
  ...overrides,
})

const buildCoreThread = (comments: CoreComment[]) => ({
  content: { id: { targetType: 'listing', targetId: 42 }, comments },
})

const apartmentListing = {
  ok: true as const,
  statusCode: 200,
  data: { content: { id: 42, listingCategory: 'APARTMENT' } },
}

const listingCall = {
  accessToken: 'cookie-token',
  req: { method: 'get', path: '/listings/42' },
}

// A test app where listing 42 is an apartment, so notes can be read and written.
const makeNotesApp = () => {
  const test = makeTestApp()
  test.coreClient.respondWithFor('/listings/42', apartmentListing)
  return test
}

describe('GET /leasing-portal/bostad/listings/:listingId/notes', () => {
  it('reads the listing’s thread from core as the user and keeps core’s order', async () => {
    // Arrange
    const { app, coreClient } = makeNotesApp()
    coreClient.respondWith({
      ok: true,
      statusCode: 200,
      data: buildCoreThread([
        buildCoreComment({ id: 9, comment: 'Senaste' }),
        buildCoreComment({
          id: 3,
          authorId: 'u-2',
          authorName: 'Bo Kollega',
          comment: 'Äldre',
          createdAt: '2026-09-28T08:00:00.000Z',
          updatedAt: '2026-09-28T09:00:00.000Z',
        }),
      ]),
    })

    // Act
    const res = await request(app.callback())
      .get('/leasing-portal/bostad/listings/42/notes')
      .set('Cookie', 'auth_token=cookie-token')

    // Assert
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      content: [
        {
          id: 9,
          authorId: 'u-1',
          authorName: 'Anna Uthyrare',
          comment: 'Senaste',
          createdAt: '2026-09-29T13:55:00.000Z',
          updatedAt: null,
          isPinned: false,
        },
        {
          id: 3,
          authorId: 'u-2',
          authorName: 'Bo Kollega',
          comment: 'Äldre',
          createdAt: '2026-09-28T08:00:00.000Z',
          updatedAt: '2026-09-28T09:00:00.000Z',
          isPinned: false,
        },
      ],
    })
    expect(coreClient.calls).toEqual([
      listingCall,
      {
        accessToken: 'cookie-token',
        req: { method: 'get', path: '/comments/listing/thread/42' },
      },
    ])
  })

  it('passes on isPinned from core, and false when core leaves it out', async () => {
    // Arrange
    const { app, coreClient } = makeNotesApp()
    coreClient.respondWith({
      ok: true,
      statusCode: 200,
      data: buildCoreThread([
        buildCoreComment({ id: 3, isPinned: true }),
        buildCoreComment({ id: 9 }),
      ]),
    })

    // Act
    const res = await request(app.callback())
      .get('/leasing-portal/bostad/listings/42/notes')
      .set('Cookie', 'auth_token=cookie-token')

    // Assert
    expect(res.status).toBe(200)
    expect(
      res.body.content.map((note: { id: number; isPinned: boolean }) => ({
        id: note.id,
        isPinned: note.isPinned,
      }))
    ).toEqual([
      { id: 3, isPinned: true },
      { id: 9, isPinned: false },
    ])
  })

  it('answers 502 with core’s body when core fails', async () => {
    // Arrange
    const { app, coreClient } = makeNotesApp()
    coreClient.respondWith({
      ok: false,
      statusCode: 500,
      err: { error: 'comment-thread-unavailable' },
    })

    // Act
    const res = await request(app.callback())
      .get('/leasing-portal/bostad/listings/42/notes')
      .set('Cookie', 'auth_token=cookie-token')

    // Assert
    expect(res.status).toBe(502)
    expect(res.body).toEqual({ error: 'comment-thread-unavailable' })
  })

  it('answers 400 invalid-listing-id for an id that is not a number, without calling core', async () => {
    // Arrange
    const { app, coreClient } = makeNotesApp()

    // Act
    const res = await request(app.callback())
      .get('/leasing-portal/bostad/listings/abc/notes')
      .set('Cookie', 'auth_token=cookie-token')

    // Assert
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ error: 'invalid-listing-id' })
    expect(coreClient.calls).toHaveLength(0)
  })

  it('answers 404 listing-not-found for a listing that is not an apartment, without reading the thread', async () => {
    // Arrange
    const { app, coreClient } = makeTestApp()
    coreClient.respondWithFor('/listings/42', {
      ok: true,
      statusCode: 200,
      data: { content: { id: 42, listingCategory: 'PARKING_SPACE' } },
    })

    // Act
    const res = await request(app.callback())
      .get('/leasing-portal/bostad/listings/42/notes')
      .set('Cookie', 'auth_token=cookie-token')

    // Assert
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: 'listing-not-found' })
    expect(coreClient.calls).toEqual([listingCall])
  })

  it('rejects requests without a token, without calling core', async () => {
    // Arrange
    const { app, coreClient } = makeNotesApp()

    // Act
    const res = await request(app.callback()).get(
      '/leasing-portal/bostad/listings/42/notes'
    )

    // Assert
    expect(res.status).toBe(401)
    expect(coreClient.calls).toHaveLength(0)
  })
})

describe('POST /leasing-portal/bostad/listings/:listingId/notes', () => {
  it('sends core only the text and the COMMENT type and answers 201', async () => {
    // Arrange
    const { app, coreClient } = makeNotesApp()
    coreClient.respondWith({
      ok: true,
      statusCode: 200,
      data: { content: buildCoreComment() },
    })

    // Act
    const res = await request(app.callback())
      .post('/leasing-portal/bostad/listings/42/notes')
      .set('Cookie', 'auth_token=cookie-token')
      .send({ comment: 'Ringde Eva' })

    // Assert
    expect(res.status).toBe(201)
    expect(coreClient.calls).toEqual([
      listingCall,
      {
        accessToken: 'cookie-token',
        req: {
          method: 'post',
          path: '/comments/listing/thread/42',
          data: { comment: 'Ringde Eva', type: 'COMMENT' },
        },
      },
    ])
  })

  it('answers 404 listing-not-found when the listing does not exist, and writes no note', async () => {
    // Arrange
    const { app, coreClient } = makeTestApp()
    coreClient.respondWithFor('/listings/42', {
      ok: false,
      statusCode: 404,
      err: { error: 'listing-not-found' },
    })

    // Act
    const res = await request(app.callback())
      .post('/leasing-portal/bostad/listings/42/notes')
      .set('Cookie', 'auth_token=cookie-token')
      .send({ comment: 'Ringde Eva' })

    // Assert
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: 'listing-not-found' })
    expect(coreClient.calls).toEqual([listingCall])
  })

  it('answers 404 listing-not-found for a parking listing, and writes no note', async () => {
    // Arrange
    const { app, coreClient } = makeTestApp()
    coreClient.respondWithFor('/listings/42', {
      ok: true,
      statusCode: 200,
      data: { content: { id: 42, listingCategory: 'PARKING_SPACE' } },
    })

    // Act
    const res = await request(app.callback())
      .post('/leasing-portal/bostad/listings/42/notes')
      .set('Cookie', 'auth_token=cookie-token')
      .send({ comment: 'Ringde Eva' })

    // Assert
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: 'listing-not-found' })
    expect(coreClient.calls).toEqual([listingCall])
  })

  it('answers 400 for an empty note, without calling core', async () => {
    // Arrange
    const { app, coreClient } = makeNotesApp()

    // Act
    const res = await request(app.callback())
      .post('/leasing-portal/bostad/listings/42/notes')
      .set('Cookie', 'auth_token=cookie-token')
      .send({ comment: '' })

    // Assert
    expect(res.status).toBe(400)
    expect(coreClient.calls).toHaveLength(0)
  })
})

describe('PUT /leasing-portal/bostad/listings/:listingId/notes/:noteId', () => {
  it('passes core’s 403 access-denied through for another author’s note', async () => {
    // Arrange
    const { app, coreClient } = makeTestApp()
    coreClient.respondWith({
      ok: false,
      statusCode: 403,
      err: { error: 'access-denied' },
    })

    // Act
    const res = await request(app.callback())
      .put('/leasing-portal/bostad/listings/42/notes/7')
      .set('Cookie', 'auth_token=cookie-token')
      .send({ comment: 'Ny text' })

    // Assert
    expect(res.status).toBe(403)
    expect(res.body).toEqual({ error: 'access-denied' })
    expect(coreClient.calls).toEqual([
      {
        accessToken: 'cookie-token',
        req: {
          method: 'put',
          path: '/comments/listing/thread/42/7',
          data: { comment: 'Ny text', type: 'COMMENT' },
        },
      },
    ])
  })
})

describe('DELETE /leasing-portal/bostad/listings/:listingId/notes/:noteId', () => {
  it('deletes the note in core and answers 204', async () => {
    // Arrange
    const { app, coreClient } = makeTestApp()
    coreClient.respondWith({
      ok: true,
      statusCode: 200,
      data: { content: null },
    })

    // Act
    const res = await request(app.callback())
      .delete('/leasing-portal/bostad/listings/42/notes/7')
      .set('Cookie', 'auth_token=cookie-token')

    // Assert
    expect(res.status).toBe(204)
    expect(coreClient.calls).toEqual([
      {
        accessToken: 'cookie-token',
        req: { method: 'delete', path: '/comments/listing/thread/42/7' },
      },
    ])
  })
})

describe('PUT /leasing-portal/bostad/listings/:listingId/notes/:noteId/pin', () => {
  it('pins the note in core as the user and answers 204', async () => {
    // Arrange
    const { app, coreClient } = makeTestApp()
    coreClient.respondWith({
      ok: true,
      statusCode: 200,
      data: { content: null },
    })

    // Act
    const res = await request(app.callback())
      .put('/leasing-portal/bostad/listings/42/notes/7/pin')
      .set('Cookie', 'auth_token=cookie-token')

    // Assert
    expect(res.status).toBe(204)
    expect(coreClient.calls).toEqual([
      {
        accessToken: 'cookie-token',
        req: expect.objectContaining({
          method: 'put',
          path: '/comments/listing/thread/42/7/pin',
        }),
      },
    ])
  })
})

describe('DELETE /leasing-portal/bostad/listings/:listingId/notes/:noteId/pin', () => {
  it('unpins the note in core as the user and answers 204', async () => {
    // Arrange
    const { app, coreClient } = makeTestApp()
    coreClient.respondWith({
      ok: true,
      statusCode: 200,
      data: { content: null },
    })

    // Act
    const res = await request(app.callback())
      .delete('/leasing-portal/bostad/listings/42/notes/7/pin')
      .set('Cookie', 'auth_token=cookie-token')

    // Assert
    expect(res.status).toBe(204)
    expect(coreClient.calls).toEqual([
      {
        accessToken: 'cookie-token',
        req: { method: 'delete', path: '/comments/listing/thread/42/7/pin' },
      },
    ])
  })
})
