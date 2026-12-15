import { render, screen } from '@testing-library/react'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom'

import { leasingRoutes } from '../src/pages/routes'
import { TestHost } from './testUtils'

const renderAt = (url: string) => {
  const router = createMemoryRouter(
    [
      {
        path: '/uthyrning',
        element: (
          <TestHost>
            <Outlet />
          </TestHost>
        ),
        children: leasingRoutes,
      },
    ],
    { initialEntries: [url] }
  )
  render(<RouterProvider router={router} />)
}

beforeEach(() => {
  // The Bostad page fetches on mount; keep it pending so routing is all we test.
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise(() => {}))
  )
})
afterEach(() => vi.unstubAllGlobals())

describe('leasingRoutes', () => {
  it('redirects the module root to bostad', async () => {
    renderAt('/uthyrning')

    expect(await screen.findByRole('heading', { name: 'Bostad' })).toBeTruthy()
    expect(
      screen
        .getByRole('link', { name: 'Publicera' })
        .getAttribute('aria-current')
    ).toBe('page')
  })

  it.each([
    ['/uthyrning/bostad', 'Bostad'],
    ['/uthyrning/bilplats', 'Bilplats'],
    ['/uthyrning/forrad', 'Förråd'],
  ])('renders %s', (url, heading) => {
    renderAt(url)

    expect(screen.getByRole('heading', { name: heading })).toBeTruthy()
  })

  // The design keeps every stage on the Bostad page, Publicera first.
  it('shows every stage as a tab on the Bostad page, in order', () => {
    renderAt('/uthyrning/bostad')

    const nav = screen.getByRole('navigation', { name: 'Flikar' })
    expect(
      Array.from(nav.querySelectorAll('a')).map((a) => a.textContent?.trim())
    ).toEqual([
      expect.stringContaining('Publicera'),
      expect.stringContaining('Schemalagda'),
      'Publicerat nu',
      'Erbjud visning',
      'Visning',
      'Erbjud kontrakt',
      'Historik',
    ])
  })

  it('addresses the later stages by path segment on the Bostad page', () => {
    renderAt('/uthyrning/bostad/visning')

    expect(screen.getByRole('heading', { name: 'Bostad' })).toBeTruthy()
    expect(
      screen.getByRole('link', { name: 'Visning' }).getAttribute('aria-current')
    ).toBe('page')
    expect(
      screen.getByRole('link', { name: 'Historik' }).getAttribute('href')
    ).toBe('/uthyrning/bostad/historik')
    expect(screen.getByText('Inget innehåll ännu')).toBeTruthy()
  })

  // The Poängsatt page stays, with its own tabs, beside the Bostad page.
  it('keeps the Poängsatt page and its tabs', () => {
    renderAt('/uthyrning/bostad/poangsatt/visning')

    expect(screen.getByRole('heading', { name: 'Poängsatt' })).toBeTruthy()
    expect(
      screen.getByRole('link', { name: 'Visning' }).getAttribute('aria-current')
    ).toBe('page')
    expect(
      screen.getByRole('link', { name: 'Historik' }).getAttribute('href')
    ).toBe('/uthyrning/bostad/poangsatt/historik')
  })

  // UTH-402: Publicera and Schemalagda, addressed by path segment.
  it.each([
    ['/uthyrning/bostad', 'Publicera', 'Schemalagda'],
    ['/uthyrning/bostad/schemalagda', 'Schemalagda', 'Publicera'],
  ])('marks the active Bostad tab at %s', (url, active, inactive) => {
    renderAt(url)

    expect(screen.getByRole('heading', { name: 'Bostad' })).toBeTruthy()
    expect(
      screen.getByRole('link', { name: active }).getAttribute('aria-current')
    ).toBe('page')
    expect(
      screen.getByRole('link', { name: inactive }).getAttribute('aria-current')
    ).toBeNull()
    expect(
      screen.getByRole('link', { name: 'Schemalagda' }).getAttribute('href')
    ).toBe('/uthyrning/bostad/schemalagda')
  })

  it('keeps poangfritt as its own page', () => {
    renderAt('/uthyrning/bostad/poangfritt')

    expect(screen.getByRole('heading', { name: 'Poängfritt' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Bostad' })).toBeNull()
  })
})
