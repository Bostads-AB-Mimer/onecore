// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/services/api/core/apiError'

import { listLogKey } from './useListLog'
import { listSettingsKey } from './useListSettings'
import { useSendList } from './useSendList'

const serviceMock = vi.hoisted(() => ({ send: vi.fn() }))

vi.mock('@/services/api/core/listsService', () => ({
  listsService: serviceMock,
}))

;(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root
let queryClient: QueryClient
let send: (recipient: string) => Promise<unknown>

function renderHook() {
  const Harness = () => {
    send = useSendList('securitas').mutateAsync
    return null
  }
  act(() => {
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(Harness)
      )
    )
  })
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  })
  vi.clearAllMocks()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const sendTo = async (recipient: string) => {
  await act(async () => {
    await send(recipient).catch(() => undefined)
  })
}

describe('useSendList', () => {
  it('sends the confirmed recipient', async () => {
    serviceMock.send.mockResolvedValue({
      recipient: 'securitas@exempel.se',
      rowCount: 2,
      filename: 'Lediga bilplatser 2026-12-09.xlsx',
      logged: true,
    })
    renderHook()

    await sendTo('securitas@exempel.se')

    expect(serviceMock.send).toHaveBeenCalledWith(
      'securitas',
      'securitas@exempel.se'
    )
  })

  it('refetches the log after a send, so it shows there', async () => {
    serviceMock.send.mockResolvedValue({
      recipient: 'securitas@exempel.se',
      rowCount: 2,
      filename: 'Lediga bilplatser 2026-12-09.xlsx',
      logged: true,
    })
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    renderHook()

    await sendTo('securitas@exempel.se')

    expect(invalidate).toHaveBeenCalledWith({
      queryKey: listLogKey('securitas'),
    })
  })

  it('refetches the settings when a colleague changed the recipient', async () => {
    serviceMock.send.mockRejectedValue(
      new ApiError(409, 'Changed', 'recipient-changed')
    )
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    renderHook()

    await sendTo('gammal@exempel.se')

    expect(invalidate).toHaveBeenCalledWith({
      queryKey: listSettingsKey('securitas'),
    })
  })

  it.each([
    ['no-recipient', 409],
    ['send-failed', 500],
  ])('leaves the settings alone for %s', async (reason, status) => {
    serviceMock.send.mockRejectedValue(new ApiError(status, 'x', reason))
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    renderHook()

    await sendTo('securitas@exempel.se')

    expect(invalidate).not.toHaveBeenCalled()
  })
})
