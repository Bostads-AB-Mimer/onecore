import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { format } from 'date-fns'

import { EditListingDialog } from '../src/pages/bostad/EditListingDialog'
import type { VacantApartment } from '../src/pages/bostad/useVacantApartments'
import { bffUrl, TestHost } from './testUtils'

const baseApartment: VacantApartment = {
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
  constructionYear: 1950,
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
  vacantFrom: '2026-10-22T00:00:00.000Z',
  block: null,
  listing: {
    id: 1,
    rentalObjectCode: '123-456-01-0101',
    status: 5,
    rentalRule: 'SCORED',
    listingCategory: 'APARTMENT',
  },
  closedListingsSinceLastLease: 0,
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const stubFetch = (response: Response) => {
  const calls: Request[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: Request | string, init?: RequestInit) => {
      calls.push(input instanceof Request ? input : new Request(input, init))
      return response
    })
  )
  return calls
}

const bodyOf = async (call: Request) => JSON.parse(await call.text())

afterEach(() => vi.unstubAllGlobals())

describe('EditListingDialog', () => {
  it('preselects Köpoäng when the apartment has not been published since its last lease', () => {
    const calls = stubFetch(json({ content: {} }))

    render(
      <TestHost>
        <EditListingDialog apartment={baseApartment} onClose={() => {}} />
      </TestHost>
    )

    expect((screen.getByLabelText('Köpoäng') as HTMLInputElement).checked).toBe(
      true
    )
    expect(calls).toHaveLength(0)
  })

  it('preselects Poängfri once an earlier round has closed without a tenant', () => {
    stubFetch(json({ content: {} }))

    render(
      <TestHost>
        <EditListingDialog
          apartment={{
            ...baseApartment,
            // No stored rule yet, so the recommendation decides.
            listing: null,
            closedListingsSinceLastLease: 1,
          }}
          onClose={() => {}}
        />
      </TestHost>
    )

    expect(
      (screen.getByLabelText('Poängfri') as HTMLInputElement).checked
    ).toBe(true)
  })

  it('saves as a draft without publishing', async () => {
    const calls = stubFetch(json({ content: { ...baseApartment.listing } }))

    render(
      <TestHost>
        <EditListingDialog apartment={baseApartment} onClose={() => {}} />
      </TestHost>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Spara utkast' }))

    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0].url).toBe(`${bffUrl}/bostad/listings/1`)
    const body = await bodyOf(calls[0])
    expect(body.status).toBeUndefined()
    expect(body.publishedFrom).toBeUndefined()
    expect(body.rentalRule).toBe('SCORED')
  })

  it('publishes immediately by default once confirmed', async () => {
    const calls = stubFetch(json({ content: { ...baseApartment.listing } }))

    render(
      <TestHost>
        <EditListingDialog apartment={baseApartment} onClose={() => {}} />
      </TestHost>
    )

    expect(screen.getByText('Publicera')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Publicera' }))
    fireEvent.click(
      await screen.findByRole('button', { name: 'Ja, publicera' })
    )

    await waitFor(() => expect(calls).toHaveLength(1))
    const body = await bodyOf(calls[0])
    expect(body.status).toBe(1)
    // Same formatting the component itself uses (local day), not a UTC slice
    // of toISOString — those disagree near midnight depending on timezone.
    expect(body.publishedFrom).toBe(format(new Date(), 'yyyy-MM-dd'))
  })

  it('asks for confirmation before publishing, and does not publish until confirmed', async () => {
    const calls = stubFetch(json({ content: {} }))

    render(
      <TestHost>
        <EditListingDialog apartment={baseApartment} onClose={() => {}} />
      </TestHost>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Publicera' }))
    expect(await screen.findByText('Publicera annons?')).toBeTruthy()
    expect(calls).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Avbryt' }))
    await waitFor(() =>
      expect(screen.queryByText('Publicera annons?')).toBeNull()
    )
    expect(calls).toHaveLength(0)
  })

  it('closes the dialog immediately when there are no unsaved changes', () => {
    stubFetch(json({ content: {} }))
    const onClose = vi.fn()

    render(
      <TestHost>
        <EditListingDialog apartment={baseApartment} onClose={onClose} />
      </TestHost>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('confirms before discarding unsaved changes on close', async () => {
    stubFetch(json({ content: {} }))
    const onClose = vi.fn()

    render(
      <TestHost>
        <EditListingDialog apartment={baseApartment} onClose={onClose} />
      </TestHost>
    )

    fireEvent.click(screen.getByLabelText('Poängfri'))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    expect(onClose).not.toHaveBeenCalled()
    expect(await screen.findByText('Stäng utan att spara?')).toBeTruthy()

    fireEvent.click(
      screen.getByRole('button', { name: 'Stäng utan att spara' })
    )
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('only defaults "Publicera tillsvidare" for Poängfri, not Köpoäng', () => {
    stubFetch(json({ content: {} }))

    render(
      <TestHost>
        <EditListingDialog apartment={baseApartment} onClose={() => {}} />
      </TestHost>
    )

    // Radix's Checkbox renders a button with aria-checked, not a native
    // input, so there is no .checked to read.
    const tillsvidareChecked = () =>
      screen
        .getByLabelText('Publicera tillsvidare (inget slutdatum)')
        .getAttribute('aria-checked') === 'true'

    // baseApartment's listing is SCORED (Köpoäng) — needs an explicit end date.
    expect(tillsvidareChecked()).toBe(false)

    fireEvent.click(screen.getByLabelText('Poängfri'))
    expect(tillsvidareChecked()).toBe(true)

    fireEvent.click(screen.getByLabelText('Köpoäng'))
    expect(tillsvidareChecked()).toBe(false)
  })

  it('publishes immediately until a later date is chosen', () => {
    stubFetch(json({ content: {} }))

    render(
      <TestHost>
        <EditListingDialog apartment={baseApartment} onClose={() => {}} />
      </TestHost>
    )

    expect(screen.getByText('Idag (omgående)')).toBeTruthy()
    expect(screen.queryByLabelText('Välj ett senare datum')).toBeNull()
    expect(screen.getByRole('button', { name: 'Publicera' })).toBeTruthy()
  })

  it('schedules when the listing already has a future start date', () => {
    stubFetch(json({ content: {} }))
    const start = new Date()
    start.setDate(start.getDate() + 7)

    render(
      <TestHost>
        <EditListingDialog
          apartment={{
            ...baseApartment,
            listing: {
              ...baseApartment.listing!,
              publishedFrom: start.toISOString(),
            },
          }}
          onClose={() => {}}
        />
      </TestHost>
    )

    expect(
      screen.getByRole('button', {
        name: `Schemalägg ${format(start, 'yyyy-MM-dd')}`,
      })
    ).toBeTruthy()
  })

  it('treats a start date that has already passed as publishing now', () => {
    stubFetch(json({ content: {} }))

    render(
      <TestHost>
        <EditListingDialog
          apartment={{
            ...baseApartment,
            listing: {
              ...baseApartment.listing!,
              publishedFrom: '2020-01-01T00:00:00.000Z',
            },
          }}
          onClose={() => {}}
        />
      </TestHost>
    )

    expect(screen.getByText('Idag (omgående)')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Publicera' })).toBeTruthy()
  })

  it('does not allow picking a start date in the past', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 15, 12) })
    try {
      stubFetch(json({ content: {} }))

      render(
        <TestHost>
          <EditListingDialog apartment={baseApartment} onClose={() => {}} />
        </TestHost>
      )

      fireEvent.click(screen.getByText('Idag (omgående)'))

      // The popover is portalled, so look the days up inside its grid.
      const grid = screen.getByRole('grid', { hidden: true })
      const day = (n: string) =>
        within(grid).getByText(n).closest('button') as HTMLButtonElement
      expect(day('14').disabled).toBe(true)
      expect(day('16').disabled).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not allow an end date before the chosen start date', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 15, 12) })
    try {
      stubFetch(json({ content: {} }))
      const start = new Date(2026, 11, 20)

      render(
        <TestHost>
          <EditListingDialog
            apartment={{
              ...baseApartment,
              listing: {
                ...baseApartment.listing!,
                publishedFrom: start.toISOString(),
              },
            }}
            onClose={() => {}}
          />
        </TestHost>
      )

      fireEvent.click(screen.getByText('Välj slutdatum'))

      const grid = screen.getByRole('grid', { hidden: true })
      const day = (n: string) =>
        within(grid).getByText(n).closest('button') as HTMLButtonElement
      expect(day('19').disabled).toBe(true)
      expect(day('20').disabled).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})
