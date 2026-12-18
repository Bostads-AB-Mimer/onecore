// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { User2 } from 'lucide-react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SearchResultItem } from './SearchResultItem'

// Tells React that this environment supports act().
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

let container: HTMLDivElement
let root: Root
const scrollIntoView = vi.fn()

function renderItem(props: { details?: string; isSelected?: boolean }) {
  act(() => {
    root.render(
      createElement(SearchResultItem, {
        icon: User2,
        label: 'P123456',
        subtitle: 'Test Testsson',
        isSelected: false,
        onClick: vi.fn(),
        ...props,
      })
    )
  })
}

beforeEach(() => {
  scrollIntoView.mockReset()
  // jsdom does not implement scrollIntoView.
  Element.prototype.scrollIntoView = scrollIntoView
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('SearchResultItem', () => {
  it('shows the details below the name and label', () => {
    // Act
    renderItem({ details: 'Testgatan 1, 72345 Västerås · Hyresgäst' })

    // Assert
    expect(container.textContent).toBe(
      'Test TestssonP123456Testgatan 1, 72345 Västerås · Hyresgäst'
    )
  })

  it('shows only the name and label when there are no details', () => {
    // Act
    renderItem({})

    // Assert
    expect(container.textContent).toBe('Test TestssonP123456')
  })

  it('scrolls into view when it becomes selected', () => {
    // Arrange
    renderItem({ isSelected: false })
    expect(scrollIntoView).not.toHaveBeenCalled()

    // Act
    renderItem({ isSelected: true })

    // Assert
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' })
  })
})
