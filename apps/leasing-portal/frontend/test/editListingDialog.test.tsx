import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { Toaster } from '@onecore/ui'
import { format } from 'date-fns'
import { sv } from 'date-fns/locale'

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
  vacant: true,
}

// baseApartment's listing is SCORED, which needs an explicit end date (see
// requiresEndDate in the component) — tests unrelated to that rule use this
// instead so Spara utkast/Publicera aren't blocked by a validation error.
const apartmentWithEndDate: VacantApartment = {
  ...baseApartment,
  listing: {
    ...baseApartment.listing!,
    publishedTo: '2026-12-31T00:00:00.000Z',
  },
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
        <EditListingDialog
          apartment={apartmentWithEndDate}
          onClose={() => {}}
        />
      </TestHost>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Spara utkast' }))

    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0].url).toBe(`${bffUrl}/bostad/listings/1`)
    const body = await bodyOf(calls[0])
    expect(body.status).toBeUndefined()
    // Never touched this session, so left out entirely rather than sent as
    // null — nothing to persist, and nothing stored to accidentally clear.
    expect(body.publishedFrom).toBeUndefined()
    expect(body.rentalRule).toBe('SCORED')
  })

  it('leaves an already-passed stored start date untouched when saving an unrelated draft edit', async () => {
    const apartment: VacantApartment = {
      ...apartmentWithEndDate,
      listing: {
        ...apartmentWithEndDate.listing!,
        publishedFrom: '2020-01-01T00:00:00.000Z',
      },
    }
    const calls = stubFetch(json({ content: { ...apartment.listing } }))

    render(
      <TestHost>
        <EditListingDialog apartment={apartment} onClose={() => {}} />
      </TestHost>
    )

    // defaultValues() treats the passed date as "publish now" for display
    // (see isFutureDate), but the user never touched the field — a draft
    // save must not turn that display choice into clearing the stored date.
    fireEvent.click(screen.getByRole('button', { name: 'Spara utkast' }))

    await waitFor(() => expect(calls).toHaveLength(1))
    const body = await bodyOf(calls[0])
    expect(body.publishedFrom).toBeUndefined()
  })

  it('publishes immediately by default once confirmed', async () => {
    const calls = stubFetch(json({ content: { ...baseApartment.listing } }))

    render(
      <TestHost>
        <EditListingDialog
          apartment={apartmentWithEndDate}
          onClose={() => {}}
        />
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
        <EditListingDialog
          apartment={apartmentWithEndDate}
          onClose={() => {}}
        />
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
    const tillsvidare = () =>
      screen.getByLabelText(
        'Publicera tillsvidare (inget slutdatum)'
      ) as HTMLButtonElement
    const tillsvidareChecked = () =>
      tillsvidare().getAttribute('aria-checked') === 'true'

    // baseApartment's listing is SCORED (Köpoäng) — defaults to an explicit
    // end date, but either rule can still choose "tillsvidare" (not a hard
    // rule, see requiresEndDate), so it's never disabled.
    expect(tillsvidareChecked()).toBe(false)
    expect(tillsvidare().disabled).toBe(false)

    fireEvent.click(screen.getByLabelText('Poängfri'))
    expect(tillsvidareChecked()).toBe(true)

    fireEvent.click(screen.getByLabelText('Köpoäng'))
    expect(tillsvidareChecked()).toBe(false)
  })

  it('allows Köpoäng to publish until further notice too', async () => {
    const calls = stubFetch(json({ content: { ...baseApartment.listing } }))

    render(
      <TestHost>
        <EditListingDialog apartment={baseApartment} onClose={() => {}} />
      </TestHost>
    )

    fireEvent.click(
      screen.getByLabelText('Publicera tillsvidare (inget slutdatum)')
    )
    fireEvent.click(screen.getByRole('button', { name: 'Spara utkast' }))

    await waitFor(() => expect(calls).toHaveLength(1))
    const body = await bodyOf(calls[0])
    expect(body.rentalRule).toBe('SCORED')
    expect(body.publishedTo).toBeNull()
  })

  it('blocks saving or publishing without an end date or tillsvidare checked', async () => {
    const calls = stubFetch(json({ content: {} }))
    const message = 'Välj ett slutdatum, eller publicera tillsvidare.'

    render(
      <TestHost>
        <EditListingDialog apartment={baseApartment} onClose={() => {}} />
      </TestHost>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Spara utkast' }))
    expect(await screen.findByText(message)).toBeTruthy()
    expect(calls).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Publicera' }))
    expect(await screen.findByText(message)).toBeTruthy()
    expect(screen.queryByText('Publicera annons?')).toBeNull()
    expect(calls).toHaveLength(0)
  })

  it('clears the end-date error once tillsvidare is checked', async () => {
    stubFetch(json({ content: {} }))
    const message = 'Välj ett slutdatum, eller publicera tillsvidare.'

    render(
      <TestHost>
        <EditListingDialog apartment={baseApartment} onClose={() => {}} />
      </TestHost>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Spara utkast' }))
    await screen.findByText(message)

    fireEvent.click(
      screen.getByLabelText('Publicera tillsvidare (inget slutdatum)')
    )
    await waitFor(() => expect(screen.queryByText(message)).toBeNull())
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

  // UTH-402: Redigera annons opened from Schemalagda. A scheduled listing is
  // already Active, so saving keeps it scheduled instead of making a draft.
  describe('on a scheduled listing', () => {
    const start = new Date()
    start.setDate(start.getDate() + 7)
    const scheduledApartment: VacantApartment = {
      ...apartmentWithEndDate,
      listing: {
        ...apartmentWithEndDate.listing!,
        status: 1,
        publishedFrom: start.toISOString(),
      },
    }

    // Text queries, not role queries: with the date popover open, every
    // getByRole walks the whole dialog and takes seconds in jsdom.
    const clearStartDate = () => {
      fireEvent.click(
        screen.getByText(format(start, 'd MMMM yyyy', { locale: sv }))
      )
      fireEvent.click(screen.getByText('Publicera omgående'))
      // Close the popover the way a user would before using the footer;
      // with it still open, focus handling stalls jsdom.
      fireEvent.keyDown(document.activeElement ?? document.body, {
        key: 'Escape',
      })
    }

    it('saves with "Spara", keeping it scheduled', async () => {
      const calls = stubFetch(
        json({ content: { ...scheduledApartment.listing } })
      )

      render(
        <TestHost>
          <EditListingDialog
            apartment={scheduledApartment}
            onClose={() => {}}
          />
          <Toaster />
        </TestHost>
      )

      expect(screen.queryByText('Spara utkast')).toBeNull()
      fireEvent.click(screen.getByText('Spara'))

      await waitFor(() => expect(calls).toHaveLength(1))
      const body = await bodyOf(calls[0])
      expect(body.status).toBeUndefined()
      expect(await screen.findByText('Annonsen sparad')).toBeTruthy()
    })

    // UTH-406: the apartment left the vacant list after it was scheduled.
    const footerButton = (text: string | RegExp) =>
      screen.getByText(text).closest('button') as HTMLButtonElement

    it('disables "Spara" and "Schemalägg" with a reason when the apartment is no longer vacant', async () => {
      const calls = stubFetch(json({ content: {} }))

      render(
        <TestHost>
          <EditListingDialog
            apartment={{ ...scheduledApartment, vacant: false }}
            onClose={() => {}}
          />
        </TestHost>
      )

      expect(footerButton('Spara').disabled).toBe(true)
      expect(footerButton(/^Schemalägg /).disabled).toBe(true)
      expect(screen.getByText('Lägenheten är inte längre ledig')).toBeTruthy()

      fireEvent.click(footerButton('Spara'))
      fireEvent.click(footerButton(/^Schemalägg /))
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(calls).toHaveLength(0)
    })

    // guard: a vacant apartment keeps both actions.
    it('keeps "Spara" and "Schemalägg" enabled without a reason while the apartment is vacant', () => {
      stubFetch(json({ content: {} }))

      render(
        <TestHost>
          <EditListingDialog
            apartment={scheduledApartment}
            onClose={() => {}}
          />
        </TestHost>
      )

      expect(footerButton('Spara').disabled).toBe(false)
      expect(footerButton(/^Schemalägg /).disabled).toBe(false)
      expect(screen.queryByText('Lägenheten är inte längre ledig')).toBeNull()
    })

    // guard: only the two buttons are blocked; editing and closing still work.
    it('still asks before discarding edits when the apartment is no longer vacant', async () => {
      stubFetch(json({ content: {} }))
      const onClose = vi.fn()

      render(
        <TestHost>
          <EditListingDialog
            apartment={{ ...scheduledApartment, vacant: false }}
            onClose={onClose}
          />
        </TestHost>
      )

      fireEvent.click(screen.getByLabelText('Poängfri'))
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))

      expect(onClose).not.toHaveBeenCalled()
      expect(await screen.findByText('Stäng utan att spara?')).toBeTruthy()
    })

    it('blocks "Spara" once the start date is cleared', async () => {
      const calls = stubFetch(json({ content: {} }))

      render(
        <TestHost>
          <EditListingDialog
            apartment={scheduledApartment}
            onClose={() => {}}
          />
        </TestHost>
      )

      clearStartDate()
      fireEvent.click(screen.getByText('Spara'))

      expect(
        await screen.findByText('Välj ett datum, eller publicera nu.')
      ).toBeTruthy()
      expect(calls).toHaveLength(0)
    })

    // Today means "live now": that must go through Publicera's confirmation,
    // not a plain save.
    it('blocks "Spara" when the start date is moved to today', async () => {
      const calls = stubFetch(json({ content: {} }))

      render(
        <TestHost>
          <EditListingDialog
            apartment={scheduledApartment}
            onClose={() => {}}
          />
        </TestHost>
      )

      fireEvent.click(
        screen.getByText(format(start, 'd MMMM yyyy', { locale: sv }))
      )
      // The calendar opens on the scheduled month; step back if today is in
      // the month before.
      const todayButton = () =>
        document.querySelector<HTMLButtonElement>('[data-today="true"] button')
      if (!todayButton()) {
        const previous = document.querySelector<HTMLButtonElement>(
          '[class*="button_previous"]'
        )
        // The previous-month control always renders in react-day-picker.
        fireEvent.click(previous as HTMLButtonElement)
      }
      fireEvent.click(todayButton() as HTMLButtonElement)
      fireEvent.keyDown(document.activeElement ?? document.body, {
        key: 'Escape',
      })
      fireEvent.click(screen.getByText('Spara'))

      expect(
        await screen.findByText('Välj ett datum, eller publicera nu.')
      ).toBeTruthy()
      expect(calls).toHaveLength(0)
    })
  })
})
