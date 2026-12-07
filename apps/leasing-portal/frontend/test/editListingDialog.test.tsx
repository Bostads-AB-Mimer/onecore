import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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
  it('recommends Köpoäng when the apartment has not been published since its last lease', () => {
    const calls = stubFetch(json({ content: {} }))

    render(
      <TestHost>
        <EditListingDialog apartment={baseApartment} onClose={() => {}} />
      </TestHost>
    )

    expect(screen.getByText(/därför föreslås Köpoäng/)).toBeTruthy()
    expect(calls).toHaveLength(0)
  })

  it('recommends Poängfri once an earlier round has closed without a tenant', () => {
    stubFetch(json({ content: {} }))

    render(
      <TestHost>
        <EditListingDialog
          apartment={{ ...baseApartment, closedListingsSinceLastLease: 1 }}
          onClose={() => {}}
        />
      </TestHost>
    )

    expect(screen.getByText(/därför föreslås Poängfri/)).toBeTruthy()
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

  it('publishes immediately by default', async () => {
    const calls = stubFetch(json({ content: { ...baseApartment.listing } }))

    render(
      <TestHost>
        <EditListingDialog apartment={baseApartment} onClose={() => {}} />
      </TestHost>
    )

    expect(screen.getByText('Publicera')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Publicera' }))

    await waitFor(() => expect(calls).toHaveLength(1))
    const body = await bodyOf(calls[0])
    expect(body.status).toBe(1)
    // Same formatting the component itself uses (local day), not a UTC slice
    // of toISOString — those disagree near midnight depending on timezone.
    expect(body.publishedFrom).toBe(format(new Date(), 'yyyy-MM-dd'))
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

  it('switches to scheduling once a later date is chosen', () => {
    stubFetch(json({ content: {} }))

    render(
      <TestHost>
        <EditListingDialog apartment={baseApartment} onClose={() => {}} />
      </TestHost>
    )

    fireEvent.click(screen.getByLabelText('Välj ett senare datum'))

    // The label only switches to "Schemalägg <date>" once a date is actually
    // picked — not just because "later date" is checked.
    expect(screen.getByRole('button', { name: 'Publicera' })).toBeTruthy()
    expect(screen.getByText('Välj publiceringsdatum')).toBeTruthy()
  })
})
