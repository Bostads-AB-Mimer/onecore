// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BulkActionBar } from './BulkActionBar'

// Lets React know act() is available outside a test renderer.
;(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

const onRemove = vi.fn()

const rows = [
  { id: 'a', label: '100-001/1, Testgatan 1', detail: 'Anna (P1)' },
  { id: 'b', label: '100-002/1, Testgatan 2', detail: 'Ingen hyresgäst' },
]

function render(
  includesItemsNotShown?: boolean,
  extra: { selectedCount?: number; withRows?: boolean } = {}
) {
  act(() => {
    root.render(
      createElement(BulkActionBar, {
        selectedCount: extra.selectedCount ?? 3,
        includesItemsNotShown,
        ...(extra.withRows ? { selectedItems: rows, onRemove } : {}),
        onClear: vi.fn(),
        onSendSms: vi.fn(),
      })
    )
  })
}

const toggleButton = () =>
  Array.from(container.querySelectorAll('button')).find((b) =>
    /^(Visa|Dölj) valda$/.test(b.textContent?.trim() ?? '')
  )

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  vi.clearAllMocks()
  act(() => root.unmount())
  container.remove()
})

describe('BulkActionBar', () => {
  it('says when the selection includes leases not shown', () => {
    render(true)

    expect(container.textContent).toContain(
      '3 valda (även från andra sidor eller sökningar)'
    )
    expect(container.textContent).not.toContain('(även på andra sidor)')
  })

  it('shows only the count when everything selected is on this page', () => {
    render(false)

    expect(container.textContent).toContain('3 valda')
    expect(container.textContent).not.toContain('även')
  })

  it('has no Visa valda toggle without rows', () => {
    render(false)

    expect(toggleButton()).toBeUndefined()
  })

  it('shows the list collapsed first, then expands and collapses it', () => {
    render(false, { withRows: true })

    expect(toggleButton()?.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('[aria-label="Valda"]')).toBeNull()

    act(() => toggleButton()?.click())

    expect(toggleButton()?.textContent?.trim()).toBe('Dölj valda')
    expect(toggleButton()?.getAttribute('aria-expanded')).toBe('true')
    const list = container.querySelector('[aria-label="Valda"]')
    expect(list?.textContent).toContain('100-001/1, Testgatan 1')
    expect(list?.textContent).toContain('Anna (P1)')
    expect(list?.textContent).toContain('100-002/1, Testgatan 2')
    expect(list?.textContent).toContain('Ingen hyresgäst')

    act(() => toggleButton()?.click())

    expect(container.querySelector('[aria-label="Valda"]')).toBeNull()
  })

  it('calls onRemove with the id of the row whose X was clicked', () => {
    render(false, { withRows: true })
    act(() => toggleButton()?.click())

    const remove = container.querySelector(
      '[aria-label="Ta bort 100-002/1, Testgatan 2"]'
    ) as HTMLElement | null
    expect(remove).toBeTruthy()
    act(() => remove?.click())

    expect(onRemove).toHaveBeenCalledExactlyOnceWith('b')
  })

  it('closes the list when nothing is selected any more', () => {
    render(false, { withRows: true })
    act(() => toggleButton()?.click())

    render(false, { withRows: true, selectedCount: 0 })
    expect(container.querySelector('[aria-label="Valda"]')).toBeNull()

    render(false, { withRows: true })
    expect(toggleButton()?.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('[aria-label="Valda"]')).toBeNull()
  })

  it('closes the list when its rows go away while items stay selected', () => {
    render(false, { withRows: true })
    act(() => toggleButton()?.click())

    render(false)
    expect(container.querySelector('[aria-label="Valda"]')).toBeNull()

    render(false, { withRows: true })
    expect(toggleButton()?.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('[aria-label="Valda"]')).toBeNull()
  })
})
