import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { LeasingHostProvider } from '../src/host/LeasingHostProvider'
import { useUpdateListing } from '../src/pages/bostad/useUpdateListing'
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
