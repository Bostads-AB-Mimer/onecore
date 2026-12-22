// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useMissingRecipients } from './useMissingRecipients'

const serviceMock = vi.hoisted(() => ({ getSettings: vi.fn() }))

vi.mock('@/services/api/core/listsService', () => ({
  listsService: serviceMock,
}))

;(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root
let queryClient: QueryClient
let missing: number

async function renderHook() {
  const Harness = () => {
    missing = useMissingRecipients()
    return null
  }
  await act(async () => {
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(Harness)
      )
    )
  })
  // Let the three settings requests settle.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

beforeEach(() => {
  container = document.createElement('div')
  root = createRoot(container)
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  serviceMock.getSettings.mockReset()
})

afterEach(() => {
  act(() => root.unmount())
  queryClient.clear()
})

const settings = (recipient: string | null) => ({
  recipient,
  updatedBy: null,
  updatedAt: null,
})

describe('useMissingRecipients', () => {
  it('counts the lists that have no recipient', async () => {
    serviceMock.getSettings.mockImplementation(async (listId: string) =>
      settings(listId === 'securitas' ? 'a@mimer.nu' : null)
    )
    await renderHook()
    expect(missing).toBe(2)
  })

  it('does not count a list whose settings failed to load', async () => {
    serviceMock.getSettings.mockImplementation(async (listId: string) => {
      if (listId === 'student-parking') throw new Error('down')
      return settings(listId === 'securitas' ? 'a@mimer.nu' : null)
    })
    await renderHook()
    expect(missing).toBe(1)
  })

  it('is zero when every list has a recipient', async () => {
    serviceMock.getSettings.mockResolvedValue(settings('a@mimer.nu'))
    await renderHook()
    expect(missing).toBe(0)
  })
})
