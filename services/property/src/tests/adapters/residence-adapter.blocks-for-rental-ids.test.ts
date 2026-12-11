jest.mock('../../adapters/db', () => ({
  prisma: {
    rentalBlock: { findMany: jest.fn() },
  },
}))

import { prisma } from '../../adapters/db'
import { getRentalBlocksForRentalIds } from '../../adapters/residence-adapter'

type MockedPrisma = {
  rentalBlock: { findMany: jest.Mock }
}
const mockPrisma = prisma as unknown as MockedPrisma

const since = new Date('2026-09-01T00:00:00Z')

describe('residence-adapter.getRentalBlocksForRentalIds', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('asks for blocks on the given rental ids ending on or after the day, or never', async () => {
    mockPrisma.rentalBlock.findMany.mockResolvedValue([])

    await getRentalBlocksForRentalIds(['706-706-00-0005'], since)

    const { where } = mockPrisma.rentalBlock.findMany.mock.calls[0][0]
    expect(where.propertyStructure).toEqual({
      rentalId: { in: ['706-706-00-0005'] },
    })
    expect(where.OR).toEqual([{ toDate: { gte: since } }, { toDate: null }])
  })

  it('returns each block with a trimmed rental id and reason', async () => {
    mockPrisma.rentalBlock.findMany.mockResolvedValue([
      {
        fromDate: new Date('2012-04-26T00:00:00Z'),
        toDate: null,
        blockReason: { caption: 'SERVITUT   ' },
        propertyStructure: { rentalId: '706-706-00-0005  ' },
      },
    ])

    const result = await getRentalBlocksForRentalIds(['706-706-00-0005'], since)

    expect(result).toEqual([
      {
        rentalId: '706-706-00-0005',
        fromDate: new Date('2012-04-26T00:00:00Z'),
        toDate: null,
        blockReason: 'SERVITUT',
      },
    ])
  })

  it('does not query for no rental ids', async () => {
    const result = await getRentalBlocksForRentalIds([], since)

    expect(result).toEqual([])
    expect(mockPrisma.rentalBlock.findMany).not.toHaveBeenCalled()
  })
})
