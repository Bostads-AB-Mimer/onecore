jest.mock('../../adapters/db', () => ({
  prisma: {
    $queryRaw: jest.fn(),
  },
}))

import { prisma } from '../../adapters/db'
import { getResidencesByRentalIds } from '../../adapters/residence-batch-adapter'

type MockedPrisma = {
  $queryRaw: jest.Mock
}
const mockPrisma = prisma as unknown as MockedPrisma

// One row as the batch query returns it, before trimStrings.
const row = (overrides: Record<string, unknown> = {}) => ({
  rentalId: '705-022-04-0201',
  code: '0201',
  name: 'Lägenhet 0201',
  apartmentNumber: '1203',
  street: 'Trädgårdsgatan 19',
  street2: null,
  postalCode: '722 12',
  city: 'Västerås',
  propertyCode: '705-022',
  propertyName: 'LINDAREN 2',
  buildingCode: '705-022-04',
  buildingName: null,
  buildingConstructionYear: 1962,
  marketAreaCode: 'VAS',
  marketAreaName: 'Vasastan',
  residenceTypeCode: '2RK',
  residenceTypeName: '2 rum och kök',
  roomCount: 2,
  floor: '2',
  elevator: 1,
  area: 55.5,
  district: null,
  ...overrides,
})

describe('residence-batch-adapter.getResidencesByRentalIds', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  // UTH-405: bafen.distrikt, the district the Bostad page filters on.
  it.each([
    ['a district', 'Mitt', 'Mitt'],
    ['a blank district as null', '  ', null],
  ])('returns %s as the residence district', async (_, distrikt, expected) => {
    mockPrisma.$queryRaw.mockResolvedValue([row({ district: distrikt })])

    const result = await getResidencesByRentalIds(['705-022-04-0201'])

    expect(result).toEqual([
      expect.objectContaining({
        rentalId: '705-022-04-0201',
        district: expected,
      }),
    ])
  })

  // guard: a residence without a district is still listed.
  it('still lists a residence with no district', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([row({ district: null })])

    const result = await getResidencesByRentalIds(['705-022-04-0201'])

    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      rentalId: '705-022-04-0201',
      marketArea: { code: 'VAS', name: 'Vasastan' },
    })
    expect(result[0]).not.toHaveProperty('district', expect.any(String))
  })
})
