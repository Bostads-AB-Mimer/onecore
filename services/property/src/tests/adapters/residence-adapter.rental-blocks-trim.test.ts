jest.mock('../../adapters/db', () => ({
  prisma: {
    rentalBlock: { findMany: jest.fn(), count: jest.fn() },
    administrativeUnit: { findMany: jest.fn() },
    $queryRaw: jest.fn(),
  },
}))

import { prisma } from '../../adapters/db'
import {
  getAllRentalBlocks,
  searchRentalBlocks,
} from '../../adapters/residence-adapter'

type MockedPrisma = {
  rentalBlock: { findMany: jest.Mock; count: jest.Mock }
  administrativeUnit: { findMany: jest.Mock }
  $queryRaw: jest.Mock
}
// jest.mock above replaces prisma with jest.fn stubs; cast to reach the mock API
const mockPrisma = prisma as unknown as MockedPrisma

// Older Xpand rows come back space-padded from char columns
const paddedRow = {
  id: 'HYSPT1    ',
  blockReasonId: 'RENOV     ',
  blockReason: { caption: 'Renovering     ' },
  fromDate: new Date('2026-01-01'),
  toDate: null,
  amount: 1000,
  propertyStructure: {
    name: 'Testgatan 1     ',
    rentalId: '104-071-04-0504               ',
    propertyCode: '10401     ',
    propertyName: 'Fastighet 1     ',
    buildingCode: '104-071   ',
    buildingName: 'Byggnad 1     ',
    residenceCode: '0504      ',
    residenceName: 'Lägenhet 0504     ',
    parkingSpaceCode: null,
    parkingSpaceName: null,
    localeCode: null,
    localeName: null,
    rentalObjectCode: null,
    rentalObjectName: null,
    managementUnitCode: null,
    administrativeUnit: { district: 'Mitt     ' },
    residence: {
      id: 'KEYBALGH1     ',
      residenceType: {
        code: '3RK   ',
        name: '3 rum och kök     ',
        roomCount: 3,
      },
    },
  },
}

// Blank-only values: the residence code still decides the category (like the
// kategori filter, which checks IS NOT NULL), and a blank district falls back
// to the district looked up by fencode. Other blank-only fields become null.
const blankValuesRow = {
  ...paddedRow,
  id: 'HYSPT2    ',
  blockReasonId: '     ',
  blockReason: { caption: '   ' },
  propertyStructure: {
    ...paddedRow.propertyStructure,
    rentalId: '211-141-02-0404',
    propertyCode: '     ',
    propertyName: '     ',
    buildingCode: '     ',
    buildingName: '     ',
    residenceCode: '          ',
    residenceName: '          ',
    parkingSpaceCode: 'P0404     ',
    parkingSpaceName: 'Bilplats 0404     ',
    managementUnitCode: 'F123  ',
    administrativeUnit: { district: '     ' },
    residence: null,
  },
}

const expectedPaddedRow = expect.objectContaining({
  id: 'HYSPT1',
  blockReasonId: 'RENOV',
  blockReason: 'Renovering',
  rentalObject: expect.objectContaining({
    code: '0504',
    name: 'Lägenhet 0504',
    category: 'Bostad',
    address: 'Testgatan 1',
    rentalId: '104-071-04-0504',
    residenceId: 'KEYBALGH1',
    type: '3 rum och kök',
  }),
  building: { code: '104-071', name: 'Byggnad 1' },
  property: { code: '10401', name: 'Fastighet 1' },
  distrikt: 'Mitt',
})

const expectedBlankValuesRow = expect.objectContaining({
  id: 'HYSPT2',
  blockReasonId: null,
  blockReason: null,
  rentalObject: expect.objectContaining({
    code: null,
    name: null,
    category: 'Bostad',
    rentalId: '211-141-02-0404',
    residenceId: null,
    type: null,
  }),
  building: { code: null, name: null },
  property: { code: null, name: null },
  distrikt: 'Norr',
})

describe('residence-adapter rental block trimming', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockPrisma.rentalBlock.findMany.mockResolvedValue([
      paddedRow,
      blankValuesRow,
    ])
    mockPrisma.rentalBlock.count.mockResolvedValue(2)
    mockPrisma.administrativeUnit.findMany.mockResolvedValue([
      { code: 'F123  ', district: 'Norr     ' },
    ])
    mockPrisma.$queryRaw.mockResolvedValue([])
  })

  it('getAllRentalBlocks trims padded Xpand values', async () => {
    const { data } = await getAllRentalBlocks({ limit: 1000, offset: 0 })

    expect(data).toEqual(
      expect.arrayContaining([expectedPaddedRow, expectedBlankValuesRow])
    )
    expect(mockPrisma.administrativeUnit.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { code: { in: ['F123'] } } })
    )
  })

  it('searchRentalBlocks trims padded Xpand values', async () => {
    const { data } = await searchRentalBlocks({ limit: 50, offset: 0 })

    expect(data).toEqual(
      expect.arrayContaining([expectedPaddedRow, expectedBlankValuesRow])
    )
  })
})
