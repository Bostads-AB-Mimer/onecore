// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  useLeaseRentRowLookup,
  useRefreshLeaseRentRows,
} from './useLeaseRentRows'

const serviceMock = vi.hoisted(() => ({
  lookup: vi.fn(),
  refresh: vi.fn(),
  list: vi.fn(),
}))

vi.mock('@/services/api/core/leaseRentRowService', () => ({
  leaseRentRowService: serviceMock,
}))

;(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root
let queryClient: QueryClient

function renderHook(Harness: () => null) {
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
    defaultOptions: { queries: { retry: false } },
  })
  vi.clearAllMocks()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('useLeaseRentRowLookup', () => {
  it('does not call the service when q is null', () => {
    renderHook(() => {
      useLeaseRentRowLookup(null)
      return null
    })
    expect(serviceMock.lookup).not.toHaveBeenCalled()
  })

  it('calls the service when q is set', async () => {
    serviceMock.lookup.mockResolvedValue({ content: [] })
    renderHook(() => {
      useLeaseRentRowLookup('P123')
      return null
    })
    await act(async () => {})
    expect(serviceMock.lookup).toHaveBeenCalledWith('P123')
  })
})

describe('useRefreshLeaseRentRows', () => {
  it('invalidates leaseRentRows after the refresh request', async () => {
    serviceMock.refresh.mockResolvedValue({ started: true, refreshing: true })
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    let refresh: () => Promise<unknown> = async () => {}
    renderHook(() => {
      refresh = useRefreshLeaseRentRows().mutateAsync
      return null
    })
    await act(async () => {
      await refresh()
    })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['leaseRentRows'] })
  })
})
