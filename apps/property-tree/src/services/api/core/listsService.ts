import { coreApiBaseUrl, GET, POST, PUT } from './baseApi'
import type { ListId } from './listIds'
import { ListsApiError } from './listsApiError'

export { ListsApiError }
export type { ListId }

export type ListRecipientSettings = {
  recipient: string | null
  updatedBy: string | null
  updatedAt: string | null
}

export type SentList = {
  recipient: string
  rowCount: number
  filename: string
}

const toError = (response: Response, error: unknown) => {
  const body = error as { reason?: string; error?: string } | undefined
  return new ListsApiError(response.status, body?.reason, body?.error)
}

export const listsService = {
  async getSettings(listId: ListId): Promise<ListRecipientSettings> {
    const { data, error, response } = await GET('/lists/{listId}/settings', {
      params: { path: { listId } },
    })
    if (error || !data?.content) throw toError(response, error)

    return {
      recipient: data.content.recipient ?? null,
      updatedBy: data.content.updatedBy ?? null,
      updatedAt: data.content.updatedAt ?? null,
    }
  },

  async updateRecipient(listId: ListId, recipient: string): Promise<void> {
    const { error, response } = await PUT('/lists/{listId}/settings', {
      params: { path: { listId } },
      body: { recipient },
    })
    if (error) throw toError(response, error)
  },

  /** Sends the list; core refuses (409) if the saved recipient is no longer `recipient`. */
  async send(listId: ListId, recipient: string): Promise<SentList> {
    const { data, error, response } = await POST('/lists/{listId}/send', {
      params: { path: { listId } },
      body: { recipient },
    })
    if (error || !data?.content) throw toError(response, error)

    return {
      recipient: data.content.recipient ?? recipient,
      rowCount: data.content.rowCount ?? 0,
      filename: data.content.filename ?? '',
    }
  },

  /** Fetches the xlsx file (the session cookie authenticates it). */
  async download(
    listId: ListId
  ): Promise<{ blob: Blob; rowCount: number | null }> {
    const response = await fetch(
      `${coreApiBaseUrl}/lists/${encodeURIComponent(listId)}`,
      { credentials: 'include' }
    )
    if (!response.ok) {
      // An error answers with JSON carrying a reason; anything else has none.
      const body: unknown = await response.json().catch(() => undefined)
      throw toError(response, body)
    }

    const header = response.headers.get('X-Row-Count')
    return {
      blob: await response.blob(),
      rowCount: header === null ? null : Number(header),
    }
  },
}
