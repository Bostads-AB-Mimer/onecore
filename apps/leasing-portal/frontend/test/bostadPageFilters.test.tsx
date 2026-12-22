import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { addDays, format } from 'date-fns'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom'

import { leasingRoutes } from '../src/pages/routes'
import { TestHost } from './testUtils'

// UTH-405: the filter row above the tabs on the Bostad page.

const CENTRUM = { marketAreaCode: 'C1', marketAreaName: 'Centrum' }
const VASASTAN = { marketAreaCode: 'VAS', marketAreaName: 'Vasastan' }

const apartment = (
  rentalObjectCode: string,
  street: string,
  place: {
    marketAreaCode: string | null
    marketAreaName: string | null
    district: string | null
  }
) => ({
  rentalObjectCode,
  address: { street, street2: null, postalCode: '722 12', city: 'Västerås' },
  apartmentNumber: '1203',
  propertyCode: '123-456',
  propertyName: 'LINDAREN 2',
  buildingCode: '123-456-01',
  constructionYear: null,
  ...place,
  residenceTypeName: '4 rum och kök',
  roomCount: 4,
  floor: '4',
  elevator: true,
  area: 102,
  rent: 14200,
  rentalTenureType: { id: 'STD', name: 'Standard' },
  rentalTags: [],
  vacantFrom: '2026-12-22T00:00:00.000Z',
  block: null,
  listing: null,
  closedListingsSinceLastLease: 0,
})

// Four days ahead at UTC midnight, as leasing stores a picked start day.
const START = `${format(addDays(new Date(), 4), 'yyyy-MM-dd')}T00:00:00.000Z`

const scheduled = (
  id: number,
  row: ReturnType<typeof apartment>
): Omit<ReturnType<typeof apartment>, 'listing'> & { listing: object } => ({
  ...row,
  listing: {
    id,
    rentalObjectCode: row.rentalObjectCode,
    status: 1, // Active, start date ahead: scheduled
    rentalRule: 'SCORED',
    listingCategory: 'APARTMENT',
    publishedFrom: START,
    publishedTo: null,
    reviewedAt: null,
    reviewedBy: null,
  },
})

// Publicera: 2 Centrum, 2 Vasastan, 1 with no area. Schemalagda: 1 Centrum,
// 2 Vasastan. Centrum is district Mitt, Vasastan district Norr.
const ROWS = [
  apartment('P1', 'Centrumgatan 1', { ...CENTRUM, district: 'Mitt' }),
  apartment('P2', 'Centrumgatan 2', { ...CENTRUM, district: 'Mitt' }),
  apartment('P3', 'Vasagatan 1', { ...VASASTAN, district: 'Norr' }),
  apartment('P4', 'Vasagatan 2', { ...VASASTAN, district: 'Norr' }),
  apartment('P5', 'Okändgatan 1', {
    marketAreaCode: null,
    marketAreaName: null,
    district: null,
  }),
  scheduled(
    1,
    apartment('S1', 'Centrumgatan 3', { ...CENTRUM, district: 'Mitt' })
  ),
  scheduled(
    2,
    apartment('S2', 'Vasagatan 3', { ...VASASTAN, district: 'Norr' })
  ),
  scheduled(
    3,
    apartment('S3', 'Vasagatan 4', { ...VASASTAN, district: 'Norr' })
  ),
]

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const stubList = (body: unknown, status = 200) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json(body, status))
  )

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
  return router
}

// Radix Select opens on Enter in jsdom (pointer events don't open it); its
// options then select on click.
const pick = (filter: string, option: string) => {
  fireEvent.keyDown(screen.getByRole('combobox', { name: filter }), {
    key: 'Enter',
  })
  fireEvent.click(screen.getByRole('option', { name: option }))
}

const tabText = (name: RegExp) =>
  within(screen.getByRole('navigation', { name: 'Flikar' })).getByRole('link', {
    name,
  }).textContent

// "Publicera" without matching "Publicerat nu".
const PUBLICERA = /^Publicera( |$)/
const SCHEMALAGDA = /^Schemalagda/

const shownStreets = () =>
  ROWS.map((r) => r.address.street).filter(
    (street) => screen.queryByText(street) !== null
  )

const searchBox = () =>
  screen.getByRole<HTMLInputElement>('searchbox', { name: 'Sök annons' })

const type = (text: string) =>
  fireEvent.change(searchBox(), { target: { value: text } })

afterEach(() => vi.unstubAllGlobals())

describe('BostadPage filters', () => {
  it('shows only the picked area and counts "x av y" on both tabs', async () => {
    stubList({ content: ROWS })
    renderAt('/uthyrning/bostad')
    await screen.findByText('Okändgatan 1')

    pick('Område', 'Centrum')

    expect(shownStreets()).toEqual(['Centrumgatan 1', 'Centrumgatan 2'])
    expect(tabText(PUBLICERA)).toBe('Publicera2 av 5')
    expect(tabText(SCHEMALAGDA)).toBe('Schemalagda1 av 3')
  })

  it('brings every row and the plain counts back with "Alla områden"', async () => {
    stubList({ content: ROWS })
    renderAt('/uthyrning/bostad')
    await screen.findByText('Okändgatan 1')

    pick('Område', 'Centrum')
    pick('Område', 'Alla områden')

    expect(shownStreets()).toEqual([
      'Centrumgatan 1',
      'Centrumgatan 2',
      'Vasagatan 1',
      'Vasagatan 2',
      'Okändgatan 1',
    ])
    expect(tabText(PUBLICERA)).toBe('Publicera5')
    expect(tabText(SCHEMALAGDA)).toBe('Schemalagda3')
  })

  it('keeps the picked area when switching to Schemalagda', async () => {
    stubList({ content: ROWS })
    renderAt('/uthyrning/bostad')
    await screen.findByText('Okändgatan 1')

    pick('Område', 'Centrum')
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Flikar' })).getByRole(
        'link',
        { name: SCHEMALAGDA }
      )
    )

    await screen.findByText('Centrumgatan 3')
    expect(
      screen.getByRole('combobox', { name: 'Område' }).textContent
    ).toContain('Centrum')
    expect(shownStreets()).toEqual(['Centrumgatan 3'])
  })

  it('shows the filter row but no list or count on a stage tab', async () => {
    stubList({ content: ROWS })
    renderAt('/uthyrning/bostad/publicerat-nu')

    expect(await screen.findByRole('combobox', { name: 'Område' })).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Distrikt' })).toBeTruthy()
    expect(screen.getByText('Inget innehåll ännu')).toBeTruthy()
    // Wait for the list, so the other tabs have their counts.
    await within(screen.getByRole('navigation', { name: 'Flikar' })).findByText(
      '5'
    )
    expect(tabText(/^Publicerat nu/)).toBe('Publicerat nu')
  })

  it('says no listing matches when the filters leave nothing', async () => {
    stubList({ content: ROWS })
    renderAt('/uthyrning/bostad')
    await screen.findByText('Okändgatan 1')

    pick('Område', 'Centrum')
    pick('Distrikt', 'Norr')

    expect(screen.getByText('Inga annonser matchar filtren')).toBeTruthy()
    expect(
      screen.queryByText('Inga lediga lägenheter att publicera')
    ).toBeNull()
    expect(shownStreets()).toEqual([])
  })

  it('clears ticked rows when a filter changes', async () => {
    stubList({ content: ROWS })
    renderAt('/uthyrning/bostad')
    await screen.findByText('Okändgatan 1')

    fireEvent.click(screen.getByRole('checkbox', { name: 'Välj alla' }))
    expect(screen.getByText('5 valda')).toBeTruthy()

    pick('Område', 'Centrum')

    expect(screen.queryByText(/\d+ valda/)).toBeNull()
  })

  // guard: a failed request is an error, never "no matches".
  it('shows the error, not the empty-filter text, when the BFF fails', async () => {
    stubList({ error: 'get-availabilities-failed' }, 500)
    renderAt('/uthyrning/bostad?area=C1')

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Kunde inte nå uthyrningstjänsten.'
    )
    expect(screen.queryByText('Inga annonser matchar filtren')).toBeNull()
  })

  // guard: the filters belong to the Bostad page only (Q6).
  it('sets an open-ended start when one day is clicked in Publicerad', async () => {
    // Arrange
    stubList({ content: ROWS })
    const router = renderAt('/uthyrning/bostad')
    await screen.findByText('Okändgatan 1')

    // Act: open the period picker and click the 15th of the shown month.
    fireEvent.click(screen.getByRole('button', { name: /Publicerad/ }))
    const grid = await screen.findByRole('grid')
    const day = within(grid)
      .getAllByRole('button')
      .find((button) => button.textContent === '15')
    if (!day) throw new Error('no day 15 in the calendar')
    fireEvent.click(day)

    // Assert: only the start is set, so the period is open-ended.
    const search = new URLSearchParams(router.state.location.search)
    expect(search.get('publishedFrom')).toMatch(/^\d{4}-\d{2}-15$/)
    expect(search.has('publishedTo')).toBe(false)
  })

  it('shows "Rensa filter" only while a filter is set and clears them all', async () => {
    // Arrange
    stubList({ content: ROWS })
    renderAt('/uthyrning/bostad')
    await screen.findByText('Okändgatan 1')
    expect(screen.queryByRole('button', { name: 'Rensa filter' })).toBeNull()

    // Act
    pick('Område', 'Centrum')
    fireEvent.click(screen.getByRole('button', { name: 'Rensa filter' }))

    // Assert
    expect(tabText(PUBLICERA)).toBe('Publicera5')
    expect(tabText(SCHEMALAGDA)).toBe('Schemalagda3')
    expect(screen.queryByRole('button', { name: 'Rensa filter' })).toBeNull()
  })

  it('has no filter row on the Poängsatt page', () => {
    stubList({ content: ROWS })
    renderAt('/uthyrning/bostad/poangsatt')

    expect(screen.getByRole('heading', { name: 'Poängsatt' })).toBeTruthy()
    expect(screen.queryByRole('combobox', { name: 'Område' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Distrikt' })).toBeNull()
  })

  // UTH-384: the search box in the filter card.
  describe('search', () => {
    it('shows only the matching rows and counts "x av y" on both tabs', async () => {
      stubList({ content: ROWS })
      renderAt('/uthyrning/bostad')
      await screen.findByText('Okändgatan 1')

      type('vasa')

      await waitFor(() => expect(tabText(PUBLICERA)).toBe('Publicera2 av 5'))
      expect(tabText(SCHEMALAGDA)).toBe('Schemalagda2 av 3')
      expect(shownStreets()).toEqual(['Vasagatan 1', 'Vasagatan 2'])
    })

    it('keeps the box and the filtering when switching to Schemalagda', async () => {
      stubList({ content: ROWS })
      renderAt('/uthyrning/bostad')
      await screen.findByText('Okändgatan 1')
      type('vasa')
      await waitFor(() => expect(tabText(PUBLICERA)).toBe('Publicera2 av 5'))

      fireEvent.click(
        within(screen.getByRole('navigation', { name: 'Flikar' })).getByRole(
          'link',
          { name: SCHEMALAGDA }
        )
      )

      await screen.findByText('Vasagatan 3')
      expect(searchBox().value).toBe('vasa')
      expect(shownStreets()).toEqual(['Vasagatan 3', 'Vasagatan 4'])
    })

    it('fills the box from a link and filters by it', async () => {
      stubList({ content: ROWS })
      renderAt('/uthyrning/bostad?search=p1')

      await screen.findByText('Centrumgatan 1')
      expect(searchBox().value).toBe('p1')
      expect(shownStreets()).toEqual(['Centrumgatan 1'])
    })

    it('names the search when nothing matches it', async () => {
      stubList({ content: ROWS })
      renderAt('/uthyrning/bostad')
      await screen.findByText('Okändgatan 1')

      type('zzz')

      expect(
        await screen.findByText('Inga annonser matchar sökningen')
      ).toBeTruthy()
      expect(screen.queryByText('Inga annonser matchar filtren')).toBeNull()
      expect(shownStreets()).toEqual([])
    })

    it('empties the box and restores the plain counts with "Rensa filter"', async () => {
      // Arrange
      stubList({ content: ROWS })
      renderAt('/uthyrning/bostad')
      await screen.findByText('Okändgatan 1')
      type('vasa')
      await waitFor(() => expect(tabText(PUBLICERA)).toBe('Publicera2 av 5'))

      // Act: the button shows with only a search set.
      fireEvent.click(screen.getByRole('button', { name: 'Rensa filter' }))

      // Assert
      await waitFor(() => expect(tabText(PUBLICERA)).toBe('Publicera5'))
      expect(tabText(SCHEMALAGDA)).toBe('Schemalagda3')
      expect(searchBox().value).toBe('')
      expect(screen.queryByRole('button', { name: 'Rensa filter' })).toBeNull()
    })

    it('drops a search still being debounced on "Rensa filter"', async () => {
      // Arrange: an area from the link, so the button shows before any search.
      stubList({ content: ROWS })
      renderAt('/uthyrning/bostad?area=C1')
      await screen.findByText('Centrumgatan 1')

      // Act: clear right after typing, then let the 300 ms debounce pass.
      type('vasa')
      fireEvent.click(screen.getByRole('button', { name: 'Rensa filter' }))
      expect(searchBox().value).toBe('')
      await act(() => new Promise((resolve) => setTimeout(resolve, 500)))

      // Assert
      expect(searchBox().value).toBe('')
      expect(tabText(PUBLICERA)).toBe('Publicera5')
      expect(tabText(SCHEMALAGDA)).toBe('Schemalagda3')
    })

    it('clears ticked rows when the search changes', async () => {
      stubList({ content: ROWS })
      renderAt('/uthyrning/bostad')
      await screen.findByText('Okändgatan 1')
      fireEvent.click(screen.getByRole('checkbox', { name: 'Välj alla' }))
      expect(screen.getByText('5 valda')).toBeTruthy()

      type('vasa')

      await waitFor(() => expect(screen.queryByText(/\d+ valda/)).toBeNull())
    })

    it('shows the box on a stage tab', async () => {
      stubList({ content: ROWS })
      renderAt('/uthyrning/bostad/publicerat-nu')

      expect(
        await screen.findByRole('searchbox', { name: 'Sök annons' })
      ).toBeTruthy()
    })

    // guard: Poängsatt is not a Bostad list (I8).
    it('has no search box on the Poängsatt page', () => {
      stubList({ content: ROWS })
      renderAt('/uthyrning/bostad/poangsatt')

      expect(screen.getByRole('heading', { name: 'Poängsatt' })).toBeTruthy()
      expect(screen.queryByRole('searchbox', { name: 'Sök annons' })).toBeNull()
    })
  })
})
