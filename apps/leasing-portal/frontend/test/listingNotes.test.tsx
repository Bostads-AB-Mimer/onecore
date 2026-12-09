import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'

import { ListingNotes } from '../src/pages/poangsatt/ListingNotes'
import { bffUrl, TestHost, testUser } from './testUtils'

type Note = {
  id: number
  authorId: string
  authorName: string
  comment: string
  createdAt: string
  updatedAt: string | null
  isPinned: boolean
}

const buildNote = (overrides: Partial<Note> = {}): Note => ({
  id: 7,
  authorId: testUser.id,
  authorName: 'Anna Uthyrare',
  comment: 'Tog bort Evas intresseanmälan',
  createdAt: '2026-09-29T13:55:00.000Z',
  updatedAt: null,
  isPinned: false,
  ...overrides,
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const notesUrl = `${bffUrl}/bostad/listings/42/notes`
const emptyText = 'Inga noteringar har lagts till för denna bostad ännu.'

/**
 * Answers GET of the notes with `notes` (or `getResponse`), and any write with
 * 200. Records every request so tests can check what was sent.
 */
const stubFetch = ({
  notes = [],
  getResponse,
}: {
  notes?: Note[]
  getResponse?: () => Response
}) => {
  const calls: Request[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: Request | string, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init)
      calls.push(req.clone())
      if (req.method === 'GET') {
        return getResponse ? getResponse() : json({ content: notes })
      }
      if (req.method === 'DELETE') return new Response(null, { status: 204 })
      return json({ content: notes[0] ?? buildNote() }, 200)
    })
  )
  return calls
}

/** Matches the innermost element whose whole text is `text`, across spans. */
const byText = (text: string) => (_: string, element: Element | null) =>
  element?.textContent === text &&
  Array.from(element.children).every((child) => child.textContent !== text)

const writes = (calls: Request[]) => calls.filter((c) => c.method !== 'GET')

const renderNotes = () =>
  render(
    <TestHost>
      <ListingNotes listingId="42" />
    </TestHost>
  )

const originalTimeZone = process.env.TZ

beforeEach(() => {
  // Times are shown in Swedish local time.
  process.env.TZ = 'Europe/Stockholm'
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-01T08:00:00.000Z'))
})

afterEach(() => {
  vi.useRealTimers()
  process.env.TZ = originalTimeZone
  vi.unstubAllGlobals()
})

describe('ListingNotes', () => {
  it('adds a note and closes the form', async () => {
    // Arrange
    const calls = stubFetch({ notes: [] })
    renderNotes()
    await screen.findByText(emptyText)

    // Act
    fireEvent.click(screen.getByRole('button', { name: /Ny notering/ }))
    fireEvent.change(
      screen.getByPlaceholderText('Skriv en notering om denna bostad...'),
      { target: { value: 'Ringde Eva' } }
    )
    fireEvent.click(screen.getByRole('button', { name: 'Spara' }))

    // Assert
    await waitFor(() => expect(writes(calls)).toHaveLength(1))
    const [post] = writes(calls)
    expect(post.method).toBe('POST')
    expect(post.url).toBe(notesUrl)
    expect(await post.json()).toEqual({ comment: 'Ringde Eva' })
    await waitFor(() =>
      expect(
        screen.queryByPlaceholderText('Skriv en notering om denna bostad...')
      ).toBeNull()
    )
  })

  it('offers edit and delete only on the user’s own notes', async () => {
    // Arrange
    stubFetch({
      notes: [
        buildNote({ id: 7, comment: 'Min notering' }),
        buildNote({
          id: 8,
          authorId: 'colleague-1',
          authorName: 'Bo Kollega',
          comment: 'Kollegans notering',
        }),
      ],
    })

    // Act
    renderNotes()
    await screen.findByText('Kollegans notering')

    // Assert
    expect(
      screen.getAllByRole('button', { name: 'Redigera notering' })
    ).toHaveLength(1)
    expect(
      screen.getAllByRole('button', { name: 'Ta bort notering' })
    ).toHaveLength(1)
  })

  it('deletes an own note only after the user confirms', async () => {
    // Arrange
    const calls = stubFetch({ notes: [buildNote({ id: 7 })] })
    renderNotes()
    await screen.findByText('Tog bort Evas intresseanmälan')

    // Act: open the dialog and cancel
    fireEvent.click(screen.getByRole('button', { name: 'Ta bort notering' }))
    const dialog = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Avbryt' }))

    // Assert: nothing sent
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(writes(calls)).toHaveLength(0)

    // Act: open again and confirm
    fireEvent.click(screen.getByRole('button', { name: 'Ta bort notering' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Ta bort' }))

    // Assert
    await waitFor(() => expect(writes(calls)).toHaveLength(1))
    const [del] = writes(calls)
    expect(del.method).toBe('DELETE')
    expect(del.url).toBe(`${notesUrl}/7`)
  })

  it('saves an edited own note with the new text', async () => {
    // Arrange
    const calls = stubFetch({ notes: [buildNote({ id: 7 })] })
    renderNotes()
    await screen.findByText('Tog bort Evas intresseanmälan')

    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Redigera notering' }))
    fireEvent.change(
      screen.getByDisplayValue('Tog bort Evas intresseanmälan'),
      { target: { value: 'Ny text' } }
    )
    fireEvent.click(screen.getByRole('button', { name: 'Spara' }))

    // Assert
    await waitFor(() => expect(writes(calls)).toHaveLength(1))
    const [put] = writes(calls)
    expect(put.method).toBe('PUT')
    expect(put.url).toBe(`${notesUrl}/7`)
    expect(await put.json()).toEqual({ comment: 'Ny text' })
  })

  it('marks an edited note as (redigerad)', async () => {
    // Arrange
    stubFetch({
      notes: [
        buildNote({ id: 7, updatedAt: '2026-09-29T14:10:00.000Z' }),
        buildNote({ id: 8, comment: 'Orörd notering' }),
      ],
    })

    // Act
    renderNotes()
    await screen.findByText('Orörd notering')

    // Assert
    expect(screen.getAllByText(/\(redigerad\)/)).toHaveLength(1)
    expect(
      screen.getByText(byText('2026-09-29 15:55 av Anna Uthyrare (redigerad)'))
    ).toBeTruthy()
  })

  it('keeps Spara disabled for a note of only spaces', async () => {
    // Arrange
    stubFetch({ notes: [] })
    renderNotes()
    await screen.findByText(emptyText)

    // Act
    fireEvent.click(screen.getByRole('button', { name: /Ny notering/ }))
    fireEvent.change(
      screen.getByPlaceholderText('Skriv en notering om denna bostad...'),
      { target: { value: '   ' } }
    )

    // Assert
    expect(
      screen.getByRole('button', { name: 'Spara' }).hasAttribute('disabled')
    ).toBe(true)
  })

  it('shows a load error in the card instead of the empty text', async () => {
    // Arrange
    stubFetch({
      getResponse: () => json({ error: 'comment-thread-unavailable' }, 502),
    })

    // Act
    renderNotes()

    // Assert
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Kunde inte nå uthyrningstjänsten.'
    )
    expect(screen.getByRole('heading', { name: 'Noteringar' })).toBeTruthy()
    expect(screen.queryByText(emptyText)).toBeNull()
  })

  it('offers a pin button on own and colleagues’ notes', async () => {
    // Arrange
    stubFetch({
      notes: [
        buildNote({ id: 7, comment: 'Min notering' }),
        buildNote({
          id: 8,
          authorId: 'colleague-1',
          authorName: 'Bo Kollega',
          comment: 'Kollegans notering',
        }),
      ],
    })

    // Act
    renderNotes()
    await screen.findByText('Kollegans notering')

    // Assert
    expect(
      screen.getAllByRole('button', { name: 'Pinna notering' })
    ).toHaveLength(2)
  })

  it('pins a colleague’s note when its pin button is clicked', async () => {
    // Arrange
    const calls = stubFetch({
      notes: [
        buildNote({
          id: 7,
          authorId: 'colleague-1',
          authorName: 'Bo Kollega',
          comment: 'Kollegans notering',
        }),
      ],
    })
    renderNotes()
    await screen.findByText('Kollegans notering')

    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Pinna notering' }))

    // Assert
    await waitFor(() => expect(writes(calls)).toHaveLength(1))
    const [put] = writes(calls)
    expect(put.method).toBe('PUT')
    expect(put.url).toBe(`${notesUrl}/7/pin`)
  })

  it('unpins a pinned note when Ta bort pin is clicked', async () => {
    // Arrange
    const calls = stubFetch({
      notes: [buildNote({ id: 7, isPinned: true })],
    })
    renderNotes()
    await screen.findByText('Tog bort Evas intresseanmälan')

    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Ta bort pin' }))

    // Assert
    await waitFor(() => expect(writes(calls)).toHaveLength(1))
    const [del] = writes(calls)
    expect(del.method).toBe('DELETE')
    expect(del.url).toBe(`${notesUrl}/7/pin`)
    expect(screen.queryByRole('button', { name: 'Pinna notering' })).toBeNull()
  })

  it('marks only the pinned note’s row with data-pinned="true"', async () => {
    // Arrange
    stubFetch({
      notes: [
        buildNote({ id: 7, comment: 'Pinnad notering', isPinned: true }),
        buildNote({ id: 8, comment: 'Vanlig notering' }),
      ],
    })

    // Act
    renderNotes()
    await screen.findByText('Vanlig notering')

    // Assert
    expect(
      screen.getByText('Pinnad notering').closest('li')?.dataset.pinned
    ).toBe('true')
    expect(
      screen.getByText('Vanlig notering').closest('li')?.dataset.pinned
    ).not.toBe('true')
  })

  it('says so when the listing has no notes', async () => {
    // Arrange
    stubFetch({ notes: [] })

    // Act
    renderNotes()

    // Assert
    expect(await screen.findByText(emptyText)).toBeTruthy()
  })
})
