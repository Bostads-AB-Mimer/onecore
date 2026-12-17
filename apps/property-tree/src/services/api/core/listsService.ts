import { ApiError, GET, POST, PUT } from './baseApi'
import type { paths } from './generated/api-types'
import type { ListId } from './listIds'

export type { ListId }

type JsonOf<R> = R extends { content: { 'application/json': infer T } }
  ? T
  : never

type Settings = paths['/lists/{listId}/settings']
type Log = paths['/lists/{listId}/settings/log']
type Send = paths['/lists/{listId}/send']
type Download = paths['/lists/{listId}']

export type ListRecipientSettings = JsonOf<
  Settings['get']['responses'][200]
>['content']
export type ListLogEntry = JsonOf<
  Log['get']['responses'][200]
>['content'][number]
export type SentList = JsonOf<Send['post']['responses'][200]>['content']

/** Every reason core can give for a failed list request. */
export type ListErrorReason =
  | JsonOf<Download['get']['responses'][404 | 500]>['reason']
  | JsonOf<Settings['get']['responses'][404 | 500]>['reason']
  | JsonOf<Settings['put']['responses'][400 | 404 | 500]>['reason']
  | JsonOf<Log['get']['responses'][404 | 500]>['reason']
  | JsonOf<Send['post']['responses'][400 | 404 | 409 | 500]>['reason']

// error is core's parsed error body, or text/undefined when it had none.
const toError = (response: Response, error: unknown) => {
  const body =
    typeof error === 'object' && error !== null
      ? (error as { error?: unknown; reason?: unknown })
      : {}
  return new ApiError(
    response.status,
    typeof body.error === 'string'
      ? body.error
      : `Request failed with status ${response.status}`,
    typeof body.reason === 'string' ? body.reason : undefined
  )
}

// Core names the file in Content-Disposition, e.g.
// attachment; filename="Lediga bilplatser-2026-12-09.xlsx".
const filenameFrom = (header: string | null): string | null =>
  header?.match(/filename="([^"]+)"/)?.[1] ?? null

export const listsService = {
  async getSettings(listId: ListId): Promise<ListRecipientSettings> {
    const { data, error, response } = await GET('/lists/{listId}/settings', {
      params: { path: { listId } },
    })
    if (error || !data) throw toError(response, error)

    return data.content
  },

  /** Every change of who the list is sent to, newest first. */
  async getLog(listId: ListId): Promise<ListLogEntry[]> {
    const { data, error, response } = await GET(
      '/lists/{listId}/settings/log',
      { params: { path: { listId } } }
    )
    if (error || !data) throw toError(response, error)

    return data.content
  },

  async updateRecipient(listId: ListId, recipient: string): Promise<void> {
    const { error, response } = await PUT('/lists/{listId}/settings', {
      params: { path: { listId } },
      body: { recipient },
    })
    // response.ok too: an error without a body (e.g. 502 from the ingress)
    // gives no error, and must not count as saved.
    if (error || !response.ok) throw toError(response, error)
  },

  /** Sends the list; core refuses (409) if the saved recipient is no longer `recipient`. */
  async send(listId: ListId, recipient: string): Promise<SentList> {
    const { data, error, response } = await POST('/lists/{listId}/send', {
      params: { path: { listId } },
      body: { recipient },
    })
    if (error || !data) throw toError(response, error)

    return data.content
  },

  /** Fetches the xlsx file, its name and how many rows it has (null if core didn't say). */
  async download(listId: ListId): Promise<{
    blob: Blob
    filename: string | null
    rowCount: number | null
  }> {
    const { data, error, response } = await GET('/lists/{listId}', {
      params: { path: { listId } },
      parseAs: 'blob',
    })
    if (error || !response.ok) throw toError(response, error)

    const header = response.headers.get('X-Row-Count')
    return {
      // openapi-typescript types binary responses as `string`, but
      // parseAs:'blob' makes openapi-fetch return an actual Blob at runtime.
      blob: data as unknown as Blob,
      filename: filenameFrom(response.headers.get('Content-Disposition')),
      rowCount: header === null ? null : Number(header),
    }
  },
}
