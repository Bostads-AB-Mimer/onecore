import { afterEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from './apiError'
import * as baseApi from './baseApi'
import { listsService } from './listsService'

// The real baseApi reads the app environment at import, so it is replaced.
vi.mock('./baseApi', async () => ({
  GET: vi.fn(),
  POST: vi.fn(),
  PUT: vi.fn(),
  ApiError: (await import('./apiError')).ApiError,
}))

const respond = (
  status: number,
  rest: Record<string, unknown> = {},
  headers: Record<string, string> = {}
) => ({ response: new Response(null, { status, headers }), ...rest }) as never

afterEach(() => vi.resetAllMocks())

describe('listsService.send', () => {
  it('sends the confirmed recipient and returns what core sent', async () => {
    const sent = {
      recipient: 'securitas@exempel.se',
      rowCount: 2,
      filename: 'Lediga bilplatser 2026-12-09.xlsx',
    }
    vi.mocked(baseApi.POST).mockResolvedValue(
      respond(200, { data: { content: sent } })
    )

    await expect(
      listsService.send('securitas', 'securitas@exempel.se')
    ).resolves.toEqual(sent)
    expect(baseApi.POST).toHaveBeenCalledWith('/lists/{listId}/send', {
      params: { path: { listId: 'securitas' } },
      body: { recipient: 'securitas@exempel.se' },
    })
  })

  it('rejects with an ApiError carrying the reason core gave', async () => {
    vi.mocked(baseApi.POST).mockResolvedValue(
      respond(409, {
        error: { error: 'Changed', reason: 'recipient-changed' },
      })
    )

    const error = await listsService
      .send('securitas', 'gammal@exempel.se')
      .catch((err: unknown) => err)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 409, code: 'recipient-changed' })
  })

  it('rejects with no reason when a failed response has no body', async () => {
    vi.mocked(baseApi.POST).mockResolvedValue(respond(502, { error: '' }))

    await expect(
      listsService.send('securitas', 'securitas@exempel.se')
    ).rejects.toMatchObject({ status: 502, code: undefined })
  })
})

describe('listsService.download', () => {
  it('returns the file, its name from Content-Disposition and the row count from X-Row-Count', async () => {
    const file = new Blob(['xlsx'])
    vi.mocked(baseApi.GET).mockResolvedValue(
      respond(
        200,
        { data: file },
        {
          'X-Row-Count': '12',
          'Content-Disposition':
            'attachment; filename="Lediga bilplatser 2026-12-09.xlsx"',
        }
      )
    )

    await expect(listsService.download('securitas')).resolves.toEqual({
      blob: file,
      filename: 'Lediga bilplatser 2026-12-09.xlsx',
      rowCount: 12,
    })
    expect(baseApi.GET).toHaveBeenCalledWith('/lists/{listId}', {
      params: { path: { listId: 'securitas' } },
      parseAs: 'blob',
    })
  })

  it('gives a null name and row count when core leaves out the headers', async () => {
    vi.mocked(baseApi.GET).mockResolvedValue(
      respond(200, { data: new Blob(['xlsx']) })
    )

    await expect(listsService.download('securitas')).resolves.toMatchObject({
      filename: null,
      rowCount: null,
    })
  })

  it('rejects with the reason core gave', async () => {
    vi.mocked(baseApi.GET).mockResolvedValue(
      respond(500, {
        error: { error: 'x', reason: 'parking-spaces-unavailable' },
      })
    )

    await expect(listsService.download('securitas')).rejects.toMatchObject({
      status: 500,
      code: 'parking-spaces-unavailable',
    })
  })
})

describe('listsService.getLog', () => {
  it('returns the changes core gave', async () => {
    const entry = {
      previousRecipient: null,
      recipient: 'a@exempel.se',
      changedBy: 'Adam Z',
      changedAt: '2026-12-09T13:02:00.000Z',
    }
    vi.mocked(baseApi.GET).mockResolvedValue(
      respond(200, { data: { content: [entry] } })
    )

    await expect(listsService.getLog('securitas')).resolves.toEqual([entry])
    expect(baseApi.GET).toHaveBeenCalledWith('/lists/{listId}/settings/log', {
      params: { path: { listId: 'securitas' } },
    })
  })

  it('rejects with an ApiError when core fails', async () => {
    vi.mocked(baseApi.GET).mockResolvedValue(
      respond(500, {
        error: { error: 'Failed', reason: 'settings-unavailable' },
      })
    )

    const error = await listsService
      .getLog('securitas')
      .catch((err: unknown) => err)

    expect(error).toMatchObject({ status: 500, code: 'settings-unavailable' })
  })
})

describe('listsService.updateRecipient', () => {
  it('saves the recipient', async () => {
    vi.mocked(baseApi.PUT).mockResolvedValue(
      respond(200, { data: { content: {} } })
    )

    await expect(
      listsService.updateRecipient('securitas', 'securitas@exempel.se')
    ).resolves.toBeUndefined()
  })

  it('rejects, rather than counting it as saved, on an error without a body', async () => {
    vi.mocked(baseApi.PUT).mockResolvedValue(respond(502, { error: undefined }))

    const error = await listsService
      .updateRecipient('securitas', 'securitas@exempel.se')
      .catch((err: unknown) => err)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 502 })
  })
})
