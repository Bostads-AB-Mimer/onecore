import type { ReactNode } from 'react'
import { act, renderHook, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from '@onecore/ui'

import { LeasingHostProvider } from '../src/host/LeasingHostProvider'
import {
  listingNotesQueryKey,
  useAddListingNote,
  useRemoveListingNote,
  useUpdateListingNote,
} from '../src/pages/poangsatt/useListingNotes'
import { bffUrl, coreUrl, testUser } from './testUtils'

type Note = {
  id: number
  authorId: string
  authorName: string
  comment: string
  createdAt: string
  updatedAt: string | null
}

const buildNote = (overrides: Partial<Note> = {}): Note => ({
  id: 7,
  authorId: testUser.id,
  authorName: 'Anna Uthyrare',
  comment: 'Ringde Eva',
  createdAt: '2026-09-29T13:55:00.000Z',
  updatedAt: null,
  ...overrides,
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

/** Answers every request with a fresh copy of the response; records each. */
const stubFetch = (respond: () => Response) => {
  const calls: Request[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: Request | string, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init)
      calls.push(req.clone())
      return respond()
    })
  )
  return calls
}

const makeWrapper = (queryClient: QueryClient) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <LeasingHostProvider bffUrl={bffUrl} coreUrl={coreUrl} user={testUser}>
          {children}
          <Toaster />
        </LeasingHostProvider>
      </QueryClientProvider>
    )
  }

const makeQueryClient = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

afterEach(() => vi.unstubAllGlobals())

describe('useAddListingNote', () => {
  it('posts the text to the listing’s notes and marks the notes stale', async () => {
    // Arrange
    const calls = stubFetch(() => json({ content: buildNote() }, 201))
    const queryClient = makeQueryClient()
    queryClient.setQueryData(listingNotesQueryKey('42'), [])
    const { result } = renderHook(() => useAddListingNote('42'), {
      wrapper: makeWrapper(queryClient),
    })

    // Act
    await act(() => result.current.mutateAsync('Ringde Eva'))

    // Assert
    expect(calls[0].method).toBe('POST')
    expect(calls[0].url).toBe(`${bffUrl}/bostad/listings/42/notes`)
    expect(await calls[0].json()).toEqual({ comment: 'Ringde Eva' })
    await waitFor(() =>
      expect(
        queryClient.getQueryState(listingNotesQueryKey('42'))?.isInvalidated
      ).toBe(true)
    )
  })
})

describe('useUpdateListingNote', () => {
  it('marks the notes stale after an edit', async () => {
    // Arrange
    stubFetch(() => json({ content: buildNote({ comment: 'Ny' }) }))
    const queryClient = makeQueryClient()
    queryClient.setQueryData(listingNotesQueryKey('42'), [])
    const { result } = renderHook(() => useUpdateListingNote('42'), {
      wrapper: makeWrapper(queryClient),
    })

    // Act
    await act(() => result.current.mutateAsync({ noteId: 7, comment: 'Ny' }))

    // Assert
    await waitFor(() =>
      expect(
        queryClient.getQueryState(listingNotesQueryKey('42'))?.isInvalidated
      ).toBe(true)
    )
  })
})

describe('useRemoveListingNote', () => {
  it('shows a toast and keeps the cached notes when the BFF refuses', async () => {
    // Arrange
    const notes = [buildNote({ authorId: 'someone-else' })]
    stubFetch(() => json({ error: 'access-denied' }, 403))
    const queryClient = makeQueryClient()
    queryClient.setQueryData(listingNotesQueryKey('42'), notes)
    const { result } = renderHook(() => useRemoveListingNote('42'), {
      wrapper: makeWrapper(queryClient),
    })

    // Act
    act(() => result.current.mutate(7))

    // Assert
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(
      await screen.findByText('Du saknar behörighet till uthyrning.')
    ).toBeTruthy()
    expect(queryClient.getQueryData(listingNotesQueryKey('42'))).toEqual(notes)
  })
})
