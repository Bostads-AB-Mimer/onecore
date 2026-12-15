import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { addDays, format } from 'date-fns'
import { sv } from 'date-fns/locale'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom'

import { leasingRoutes } from '../src/pages/routes'
import { bffUrl, TestHost } from './testUtils'

// UTH-402: the Schemalagda tab on the Bostad page.

// Four days ahead, as leasing stores it: the picked day at UTC midnight.
const START_DAY = format(addDays(new Date(), 4), 'yyyy-MM-dd')
const START = new Date(`${START_DAY}T00:00:00.000Z`)

const listing = {
  id: 7,
  rentalObjectCode: '123-456-01-0101',
  status: 1, // Active, start date ahead: scheduled
  rentalRule: 'SCORED',
  listingCategory: 'APARTMENT',
  publishedFrom: START.toISOString(),
  publishedTo: null,
  reviewedAt: null,
  reviewedBy: null,
}

const scheduledApartment = {
  rentalObjectCode: '123-456-01-0101',
  address: {
    street: 'Trädgårdsgatan 19',
    street2: null,
    postalCode: '722 12',
    city: 'Västerås',
  },
  apartmentNumber: '1203',
  propertyCode: '123-456',
  propertyName: 'LINDAREN 2',
  buildingCode: '123-456-01',
  constructionYear: null,
  marketAreaCode: 'VAS',
  marketAreaName: 'Vasastan',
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
  listing,
  closedListingsSinceLastLease: 0,
  vacant: true,
}

// UTH-406: the apartment left the vacant list after it was scheduled.
const notVacantApartment = { ...scheduledApartment, vacant: false }

const draftApartment = {
  ...scheduledApartment,
  rentalObjectCode: '123-456-01-0102',
  address: { ...scheduledApartment.address, street: 'Kopparbergsvägen 3' },
  listing: null,
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

/** Answers GET vacant-apartments with `list`, any PATCH with `patched`. */
const stubBff = (list: Response, patched?: Response) => {
  const patches: Request[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: Request | string, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init)
      if (req.method === 'PATCH') {
        patches.push(req)
        return patched ?? json({ error: 'unexpected' }, 500)
      }
      return list
    })
  )
  return patches
}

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

const SCHEDULED_URL = '/uthyrning/bostad/schemalagda'

// Radix opens a dropdown on pointerdown or Enter, not on click; jsdom's
// pointer events don't open it, Enter does. The menu renders synchronously,
// so its items are read with getBy (a findBy* here stalls for seconds).
const openRowMenu = (street: string) => {
  const row = screen.getByText(street).closest('tr') as HTMLElement
  fireEvent.keyDown(
    within(row).getByRole('button', { name: 'Fler alternativ' }),
    { key: 'Enter' }
  )
}
const menuItem = (name: string) =>
  screen.getByText(name).closest('[role="menuitem"]') as HTMLElement

afterEach(() => vi.unstubAllGlobals())

describe('Schemalagda tab', () => {
  it('lists a scheduled listing with its start date and open end', async () => {
    stubBff(json({ content: [scheduledApartment, draftApartment] }))

    renderAt(SCHEDULED_URL)

    expect(await screen.findByText('Trädgårdsgatan 19')).toBeTruthy()
    expect(
      screen.getAllByRole('columnheader').map((h) => h.textContent)
    ).toEqual(
      expect.arrayContaining([
        'Adress',
        'Område',
        'Uthyrningsmetod',
        'Rum',
        'Yta',
        'Hyra',
        'Publicera från',
        'Publicera till',
      ])
    )
    expect(screen.getByText('Vasastan')).toBeTruthy()
    expect(screen.getByText(`Schemalagd ${START_DAY}`)).toBeTruthy()
    expect(screen.getByText('Tillsvidare')).toBeTruthy()
    // Only the scheduled listing, and no row selection here.
    expect(screen.queryByText('Kopparbergsvägen 3')).toBeNull()
    expect(screen.queryByRole('checkbox', { name: 'Välj alla' })).toBeNull()
  })

  it('shows an empty state when nothing is scheduled', async () => {
    stubBff(json({ content: [draftApartment] }))

    renderAt(SCHEDULED_URL)

    expect(await screen.findByText('Inga schemalagda annonser')).toBeTruthy()
  })

  it('shows a failed list as an error, not as an empty tab', async () => {
    stubBff(json({ error: 'get-availabilities-failed' }, 502))

    renderAt(SCHEDULED_URL)

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Kunde inte nå uthyrningstjänsten.'
    )
    expect(screen.queryByText('Inga schemalagda annonser')).toBeNull()
  })

  it('shows Förhandsgranska greyed out', async () => {
    stubBff(json({ content: [scheduledApartment] }))

    renderAt(SCHEDULED_URL)
    await screen.findByText('Trädgårdsgatan 19')
    openRowMenu('Trädgårdsgatan 19')

    expect(menuItem('Förhandsgranska').getAttribute('aria-disabled')).toBe(
      'true'
    )
  })

  it('opens Redigera annons with the scheduled date', async () => {
    stubBff(json({ content: [scheduledApartment] }))

    renderAt(SCHEDULED_URL)
    await screen.findByText('Trädgårdsgatan 19')
    openRowMenu('Trädgårdsgatan 19')
    fireEvent.click(menuItem('Redigera annons'))

    const dialog = await screen.findByRole('dialog', {
      name: 'Redigera Annons',
    })
    expect(
      within(dialog).getByText(format(START, 'd MMMM yyyy', { locale: sv }))
    ).toBeTruthy()
  })

  it('asks before cancelling and sends nothing when the user backs out', async () => {
    const patches = stubBff(json({ content: [scheduledApartment] }))

    renderAt(SCHEDULED_URL)
    await screen.findByText('Trädgårdsgatan 19')
    openRowMenu('Trädgårdsgatan 19')
    fireEvent.click(menuItem('Avbryt schemaläggning'))

    const confirm = await screen.findByRole('alertdialog')
    fireEvent.click(within(confirm).getByRole('button', { name: 'Avbryt' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(patches).toHaveLength(0)
    expect(screen.getByText('Trädgårdsgatan 19')).toBeTruthy()
  })

  it('cancels a schedule once confirmed and moves the listing back to Publicera as a draft', async () => {
    const patches = stubBff(
      json({ content: [scheduledApartment] }),
      json({ content: { ...listing, status: 5, publishedFrom: null } })
    )

    renderAt(SCHEDULED_URL)
    await screen.findByText('Trädgårdsgatan 19')
    openRowMenu('Trädgårdsgatan 19')
    fireEvent.click(menuItem('Avbryt schemaläggning'))

    // The confirm button's wording is the component's; it is the one that
    // is not "Avbryt".
    const confirm = await screen.findByRole('alertdialog')
    const confirmButton = within(confirm)
      .getAllByRole('button')
      .find((b) => b.textContent !== 'Avbryt') as HTMLElement
    fireEvent.click(confirmButton)

    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0].url).toBe(`${bffUrl}/bostad/listings/7`)
    expect(JSON.parse(await patches[0].text())).toEqual({ status: 5 })

    expect(await screen.findByText('Inga schemalagda annonser')).toBeTruthy()

    fireEvent.click(screen.getByRole('link', { name: /^Publicera( \d+)?$/ }))
    await screen.findByText('Trädgårdsgatan 19')
    openRowMenu('Trädgårdsgatan 19')
    fireEvent.click(menuItem('Redigera annons'))

    const dialog = await screen.findByRole('dialog', {
      name: 'Redigera Annons',
    })
    expect(within(dialog).getByText('Idag (omgående)')).toBeTruthy()
    expect(
      within(dialog).getByRole('button', { name: 'Spara utkast' })
    ).toBeTruthy()
  })

  it('marks a scheduled listing whose apartment is no longer vacant', async () => {
    stubBff(json({ content: [notVacantApartment] }))

    renderAt(SCHEDULED_URL)

    await screen.findByText('Trädgårdsgatan 19')
    const row = screen
      .getByText('Trädgårdsgatan 19')
      .closest('tr') as HTMLElement
    expect(within(row).getByText('Inte längre ledig')).toBeTruthy()
  })

  it('does not mark a scheduled listing whose apartment is still vacant', async () => {
    stubBff(json({ content: [scheduledApartment] }))

    renderAt(SCHEDULED_URL)

    await screen.findByText('Trädgårdsgatan 19')
    expect(screen.queryByText('Inte längre ledig')).toBeNull()
  })

  it('warns that a cancelled not-vacant listing leaves both tabs, and then it does', async () => {
    const patches = stubBff(
      json({ content: [notVacantApartment] }),
      json({ content: { ...listing, status: 5, publishedFrom: null } })
    )

    renderAt(SCHEDULED_URL)
    await screen.findByText('Trädgårdsgatan 19')
    openRowMenu('Trädgårdsgatan 19')
    fireEvent.click(menuItem('Avbryt schemaläggning'))

    const confirm = await screen.findByRole('alertdialog')
    expect(
      within(confirm).getByText(
        'Annonsen publiceras inte och sparas som utkast. Lägenheten är inte längre ledig, så den visas inte under Publicera.'
      )
    ).toBeTruthy()
    const confirmButton = within(confirm)
      .getAllByRole('button')
      .find((b) => b.textContent !== 'Avbryt') as HTMLElement
    fireEvent.click(confirmButton)

    await waitFor(() => expect(patches).toHaveLength(1))
    expect(JSON.parse(await patches[0].text())).toEqual({ status: 5 })
    expect(await screen.findByText('Inga schemalagda annonser')).toBeTruthy()

    fireEvent.click(screen.getByRole('link', { name: /^Publicera( \d+)?$/ }))
    expect(
      await screen.findByText('Inga lediga lägenheter att publicera')
    ).toBeTruthy()
    expect(screen.queryByText('Trädgårdsgatan 19')).toBeNull()
  })
})
