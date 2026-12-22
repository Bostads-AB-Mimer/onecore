import { act, renderHook } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'

import {
  filterVacantApartments,
  vacantApartmentFilterOptions,
  type BostadFilters,
} from '../src/pages/bostad/filters'
import { useBostadFilters } from '../src/pages/bostad/useBostadFilters'
import type { VacantApartment } from '../src/pages/bostad/useVacantApartments'

// UTH-405: the filter row on the Bostad page.

const apartment = (
  rentalObjectCode: string,
  {
    area = null,
    district = null,
    publishedFrom,
  }: {
    area?: { code: string; name: string } | null
    district?: string | null
    // undefined: no listing at all; null: a draft without Publicera från
    publishedFrom?: string | null
  } = {}
): VacantApartment => ({
  rentalObjectCode,
  address: {
    street: `Gatan ${rentalObjectCode}`,
    street2: null,
    postalCode: '722 12',
    city: 'Västerås',
  },
  apartmentNumber: '1203',
  propertyCode: '123-456',
  propertyName: 'LINDAREN 2',
  buildingCode: '123-456-01',
  constructionYear: null,
  marketAreaCode: area?.code ?? null,
  marketAreaName: area?.name ?? null,
  district,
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
  listing:
    publishedFrom === undefined
      ? null
      : {
          id: 1,
          rentalObjectCode,
          status: publishedFrom === null ? 5 : 1,
          rentalRule: 'SCORED',
          listingCategory: 'APARTMENT',
          publishedFrom,
          publishedTo: null,
        },
  closedListingsSinceLastLease: 0,
})

const NO_FILTERS: BostadFilters = {
  area: null,
  district: null,
  publishedFrom: null,
  publishedTo: null,
}
const filters = (set: Partial<BostadFilters>): BostadFilters => ({
  ...NO_FILTERS,
  ...set,
})

const codes = (rows: VacantApartment[]) => rows.map((r) => r.rentalObjectCode)

const CENTRUM = { code: 'C1', name: 'Centrum' }
const VASASTAN = { code: 'VAS', name: 'Vasastan' }

const placedRows = [
  apartment('centrum-mitt', { area: CENTRUM, district: 'Mitt' }),
  apartment('centrum-norr', { area: CENTRUM, district: 'Norr' }),
  apartment('vasastan-mitt', { area: VASASTAN, district: 'Mitt' }),
  apartment('nowhere'),
]

describe('filterVacantApartments by area and district', () => {
  it.each<[string, Partial<BostadFilters>, string[]]>([
    ['an area', { area: 'C1' }, ['centrum-mitt', 'centrum-norr']],
    ['a district', { district: 'Mitt' }, ['centrum-mitt', 'vasastan-mitt']],
    [
      'an area and a district',
      { area: 'C1', district: 'Mitt' },
      ['centrum-mitt'],
    ],
    [
      'nothing, including rows with no area or district',
      {},
      ['centrum-mitt', 'centrum-norr', 'vasastan-mitt', 'nowhere'],
    ],
  ])('keeps the rows matching %s', (_, set, expected) => {
    expect(codes(filterVacantApartments(placedRows, filters(set)))).toEqual(
      expected
    )
  })
})

describe('filterVacantApartments by Publicerad', () => {
  // Publicera från as instants; the filter compares whole Stockholm days
  // (UTC+1 in winter), both ends inclusive.
  const datedRows = [
    apartment('nov-30-late', { publishedFrom: '2026-11-30T22:59:00.000Z' }),
    apartment('dec-01-midnight', {
      publishedFrom: '2026-11-30T23:00:00.000Z',
    }),
    apartment('dec-01', { publishedFrom: '2026-12-01T00:00:00.000Z' }),
    apartment('dec-31', { publishedFrom: '2026-12-31T00:00:00.000Z' }),
    apartment('dec-31-late', { publishedFrom: '2026-12-31T22:59:00.000Z' }),
    apartment('jan-01-midnight', {
      publishedFrom: '2026-12-31T23:00:00.000Z',
    }),
    apartment('next-summer', { publishedFrom: '2027-06-01T00:00:00.000Z' }),
    apartment('no-listing'),
    apartment('draft-without-date', { publishedFrom: null }),
  ]

  it.each<[string, Partial<BostadFilters>, string[]]>([
    [
      'from 2026-12-01 to 2026-12-31',
      { publishedFrom: '2026-12-01', publishedTo: '2026-12-31' },
      ['dec-01-midnight', 'dec-01', 'dec-31', 'dec-31-late'],
    ],
    [
      'from 2026-12-01 with no end',
      { publishedFrom: '2026-12-01' },
      [
        'dec-01-midnight',
        'dec-01',
        'dec-31',
        'dec-31-late',
        'jan-01-midnight',
        'next-summer',
      ],
    ],
  ])('keeps the rows published %s', (_, set, expected) => {
    expect(codes(filterVacantApartments(datedRows, filters(set)))).toEqual(
      expected
    )
  })
})

describe('vacantApartmentFilterOptions', () => {
  it('lists each area and district once, in Swedish order', () => {
    const rows = [
      apartment('1', { area: { code: 'O1', name: 'Öster' }, district: 'Öst' }),
      apartment('2', { area: CENTRUM, district: 'Mitt' }),
      apartment('3', {
        area: { code: 'A1', name: 'Åkerby' },
        district: 'Åsen',
      }),
      apartment('4', { area: CENTRUM, district: 'Mitt' }),
      apartment('5', {
        area: { code: 'V1', name: 'Västerås' },
        district: 'Norr',
      }),
      apartment('6'),
    ]

    expect(vacantApartmentFilterOptions(rows)).toEqual({
      areas: [
        { code: 'C1', name: 'Centrum' },
        { code: 'V1', name: 'Västerås' },
        { code: 'A1', name: 'Åkerby' },
        { code: 'O1', name: 'Öster' },
      ],
      districts: ['Mitt', 'Norr', 'Åsen', 'Öst'],
    })
  })
})

describe('useBostadFilters', () => {
  const renderAt = (url: string) =>
    renderHook(() => ({ ...useBostadFilters(), location: useLocation() }), {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(MemoryRouter, { initialEntries: [url] }, children),
    })

  const params = (search: string) => new URLSearchParams(search)

  it('puts a picked area in the URL, drops page and stays on the tab', () => {
    const { result } = renderAt(
      '/uthyrning/bostad/schemalagda?page=3&district=Mitt'
    )

    act(() => result.current.setFilter('area', 'C1'))

    expect(result.current.location.pathname).toBe(
      '/uthyrning/bostad/schemalagda'
    )
    const search = params(result.current.location.search)
    expect(search.get('area')).toBe('C1')
    expect(search.get('district')).toBe('Mitt')
    expect(search.has('page')).toBe(false)
    expect(result.current.filters).toEqual({
      area: 'C1',
      district: 'Mitt',
      publishedFrom: null,
      publishedTo: null,
    })
  })

  it('removes the param when the area is reset', () => {
    const { result } = renderAt('/uthyrning/bostad?area=C1&district=Mitt')

    act(() => result.current.setFilter('area', null))

    const search = params(result.current.location.search)
    expect(search.has('area')).toBe(false)
    expect(search.get('district')).toBe('Mitt')
    expect(result.current.filters.area).toBeNull()
  })

  it('keeps both ends when the period is set in one event', () => {
    // Arrange
    const { result } = renderAt('/uthyrning/bostad?publishedTo=2026-12-31')

    // Act: the Publicerad picker sets both ends in one click handler.
    act(() => {
      result.current.setFilter('publishedFrom', '2026-12-15')
      result.current.setFilter('publishedTo', null)
    })

    // Assert
    const search = params(result.current.location.search)
    expect(search.get('publishedFrom')).toBe('2026-12-15')
    expect(search.has('publishedTo')).toBe(false)
  })

  it('clears every filter at once and keeps the tab', () => {
    // Arrange
    const { result } = renderAt(
      '/uthyrning/bostad/schemalagda?area=C1&district=Mitt&publishedFrom=2026-12-01&publishedTo=2026-12-31&page=2'
    )

    // Act
    act(() => result.current.clearFilters())

    // Assert
    expect(result.current.location.pathname).toBe(
      '/uthyrning/bostad/schemalagda'
    )
    expect(result.current.location.search).toBe('')
    expect(result.current.filters).toEqual({
      area: null,
      district: null,
      publishedFrom: null,
      publishedTo: null,
    })
  })

  it('shows no rows for an area from a link that no row has', () => {
    const { result } = renderAt('/uthyrning/bostad?area=UNKNOWN')

    expect(result.current.filters.area).toBe('UNKNOWN')
    expect(filterVacantApartments(placedRows, result.current.filters)).toEqual(
      []
    )
  })

  it.each(['x', '2026-13-45', '2026-02-30', '2026-1-5'])(
    'treats the invalid day "%s" in a link as no date',
    (day) => {
      const { result } = renderAt(
        `/uthyrning/bostad?publishedFrom=${day}&publishedTo=${day}`
      )

      expect(result.current.filters.publishedFrom).toBeNull()
      expect(result.current.filters.publishedTo).toBeNull()
    }
  )

  it('keeps a valid day from a link', () => {
    const { result } = renderAt(
      '/uthyrning/bostad?publishedFrom=2026-02-28&publishedTo=2026-03-01'
    )

    expect(result.current.filters.publishedFrom).toBe('2026-02-28')
    expect(result.current.filters.publishedTo).toBe('2026-03-01')
  })
})
