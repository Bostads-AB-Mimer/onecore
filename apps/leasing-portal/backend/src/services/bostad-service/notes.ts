import type { Context } from 'koa'
import { OkapiRouter } from 'koa-okapi-router'
import z from 'zod'

import { AppModules } from '@src/context'
import { getAccessToken } from '@src/middlewares/require-user-token'
import { forwardCoreError } from '@src/services/common/forward-core-error'
import {
  CoreErrorResponseBodySchema,
  ErrorResponseBodySchema,
} from '@src/services/auth-service/schema'

/** A note on a listing, as the listing page shows it. */
const ListingNoteSchema = z.object({
  id: z.number(),
  authorId: z.string(),
  authorName: z.string(),
  comment: z.string(),
  createdAt: z.coerce.date(),
  // Core leaves it out for a note that was never edited.
  updatedAt: z.coerce.date().nullable(),
})

const ListingNotesResponseSchema = z.object({
  content: z.array(ListingNoteSchema),
})

const ListingNoteResponseSchema = z.object({ content: ListingNoteSchema })

const ListingNoteRequestSchema = z.object({
  comment: z
    .string()
    .refine((comment) => comment.trim().length > 0, 'Note must not be blank'),
})

// The parts of a core comment this layer reads.
const CoreCommentSchema = z.object({
  id: z.number(),
  authorId: z.string(),
  authorName: z.string(),
  comment: z.string(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date().nullish(),
})

const toListingNote = (
  comment: z.infer<typeof CoreCommentSchema>
): z.infer<typeof ListingNoteSchema> => ({
  id: comment.id,
  authorId: comment.authorId,
  authorName: comment.authorName,
  comment: comment.comment,
  createdAt: comment.createdAt,
  updatedAt: comment.updatedAt ?? null,
})

const PositiveIdSchema = z.coerce.number().int().positive()

// Notes on a listing live in core's comment thread for the listing.
const threadPath = (listingId: number) =>
  `/comments/listing/thread/${listingId}`

/** Parses an id path parameter; on failure answers 400 with the given error
 * code and returns undefined. */
const parseId = (
  ctx: Context,
  value: unknown,
  errorCode: 'invalid-listing-id' | 'invalid-note-id'
): number | undefined => {
  const id = PositiveIdSchema.safeParse(value)
  if (!id.success) {
    ctx.status = 400
    ctx.body = { error: errorCode }
    return undefined
  }
  return id.data
}

const listingIdParam = {
  description: 'The listing id',
  schema: z.string(),
}

const noteIdParam = {
  description: 'The note id',
  schema: z.string(),
}

/** Core passthroughs for the notes on a listing. The author is taken from the
 * user's login in core, which also refuses edits and deletes of notes the
 * user did not write (403 access-denied). */
export const routes = (router: OkapiRouter, { coreClient }: AppModules) => {
  router.get(
    '/bostad/listings/:listingId/notes',
    {
      summary: 'Notes on a listing',
      description:
        'All notes on the listing, in the order core returns them. Reads core’s comment thread for the listing.',
      tags: ['Bostad'],
      params: { listingId: listingIdParam },
      response: {
        200: ListingNotesResponseSchema,
        400: ErrorResponseBodySchema,
        401: CoreErrorResponseBodySchema,
        502: CoreErrorResponseBodySchema, // core 5xx, body kept; or unexpected-core-response
      },
    },
    async (ctx) => {
      const listingId = parseId(ctx, ctx.params.listingId, 'invalid-listing-id')
      if (listingId === undefined) return

      const result = await coreClient.request(getAccessToken(ctx), {
        method: 'get',
        path: threadPath(listingId),
      })

      if (!result.ok) {
        return forwardCoreError(ctx, result)
      }

      const parsed = z
        .object({
          content: z.object({ comments: z.array(CoreCommentSchema) }),
        })
        .safeParse(result.data)
      if (!parsed.success) {
        ctx.status = 502
        ctx.body = { error: 'unexpected-core-response' }
        return
      }

      ctx.status = 200
      ctx.body = { content: parsed.data.content.comments.map(toListingNote) }
    }
  )

  router.post(
    '/bostad/listings/:listingId/notes',
    {
      summary: 'Add a note to a listing',
      description:
        'Adds a note written by the signed-in user. Passthrough to core’s comment thread for the listing.',
      tags: ['Bostad'],
      params: { listingId: listingIdParam },
      body: ListingNoteRequestSchema,
      response: {
        201: ListingNoteResponseSchema,
        400: CoreErrorResponseBodySchema, // invalid-listing-id, invalid-request-body or core's
        401: CoreErrorResponseBodySchema,
        403: CoreErrorResponseBodySchema,
        404: CoreErrorResponseBodySchema,
        502: CoreErrorResponseBodySchema, // core 5xx, body kept; or unexpected-core-response
      },
    },
    async (ctx) => {
      const listingId = parseId(ctx, ctx.params.listingId, 'invalid-listing-id')
      if (listingId === undefined) return

      const parsedBody = ListingNoteRequestSchema.safeParse(ctx.request.body)
      if (!parsedBody.success) {
        ctx.status = 400
        ctx.body = { error: 'invalid-request-body' }
        return
      }

      const result = await coreClient.request(getAccessToken(ctx), {
        method: 'post',
        path: threadPath(listingId),
        data: { comment: parsedBody.data.comment, type: 'COMMENT' },
      })

      if (!result.ok) {
        return forwardCoreError(ctx, result)
      }

      const parsed = z
        .object({ content: CoreCommentSchema })
        .safeParse(result.data)
      if (!parsed.success) {
        ctx.status = 502
        ctx.body = { error: 'unexpected-core-response' }
        return
      }

      ctx.status = 201
      ctx.body = { content: toListingNote(parsed.data.content) }
    }
  )

  router.put(
    '/bostad/listings/:listingId/notes/:noteId',
    {
      summary: 'Edit a note on a listing',
      description:
        'Replaces the text of a note. Only the note’s author may edit it; core answers 403 ' +
        'access-denied otherwise. Passthrough to core.',
      tags: ['Bostad'],
      params: { listingId: listingIdParam, noteId: noteIdParam },
      body: ListingNoteRequestSchema,
      response: {
        200: ListingNoteResponseSchema,
        400: CoreErrorResponseBodySchema, // invalid-listing-id, invalid-note-id, invalid-request-body or core's
        401: CoreErrorResponseBodySchema,
        403: CoreErrorResponseBodySchema, // access-denied: not the note's author
        404: CoreErrorResponseBodySchema, // comment-not-found
        502: CoreErrorResponseBodySchema, // core 5xx, body kept; or unexpected-core-response
      },
    },
    async (ctx) => {
      const listingId = parseId(ctx, ctx.params.listingId, 'invalid-listing-id')
      if (listingId === undefined) return
      const noteId = parseId(ctx, ctx.params.noteId, 'invalid-note-id')
      if (noteId === undefined) return

      const parsedBody = ListingNoteRequestSchema.safeParse(ctx.request.body)
      if (!parsedBody.success) {
        ctx.status = 400
        ctx.body = { error: 'invalid-request-body' }
        return
      }

      const result = await coreClient.request(getAccessToken(ctx), {
        method: 'put',
        path: `${threadPath(listingId)}/${noteId}`,
        data: { comment: parsedBody.data.comment, type: 'COMMENT' },
      })

      if (!result.ok) {
        return forwardCoreError(ctx, result)
      }

      const parsed = z
        .object({ content: CoreCommentSchema })
        .safeParse(result.data)
      if (!parsed.success) {
        ctx.status = 502
        ctx.body = { error: 'unexpected-core-response' }
        return
      }

      ctx.status = 200
      ctx.body = { content: toListingNote(parsed.data.content) }
    }
  )

  router.delete(
    '/bostad/listings/:listingId/notes/:noteId',
    {
      summary: 'Delete a note on a listing',
      description:
        'Deletes a note. Only the note’s author may delete it; core answers 403 ' +
        'access-denied otherwise. Passthrough to core.',
      tags: ['Bostad'],
      params: { listingId: listingIdParam, noteId: noteIdParam },
      response: {
        204: { description: 'The note was deleted', schema: z.null() },
        400: CoreErrorResponseBodySchema, // invalid-listing-id, invalid-note-id or core's
        401: CoreErrorResponseBodySchema,
        403: CoreErrorResponseBodySchema, // access-denied: not the note's author
        404: CoreErrorResponseBodySchema, // comment-not-found
        502: CoreErrorResponseBodySchema, // core 5xx, body kept
      },
    },
    async (ctx) => {
      const listingId = parseId(ctx, ctx.params.listingId, 'invalid-listing-id')
      if (listingId === undefined) return
      const noteId = parseId(ctx, ctx.params.noteId, 'invalid-note-id')
      if (noteId === undefined) return

      const result = await coreClient.request(getAccessToken(ctx), {
        method: 'delete',
        path: `${threadPath(listingId)}/${noteId}`,
      })

      if (!result.ok) {
        return forwardCoreError(ctx, result)
      }

      ctx.status = 204
      ctx.body = null
    }
  )
}
