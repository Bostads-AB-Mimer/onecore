// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LeaseSearchResult } from '@/services/api/core/leaseSearchService'

import LeasesPage from './LeasesPage'

const useLeaseFiltersMock = vi.hoisted(() => vi.fn())

vi.mock('@/entities/lease', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/lease')>()),
  useLeaseFilters: useLeaseFiltersMock,
  useLeaseExports: () => ({ runningExport: undefined }),
  useStartLeaseExport: () => ({ isPending: false, mutate: vi.fn() }),
}))
vi.mock('@/features/lease-exports', () => ({
  useLeaseExportsSheet: () => ({ open: vi.fn() }),
}))
vi.mock('@/features/properties', () => ({
  usePropertySearch: () => async () => [],
}))
// The SMS and email modals load their schedule config on mount.
vi.mock('@/entities/dispatch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/dispatch')>()),
  useScheduleConfig: () => ({ data: undefined }),
}))
vi.mock('@/features/property-areas', () => ({
  useCostCenters: () => ({ data: [] }),
}))

;(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

// Only the fields the page renders; the rest of the schema is irrelevant here.
const lease = (leaseId: string) =>
  ({
    leaseId,
    status: 'Current',
    startDate: '2024-01-01',
    lastDebitDate: null,
    address: 'Testgatan 1',
    objectTypeCode: 'BALG',
    contacts: [],
  }) as unknown as LeaseSearchResult

const leases = [lease('100-001-01/1'), lease('100-001-02/1')]

function mockFilters(
  overrides: { leases?: LeaseSearchResult[]; searchParams?: object } = {}
) {
  useLeaseFiltersMock.mockReturnValue({
    leases: overrides.leases ?? leases,
    meta: { totalRecords: 30 },
    totalPages: 2,
    page: 1,
    pageSize: 25,
    setPage: vi.fn(),
    setPageSize: vi.fn(),
    searchInput: '',
    setSearchInput: vi.fn(),
    searchParams: overrides.searchParams ?? {},
    hasActiveFilters: false,
    clearFilters: vi.fn(),
    setFilterValue: vi.fn(),
    setFilterValues: vi.fn(),
    setDateRange: vi.fn(),
    setObjectAndParkingSpaceType: vi.fn(),
    selectedObjectTypes: [],
    selectedStatuses: [],
    selectedLeaseTypes: [],
    selectedTenantName: '',
    selectedProperties: [],
    selectedDistricts: [],
    selectedBuildingManagers: [],
    selectedParkingSpaceTypes: [],
    searchBuildingManagers: vi.fn(),
    loadParkingSpaceTypes: vi.fn(),
    handleSort: vi.fn(),
    isLoading: false,
    isFetching: false,
    error: null,
    failureCount: 0,
    failureReason: null,
  })
}

const withContacts = (
  leaseId: string,
  address: string,
  contacts: { contactCode: string; name: string }[]
) =>
  ({
    ...lease(leaseId),
    address,
    contacts: contacts.map((c) => ({ ...c, phone: '0700', email: null })),
  }) as unknown as LeaseSearchResult

let container: HTMLDivElement
let root: Root

function render(isMobile: boolean) {
  window.matchMedia = vi.fn().mockReturnValue({
    matches: isMobile,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })
  act(() => {
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(MemoryRouter, null, createElement(LeasesPage))
      )
    )
  })
}

const click = (element: Element | null | undefined) => {
  expect(element).toBeTruthy()
  act(() => (element as HTMLElement).click())
}

beforeEach(() => {
  mockFilters()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

describe('LeasesPage on a phone', () => {
  it('selects a lease from its card and shows the bulk actions', () => {
    render(true)

    expect(container.textContent).not.toContain('Skicka SMS')
    click(container.querySelector('[aria-label="Välj 100-001-02/1"]'))

    expect(container.textContent).toContain('1 valda')
    expect(container.textContent).toContain('Skicka SMS')
  })

  it('selects every hit with Välj alla', () => {
    render(true)

    const selectAll = Array.from(container.querySelectorAll('label')).find(
      (label) => label.textContent?.startsWith('Välj alla 30 träffar')
    )
    click(selectAll?.querySelector('button'))

    expect(container.textContent).toContain('30 valda')
    expect(
      container
        .querySelector('[aria-label="Välj 100-001-01/1"]')
        ?.getAttribute('data-state')
    ).toBe('checked')
  })

  it('shows Välj alla as partly selected when only some leases are', () => {
    render(true)

    click(container.querySelector('[aria-label="Välj 100-001-02/1"]'))

    const selectAll = Array.from(container.querySelectorAll('label')).find(
      (label) => label.textContent?.startsWith('Välj alla 30 träffar')
    )
    expect(selectAll?.querySelector('button')?.getAttribute('data-state')).toBe(
      'indeterminate'
    )
  })

  it('shows the phone-only Välj alla only on phones', () => {
    render(false)

    expect(container.textContent).not.toContain('Välj alla 30 träffar')
  })
})

const selectAllButton = () =>
  Array.from(container.querySelectorAll('label'))
    .find((label) => label.textContent?.startsWith('Välj alla 30 träffar'))
    ?.querySelector('button')

const showSelectedButton = () =>
  Array.from(container.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === 'Visa valda'
  )

describe('LeasesPage selection across searches', () => {
  const withTenants = [
    withContacts('200-001-01/1', 'Storgatan 5', [
      { contactCode: 'P1', name: 'Anna Svensson' },
      { contactCode: 'P2', name: 'Erik Berg' },
    ]),
    withContacts('200-001-02/1', 'Lillgatan 2', []),
  ]

  it('lists a selected lease as "leaseId, address" with its tenants', () => {
    mockFilters({ leases: withTenants })
    render(true)
    click(container.querySelector('[aria-label="Välj 200-001-01/1"]'))
    click(container.querySelector('[aria-label="Välj 200-001-02/1"]'))
    click(showSelectedButton())

    const list = container.querySelector('[aria-label="Valda"]')
    expect(list?.textContent).toContain('200-001-01/1, Storgatan 5')
    expect(list?.textContent).toContain('Anna Svensson (P1), Erik Berg (P2)')
    expect(list?.textContent).toContain('200-001-02/1, Lillgatan 2')
    expect(list?.textContent).toContain('Ingen hyresgäst')
  })

  it('unticks a lease in the results when it is removed from the list', () => {
    mockFilters({ leases: withTenants })
    render(true)
    click(container.querySelector('[aria-label="Välj 200-001-01/1"]'))
    click(showSelectedButton())

    click(
      container.querySelector(
        '[aria-label="Ta bort 200-001-01/1, Storgatan 5"]'
      )
    )

    expect(
      container
        .querySelector('[aria-label="Välj 200-001-01/1"]')
        ?.getAttribute('data-state')
    ).toBe('unchecked')
    expect(container.textContent).not.toContain('valda')
  })

  it('shows no Visa valda list in all-results mode', () => {
    render(true)
    click(container.querySelector('[aria-label="Välj 100-001-02/1"]'))
    expect(showSelectedButton()).toBeTruthy()

    click(selectAllButton())

    expect(container.textContent).not.toContain('valda')

    click(selectAllButton())

    expect(container.textContent).toContain('30 valda')
    expect(showSelectedButton()).toBeUndefined()
  })

  it('clears a lease ticked in an earlier search instead of replacing it on Välj alla', () => {
    mockFilters({ searchParams: { q: 'A' } })
    render(true)
    click(container.querySelector('[aria-label="Välj 100-001-02/1"]'))

    mockFilters({ searchParams: { q: 'X' }, leases: withTenants })
    render(true)
    expect(container.textContent).toContain('1 valda')

    click(selectAllButton())

    expect(container.textContent).not.toContain('valda')

    click(selectAllButton())

    expect(container.textContent).toContain('30 valda')
    expect(showSelectedButton()).toBeUndefined()
  })

  it('keeps Välj alla when searchParams is a new object with the same values', () => {
    mockFilters({ searchParams: { q: 'A' } })
    render(true)
    click(selectAllButton())

    mockFilters({ searchParams: { q: 'A' } })
    render(true)

    expect(container.textContent).toContain('30 valda')
  })

  it('clears Välj alla when the search text changes', () => {
    mockFilters({ searchParams: { q: 'A' } })
    render(true)
    click(selectAllButton())
    expect(container.textContent).toContain('30 valda')

    mockFilters({ searchParams: { q: 'B' } })
    render(true)

    expect(container.textContent).not.toContain('valda')
  })

  it('labels a lease without an address with its id only', () => {
    mockFilters({
      leases: [
        {
          ...withContacts('200-001-03/1', '', []),
          address: null,
        } as unknown as LeaseSearchResult,
      ],
    })
    render(true)
    click(container.querySelector('[aria-label="Välj 200-001-03/1"]'))
    click(showSelectedButton())

    expect(
      container.querySelector('[aria-label="Ta bort 200-001-03/1"]')
    ).toBeTruthy()
    expect(container.textContent).not.toContain('null')
  })

  it('shows the header Välj alla as partly selected when leases are ticked', () => {
    mockFilters({ searchParams: { q: 'A' } })
    render(false)
    click(container.querySelector('[aria-label="Välj 100-001-02/1"]'))

    mockFilters({ searchParams: { q: 'B' } })
    render(false)

    expect(
      container
        .querySelector('[aria-label="Välj alla"]')
        ?.getAttribute('data-state')
    ).toBe('indeterminate')
  })

  it('keeps Välj alla when only the sort changes', () => {
    mockFilters({
      searchParams: { q: 'A', sortBy: 'leaseId', sortOrder: 'asc' },
    })
    render(true)
    click(selectAllButton())

    mockFilters({
      searchParams: { q: 'A', sortBy: 'address', sortOrder: 'desc' },
    })
    render(true)

    expect(container.textContent).toContain('30 valda')
  })

  it('keeps ticked leases when the search text changes', () => {
    mockFilters({ searchParams: { q: 'A' } })
    render(true)
    click(container.querySelector('[aria-label="Välj 100-001-02/1"]'))

    mockFilters({ searchParams: { q: 'B' } })
    render(true)

    expect(container.textContent).toContain('1 valda')
    expect(
      container
        .querySelector('[aria-label="Välj 100-001-02/1"]')
        ?.getAttribute('data-state')
    ).toBe('checked')
  })
})
