import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { LeasingHostProvider } from '../src/host/LeasingHostProvider'
import { useUpdateListing } from '../src/pages/bostad/useUpdateListing'
import { vacantApartmentsQueryKey } from '../src/pages/bostad/useVacantApartments'
import { bostadListingQueryKey } from '../src/pages/poangsatt/useBostadListing'
import { bffUrl, coreUrl, testUser } from './testUtils'

const updatedListing = {
  id: 42,
  rentalObjectCode: '234-234-234-1009',
  publishedFrom: '2026-09-01T00:00:00.000Z',
  publishedTo: '2026-10-15T00:00:00.000Z',
  status: 1,
  rentalRule: 'SCORED',
  listingCategory: 'APARTMENT',
}

afterEach(() => vi.unstubAllGlobals())

describe('useUpdateListing', () => {
  it('marks the listing page stale after a save', async () => {
    // Arrange
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ content: updatedListing }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
      )
    )
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    queryClient.setQueryData(bostadListingQueryKey('42'), { id: 42 })
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <LeasingHostProvider bffUrl={bffUrl} coreUrl={coreUrl} user={testUser}>
          {children}
        </LeasingHostProvider>
      </QueryClientProvider>
    )
    const { result } = renderHook(() => useUpdateListing(), { wrapper })

    // Act
    await act(() =>
      result.current.mutateAsync({
        listingId: 42,
        publishedTo: updatedListing.publishedTo,
      })
    )

    // Assert
    await waitFor(() =>
      expect(
        queryClient.getQueryState(bostadListingQueryKey('42'))?.isInvalidated
      ).toBe(true)
    )
  })
})

// UTH-402: the Publicera and Schemalagda tabs share the vacant-apartments
// query, so a save patches that one cache for both.
describe('useUpdateListing and the vacant-apartments cache', () => {
  const apartment = (code: string, listingId: number) => ({
    rentalObjectCode: code,
    vacant: true,
    listing: {
      id: listingId,
      rentalObjectCode: code,
      status: 5,
      rentalRule: 'SCORED',
      listingCategory: 'APARTMENT',
      publishedFrom: null,
      publishedTo: null,
    },
  })

  const setup = (response: Response) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response)
    )
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    queryClient.setQueryData(vacantApartmentsQueryKey, [
      apartment('apt-42', 42),
      apartment('apt-43', 43),
    ])
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <LeasingHostProvider bffUrl={bffUrl} coreUrl={coreUrl} user={testUser}>
          {children}
        </LeasingHostProvider>
      </QueryClientProvider>
    )
    const { result } = renderHook(() => useUpdateListing(), { wrapper })
    return { queryClient, result }
  }

  const ok = (listing: object) =>
    new Response(JSON.stringify({ content: listing }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })

  const rows = (queryClient: QueryClient) =>
    queryClient.getQueryData<Array<{ listing: { id: number } | null }>>(
      vacantApartmentsQueryKey
    )

  it.each([
    [
      'keeps the row with the new listing when it is scheduled',
      { status: 1, publishedFrom: '2099-01-01T00:00:00.000Z' },
      true,
    ],
    // guard: published now leaves both tabs.
    [
      'drops the row when it is published now',
      { status: 1, publishedFrom: new Date(Date.now() - 60_000).toISOString() },
      false,
    ],
    // guard: a draft save (or a cancelled schedule) stays under Publicera.
    [
      'patches the row in place when it is a draft',
      { status: 5, publishedFrom: null },
      true,
    ],
  ])('%s', async (_, change, kept) => {
    const saved = { ...updatedListing, ...change }
    const { queryClient, result } = setup(ok(saved))

    await act(() => result.current.mutateAsync({ listingId: 42, ...change }))

    const after = rows(queryClient)
    expect(after?.map((r) => r.listing?.id)).toEqual(kept ? [42, 43] : [43])
    if (kept) expect(after?.[0].listing).toEqual(saved)
  })

  it('refetches the list when the listing was no longer scheduled', async () => {
    const { queryClient, result } = setup(
      new Response(JSON.stringify({ error: 'listing-not-scheduled' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      })
    )

    await act(async () => {
      await expect(
        result.current.mutateAsync({ listingId: 42, status: 5 })
      ).rejects.toMatchObject({ status: 409, code: 'listing-not-scheduled' })
    })

    await waitFor(() =>
      expect(
        queryClient.getQueryState(vacantApartmentsQueryKey)?.isInvalidated
      ).toBe(true)
    )
  })
})
