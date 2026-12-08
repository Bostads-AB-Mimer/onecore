jest.mock('../../adapters/db', () => ({
  prisma: { $queryRaw: jest.fn() },
}))

import { Prisma } from '@prisma/client'

import { prisma } from '../../adapters/db'
import { searchRentalObjects } from '../../adapters/rental-object-adapter'
import { SearchRentalObjectsQueryParamsSchema } from '../../types/rental-object'

type MockedPrisma = { $queryRaw: jest.Mock }
const mockPrisma = prisma as unknown as MockedPrisma

const emptyScope = {
  propertyCodes: [],
  partialProperties: [],
  buildingCodes: [],
}

// The SQL text of each query, with its bound values kept apart.
const queries = () =>
  mockPrisma.$queryRaw.mock.calls.map((call) => call[0] as Prisma.Sql)

describe('rental-object-adapter.searchRentalObjects with allProperties', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockPrisma.$queryRaw
      .mockResolvedValueOnce([{ total: 0 }])
      .mockResolvedValueOnce([])
  })

  it('queries every operating-company object when no other scope is given', async () => {
    // Arrange
    const params = SearchRentalObjectsQueryParamsSchema.parse({
      allProperties: 'true',
    })

    // Act
    await searchRentalObjects(params, emptyScope)

    // Assert
    const [countQuery, pageQuery] = queries()
    expect(countQuery).toBeDefined()
    expect(pageQuery).toBeDefined()
    for (const query of [countQuery, pageQuery]) {
      expect(query.sql).toContain('1 = 1')
      expect(query.sql).toContain('LTRIM(RTRIM(b.cmpcode)) IN')
      expect(query.values).toEqual(
        expect.arrayContaining([JSON.stringify(['001', '006'])])
      )
    }
  })

  it('runs no query when there is no scope and allProperties is not set', async () => {
    // Arrange: bypasses the schema's refine, which a route caller can't.
    const params = SearchRentalObjectsQueryParamsSchema.innerType().parse({})

    // Act
    const result = await searchRentalObjects(params, emptyScope)

    // Assert
    expect(result).toEqual({ rows: [], totalCount: 0 })
    expect(mockPrisma.$queryRaw).not.toHaveBeenCalled()
  })
})
