jest.mock('../../adapters/db', () => ({
  prisma: {
    rentalBlock: { findMany: jest.fn() },
  },
}))

import { prisma } from '../../adapters/db'
import { getActiveRentalBlocksForRentalIds } from '../../adapters/residence-adapter'

type MockedPrisma = {
  rentalBlock: { findMany: jest.Mock }
}
const mockPrisma = prisma as unknown as MockedPrisma

describe('residence-adapter.getActiveRentalBlocksForRentalIds', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('asks only for active blocks on the given rental ids', async () => {
    mockPrisma.rentalBlock.findMany.mockResolvedValue([])

    await getActiveRentalBlocksForRentalIds(['706-706-00-0005'])

    const { where } = mockPrisma.rentalBlock.findMany.mock.calls[0][0]
    expect(where.propertyStructure).toEqual({
      rentalId: { in: ['706-706-00-0005'] },
    })
    expect(where.OR).toEqual([
      { toDate: { gte: expect.any(Date) } },
      { toDate: null },
    ])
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

    const result = await getActiveRentalBlocksForRentalIds(['706-706-00-0005'])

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
    const result = await getActiveRentalBlocksForRentalIds([])

    expect(result).toEqual([])
    expect(mockPrisma.rentalBlock.findMany).not.toHaveBeenCalled()
  })
})
