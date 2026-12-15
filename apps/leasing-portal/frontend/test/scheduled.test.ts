import { splitVacantApartments } from '../src/pages/bostad/scheduled'
import type { VacantApartment } from '../src/pages/bostad/useVacantApartments'

const NOW = new Date('2026-12-15T10:00:00.000Z')

const apartment = (
  rentalObjectCode: string,
  street: string,
  listing: VacantApartment['listing'],
  vacant = true
): VacantApartment => ({
  rentalObjectCode,
  address: {
    street,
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
  vacant,
})

const listing = (
  id: number,
  status: 1 | 5,
  publishedFrom: string | null
): VacantApartment['listing'] => ({
  id,
  rentalObjectCode: `code-${id}`,
  status,
  rentalRule: 'SCORED',
  listingCategory: 'APARTMENT',
  publishedFrom,
  publishedTo: null,
})

const codes = (rows: VacantApartment[]) => rows.map((r) => r.rentalObjectCode)

describe('splitVacantApartments', () => {
  it('puts drafts and apartments without a listing under Publicera, scheduled ones apart', () => {
    const rows = [
      apartment('draft', 'Asgatan 1', listing(1, 5, null)),
      apartment('none', 'Bgatan 2', null),
      apartment(
        'scheduled',
        'Cgatan 3',
        listing(3, 1, '2026-12-16T00:00:00.000Z')
      ),
    ]

    const { toPublish, scheduled } = splitVacantApartments(rows, NOW)

    expect(codes(toPublish)).toEqual(['draft', 'none'])
    expect(codes(scheduled)).toEqual(['scheduled'])
  })

  it('sorts scheduled listings by start date, then by address', () => {
    const rows = [
      apartment('later', 'Agatan 1', listing(1, 1, '2026-12-20T00:00:00.000Z')),
      apartment(
        'same-b',
        'Bgatan 2',
        listing(2, 1, '2026-12-18T00:00:00.000Z')
      ),
      apartment(
        'same-a',
        'Agatan 9',
        listing(3, 1, '2026-12-18T00:00:00.000Z')
      ),
    ]

    const { scheduled } = splitVacantApartments(rows, NOW)

    expect(codes(scheduled)).toEqual(['same-a', 'same-b', 'later'])
  })

  // UTH-406: a row core returns only because of a scheduled listing elsewhere
  // in time (not vacant, not scheduled) belongs on neither tab.
  it('keeps a not-vacant draft off both tabs', () => {
    const rows = [
      apartment('gone', 'Agatan 1', listing(1, 5, null), false),
      apartment('none', 'Bgatan 2', null),
      apartment(
        'scheduled-gone',
        'Cgatan 3',
        listing(3, 1, '2026-12-16T00:00:00.000Z'),
        false
      ),
    ]

    const { toPublish, scheduled } = splitVacantApartments(rows, NOW)

    expect(codes(toPublish)).toEqual(['none'])
    expect(codes(scheduled)).toEqual(['scheduled-gone'])
  })
})
