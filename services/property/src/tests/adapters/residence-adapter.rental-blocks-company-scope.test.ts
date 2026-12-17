jest.mock('../../adapters/db', () => ({
  prisma: {
    rentalBlock: { findMany: jest.fn(), count: jest.fn() },
    $queryRawUnsafe: jest.fn(),
  },
}))

import { prisma } from '../../adapters/db'
import {
  getAllRentalBlocks,
  searchRentalBlocks,
} from '../../adapters/residence-adapter'

type MockedPrisma = {
  rentalBlock: { findMany: jest.Mock; count: jest.Mock }
  $queryRawUnsafe: jest.Mock
}
const mockPrisma = prisma as unknown as MockedPrisma

const operatingCompanies = { companyCode: { in: ['001', '006'] } }
const stableOrder = [{ fromDate: 'desc' }, { id: 'asc' }]

const findManyArgs = () => mockPrisma.rentalBlock.findMany.mock.calls[0][0]
const countArgs = () => mockPrisma.rentalBlock.count.mock.calls[0][0]
const rawSql = () =>
  mockPrisma.$queryRawUnsafe.mock.calls.map((call) => call[0] as string)

describe('residence-adapter rental block lists', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockPrisma.rentalBlock.findMany.mockResolvedValue([])
    mockPrisma.rentalBlock.count.mockResolvedValue(0)
  })

  describe('getAllRentalBlocks', () => {
    it('leaves out sold stock in both the page and the count', async () => {
      await getAllRentalBlocks({ limit: 1000, offset: 0 })

      expect(findManyArgs().where.propertyStructure).toEqual({
        rentalId: { not: '' },
        ...operatingCompanies,
      })
      expect(countArgs().where).toEqual(findManyArgs().where)
    })

    it('orders by id after fromDate so pages neither skip nor repeat rows', async () => {
      await getAllRentalBlocks({ limit: 1000, offset: 1000 })

      expect(findManyArgs().orderBy).toEqual(stableOrder)
      expect(findManyArgs()).toMatchObject({ take: 1000, skip: 1000 })
    })
  })

  describe('searchRentalBlocks', () => {
    it('leaves out sold stock without a distrikt filter', async () => {
      await searchRentalBlocks({ q: 'renovering', limit: 50, offset: 0 })

      expect(findManyArgs().where.AND).toEqual(
        expect.arrayContaining([
          {
            propertyStructure: {
              rentalId: { not: '' },
              ...operatingCompanies,
            },
          },
        ])
      )
      expect(findManyArgs().orderBy).toEqual(stableOrder)
    })

    it('keeps the stable order when the total count is already known', async () => {
      await searchRentalBlocks({ limit: 50, offset: 50, totalCount: 120 })

      expect(mockPrisma.rentalBlock.count).not.toHaveBeenCalled()
      expect(findManyArgs().orderBy).toEqual(stableOrder)
    })

    it('leaves out sold stock and orders stably in the raw distrikt query', async () => {
      mockPrisma.$queryRawUnsafe
        .mockResolvedValueOnce([{ count: 1 }])
        .mockResolvedValueOnce([{ id: 'HYSPT1         ' }])

      await searchRentalBlocks({ distrikt: 'Norr', limit: 50, offset: 0 })

      const [countSql, pageSql] = rawSql()
      for (const sql of [countSql, pageSql]) {
        expect(sql).toContain("LTRIM(RTRIM(babuf.cmpcode)) IN ('001', '006')")
      }
      expect(pageSql).toContain('ORDER BY hyspt.fdate DESC, hyspt.keyhyspt ASC')
      // The page's ids are then loaded in the same order.
      expect(findManyArgs()).toMatchObject({
        where: { id: { in: ['HYSPT1'] } },
        orderBy: stableOrder,
      })
    })
  })
})
