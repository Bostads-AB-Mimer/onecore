import { ApiError, GET, POST, PUT } from './baseApi'
import type { paths } from './generated/api-types'

type JsonOf<R> = R extends { content: { 'application/json': infer T } }
  ? T
  : never

type Settings = paths['/lists/securitas/settings']
type Send = paths['/lists/securitas/send']
type Download = paths['/lists/securitas']

export type ListRecipientSettings = JsonOf<
  Settings['get']['responses'][200]
>['content']
export type SentList = JsonOf<Send['post']['responses'][200]>['content']

/** Every reason core can give for a failed list request. */
export type ListErrorReason =
  | JsonOf<Download['get']['responses'][500]>['reason']
  | JsonOf<Settings['get']['responses'][400 | 500]>['reason']
  | JsonOf<Settings['put']['responses'][400 | 500]>['reason']
  | JsonOf<Send['post']['responses'][400 | 409 | 500]>['reason']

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
// attachment; filename="securitas-2026-12-09.xlsx".
const filenameFrom = (header: string | null): string | null =>
  header?.match(/filename="([^"]+)"/)?.[1] ?? null

export const listsService = {
  async getSecuritasSettings(): Promise<ListRecipientSettings> {
    const { data, error, response } = await GET('/lists/securitas/settings')
    if (error || !data) throw toError(response, error)

    return data.content
  },

  async updateSecuritasRecipient(recipient: string): Promise<void> {
    const { error, response } = await PUT('/lists/securitas/settings', {
      body: { recipient },
    })
    if (error) throw toError(response, error)
  },

  /** Sends the list; core refuses (409) if the saved recipient is no longer `recipient`. */
  async sendSecuritas(recipient: string): Promise<SentList> {
    const { data, error, response } = await POST('/lists/securitas/send', {
      body: { recipient },
    })
    if (error || !data) throw toError(response, error)

    return data.content
  },

  /** Fetches the xlsx file, its name and how many rows it has (null if core didn't say). */
  async downloadSecuritas(): Promise<{
    blob: Blob
    filename: string | null
    rowCount: number | null
  }> {
    const { data, error, response } = await GET('/lists/securitas', {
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
