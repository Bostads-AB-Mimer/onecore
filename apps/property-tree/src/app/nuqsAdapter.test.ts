// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import { NuqsAdapter } from 'nuqs/adapters/react-router/v7'
import { parseAsString, useQueryState } from 'nuqs'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { routes } from '@/shared/routes'

// Lets React know act() is available outside a test renderer.
;(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root
let tab: string
let setTab: (value: string) => Promise<URLSearchParams>

function Harness() {
  const [value, set] = useQueryState(
    'tab',
    parseAsString.withDefault('contracts')
  )
  tab = value
  setTab = (next) => set(next) as unknown as Promise<URLSearchParams>
  return null
}

function render(url: string) {
  window.history.replaceState(null, '', url)
  const router = createBrowserRouter([
    { path: routes.tenant, element: createElement(Harness) },
  ])
  container = document.createElement('div')
  root = createRoot(container)
  act(() => {
    root.render(
      createElement(
        NuqsAdapter,
        null,
        createElement(RouterProvider, { router })
      )
    )
  })
}

afterEach(() => {
  act(() => root.unmount())
  window.history.replaceState(null, '', '/')
})

describe('NuqsAdapter on the react-router v7 adapter', () => {
  it('reads a query parameter from the URL', () => {
    // Arrange / Act
    render('/hyresgaster/P1?tab=ledger')

    // Assert
    expect(tab).toBe('ledger')
  })

  it('writes a query parameter without changing the path', async () => {
    // Arrange
    render('/hyresgaster/P1')

    // Act
    act(() => {
      void setTab('leases')
    })

    // Assert
    await vi.waitFor(() => {
      expect(window.location.pathname).toBe('/hyresgaster/P1')
      expect(window.location.search).toBe('?tab=leases')
      expect(tab).toBe('leases')
    })
  })
})
