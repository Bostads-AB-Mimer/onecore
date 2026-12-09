import {
  Comment,
  CommentThread,
  CommentThreadId,
  leasing,
} from '@onecore/types'
import { AxiosError } from 'axios'
import { loggedAxios as axios, logger } from '@onecore/utilities'
import z from 'zod'
import { AdapterResult } from '../types'

import config from '../../common/config'
const tenantsLeasesServiceUrl = config.tenantsLeasesService.url

/**
 * Reads a comment thread. With pinnedBy (a user id) each comment gets
 * isPinned for that user and that user's pinned comments come first.
 */
const getCommentThread = async (
  threadId: CommentThreadId,
  pinnedBy?: string
): Promise<AdapterResult<CommentThread, 'unknown'>> => {
  const threadResponse = await axios(
    `${tenantsLeasesServiceUrl}/comments/${threadId.targetType}/thread/${threadId.targetId}`,
    { params: pinnedBy === undefined ? undefined : { pinnedBy } }
  )

  if (threadResponse.status === 200) {
    return { ok: true, data: threadResponse.data.content }
  }

  return { ok: false, err: 'unknown' }
}

type AddCommentRequest = z.infer<
  typeof leasing.v1.AddCommentRequestParamsSchema
>

const addComment = async (
  threadId: CommentThreadId,
  comment: AddCommentRequest
): Promise<AdapterResult<Comment, 'unknown'>> => {
  const response = await axios.post<{ content: Comment }>(
    `${tenantsLeasesServiceUrl}/comments/${threadId.targetType}/thread/${threadId.targetId}`,
    comment
  )

  if (response.status === 200 || response.status == 201) {
    return {
      ok: true,
      data: response.data.content,
      statusCode: response.status,
    }
  }

  return { ok: false, err: 'unknown', statusCode: response.status }
}

const removeComment = async (
  threadId: CommentThreadId,
  commentId: number
): Promise<AdapterResult<void, 'unknown'>> => {
  const response = await axios.delete<void>(
    `${tenantsLeasesServiceUrl}/comments/${threadId.targetType}/thread/${threadId.targetId}/${commentId}`
  )

  if (response.status === 200 || response.status == 204) {
    return {
      ok: true,
      data: undefined,
      statusCode: response.status,
    }
  }

  return { ok: false, err: 'unknown', statusCode: response.status }
}

type UpdateCommentRequest = z.infer<
  typeof leasing.v1.UpdateCommentRequestParamsSchema
>

const updateComment = async (
  threadId: CommentThreadId,
  commentId: number,
  comment: UpdateCommentRequest
): Promise<AdapterResult<Comment, 'not-found' | 'unknown'>> => {
  try {
    const response = await axios.put<{ content: Comment }>(
      `${tenantsLeasesServiceUrl}/comments/${threadId.targetType}/thread/${threadId.targetId}/${commentId}`,
      comment
    )

    return {
      ok: true,
      data: response.data.content,
      statusCode: response.status,
    }
  } catch (err) {
    if (err instanceof AxiosError && err.response?.status === 404) {
      return { ok: false, err: 'not-found', statusCode: 404 }
    }

    return { ok: false, err: 'unknown', statusCode: 500 }
  }
}

const pinUrl = (threadId: CommentThreadId, commentId: number, userId: string) =>
  `${tenantsLeasesServiceUrl}/comments/${threadId.targetType}/thread/${threadId.targetId}/${commentId}/pins/${encodeURIComponent(userId)}`

/**
 * Pins a comment for one user. Pinning an already pinned comment succeeds.
 */
const pinComment = async (
  threadId: CommentThreadId,
  commentId: number,
  userId: string
): Promise<AdapterResult<void, 'comment-not-found' | 'leasing-error'>> => {
  try {
    const response = await axios.put<{ error?: string }>(
      pinUrl(threadId, commentId, userId),
      undefined,
      // Every status is mapped below.
      { validateStatus: () => true }
    )

    if (response.status === 200) {
      return { ok: true, data: undefined }
    }

    if (response.status === 404) {
      return { ok: false, err: 'comment-not-found', statusCode: 404 }
    }

    logger.error(
      { status: response.status, error: response.data?.error },
      'leasingAdapter.pinComment'
    )
    return { ok: false, err: 'leasing-error', statusCode: 500 }
  } catch (err: unknown) {
    logger.error(
      { error: err instanceof Error ? err.message : String(err) },
      'leasingAdapter.pinComment'
    )
    return { ok: false, err: 'leasing-error', statusCode: 500 }
  }
}

/**
 * Removes one user's pin on a comment. Unpinning a comment that is not
 * pinned succeeds.
 */
const unpinComment = async (
  threadId: CommentThreadId,
  commentId: number,
  userId: string
): Promise<AdapterResult<void, 'leasing-error'>> => {
  try {
    const response = await axios.delete<{ error?: string }>(
      pinUrl(threadId, commentId, userId),
      // Every status is mapped below.
      { validateStatus: () => true }
    )

    if (response.status === 200) {
      return { ok: true, data: undefined }
    }

    logger.error(
      { status: response.status, error: response.data?.error },
      'leasingAdapter.unpinComment'
    )
    return { ok: false, err: 'leasing-error', statusCode: 500 }
  } catch (err: unknown) {
    logger.error(
      { error: err instanceof Error ? err.message : String(err) },
      'leasingAdapter.unpinComment'
    )
    return { ok: false, err: 'leasing-error', statusCode: 500 }
  }
}

export {
  addComment,
  getCommentThread,
  removeComment,
  updateComment,
  pinComment,
  unpinComment,
}
