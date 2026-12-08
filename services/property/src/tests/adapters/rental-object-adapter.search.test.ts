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

const RENTAL_ID = '104-041-01-0101'

// One babuf structure row as the phase-2 query returns it; char columns
// arrive space-padded, as Xpand stores them.
const objectRow = {
  rentalId: `${RENTAL_ID}   `,
  objectTypeId: 'balgh',
  residenceCode: '1101',
  residenceName: 'Lägenhet 1101',
  parkingSpaceCode: null,
  parkingSpaceName: null,
  facilityCode: null,
  facilityName: null,
  rentalObjectCode: null,
  rentalObjectName: null,
  subtypeCode: '12',
  subtypeName: '3 rum och kök',
  buildingCode: '04101-B1',
  staircaseCode: '01',
  staircaseName: 'Hus 1 A',
  parkingAreaCode: null,
  propertyCode: '04101',
  propertyName: 'JOSEF 7',
  address: 'Josefsgatan 1',
}

const detailsRow = {
  rentalId: `${RENTAL_ID}   `,
  propertyCode: '04101',
  baseRent: new Prisma.Decimal('7250.00'),
  area: new Prisma.Decimal('72.5'),
}

const queries = () =>
  mockPrisma.$queryRaw.mock.calls.map((call) => call[0] as Prisma.Sql)

// Count and id page run first, in parallel; then the page's rows and, with
// includeDetails, its details.
const mockOnePage = (withDetails: boolean) => {
  mockPrisma.$queryRaw
    .mockResolvedValueOnce([{ total: 1 }])
    .mockResolvedValueOnce([{ rentalId: `${RENTAL_ID}   ` }])
    .mockResolvedValueOnce([objectRow])
  if (withDetails) mockPrisma.$queryRaw.mockResolvedValueOnce([detailsRow])
}

describe('rental-object-adapter.searchRentalObjects', () => {
  beforeEach(() => {
    jest.resetAllMocks()
  })

  describe('allProperties', () => {
    it('queries every operating-company object when no other scope is given', async () => {
      // Arrange
      mockOnePage(false)
      const params = SearchRentalObjectsQueryParamsSchema.parse({
        allProperties: 'true',
      })

      // Act
      await searchRentalObjects(params, emptyScope)

      // Assert
      const [countQuery, pageQuery] = queries()
      for (const query of [countQuery, pageQuery]) {
        expect(query.sql).toContain('1 = 1')
        expect(query.sql).toContain('LTRIM(RTRIM(b.cmpcode)) IN')
        expect(query.values).toEqual(
          expect.arrayContaining([JSON.stringify(['001', '006'])])
        )
      }
    })

    it('runs no query when there is no scope and allProperties is not set', async () => {
      // Arrange: bypasses the schema's two refines, which a route caller can't.
      const params = SearchRentalObjectsQueryParamsSchema.innerType()
        .innerType()
        .parse({})

      // Act
      const result = await searchRentalObjects(params, emptyScope)

      // Assert
      expect(result).toEqual({ rows: [], totalCount: 0 })
      expect(mockPrisma.$queryRaw).not.toHaveBeenCalled()
    })
  })

  describe('includeDetails', () => {
    it('adds each row its base rent and area, looked up by the page ids', async () => {
      // Arrange
      mockOnePage(true)
      const params = SearchRentalObjectsQueryParamsSchema.parse({
        allProperties: 'true',
        includeDetails: 'true',
      })

      // Act
      const result = await searchRentalObjects(params, emptyScope)

      // Assert
      expect(result.rows).toHaveLength(1)
      expect(result.rows[0].rentalId).toBe(RENTAL_ID)
      expect(result.rows[0].details).toEqual({ baseRent: 7250, area: 72.5 })
      const detailsQuery = queries()[3]
      expect(detailsQuery.sql).toContain('b.hyresid IN')
      expect(detailsQuery.values).toContain(JSON.stringify([RENTAL_ID]))
    })

    it('reads no free text or facility id for the search', async () => {
      // Arrange
      mockOnePage(true)
      const params = SearchRentalObjectsQueryParamsSchema.parse({
        allProperties: 'true',
        includeDetails: 'true',
      })

      // Act
      await searchRentalObjects(params, emptyScope)

      // Assert: hyinf.otherinfo is the free text, cmtex the facility id.
      const detailsQuery = queries()[3]
      expect(detailsQuery.sql).not.toContain('otherinfo')
      expect(detailsQuery.sql).not.toContain('cmtex')
    })

    it('returns no rows and runs no details query for a page past the end', async () => {
      // Arrange
      mockPrisma.$queryRaw
        .mockResolvedValueOnce([{ total: 1 }])
        .mockResolvedValueOnce([])
      const params = SearchRentalObjectsQueryParamsSchema.parse({
        allProperties: 'true',
        includeDetails: 'true',
        page: '46',
        limit: '500',
      })

      // Act
      const result = await searchRentalObjects(params, emptyScope)

      // Assert
      expect(result).toEqual({ rows: [], totalCount: 1 })
      expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(2)
    })

    it('keeps the first details row when an id has rows under several properties', async () => {
      // Arrange
      mockPrisma.$queryRaw
        .mockResolvedValueOnce([{ total: 1 }])
        .mockResolvedValueOnce([{ rentalId: `${RENTAL_ID}   ` }])
        .mockResolvedValueOnce([objectRow])
        .mockResolvedValueOnce([
          detailsRow,
          {
            ...detailsRow,
            propertyCode: '04102',
            area: new Prisma.Decimal('1'),
          },
        ])
      const params = SearchRentalObjectsQueryParamsSchema.parse({
        allProperties: 'true',
        includeDetails: 'true',
      })

      // Act
      const result = await searchRentalObjects(params, emptyScope)

      // Assert
      expect(result.rows).toHaveLength(1)
      expect(result.rows[0].details?.area).toBe(72.5)
      expect(queries()[3].sql).toContain('ORDER BY b.hyresid, b.fstcode')
    })

    it('leaves the rows without details and runs no details query when the flag is off', async () => {
      // Arrange
      mockOnePage(false)
      const params = SearchRentalObjectsQueryParamsSchema.parse({
        allProperties: 'true',
      })

      // Act
      const result = await searchRentalObjects(params, emptyScope)

      // Assert
      expect(result.rows[0]).not.toHaveProperty('details')
      expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(3)
    })

    it('pages and counts the same with and without the flag', async () => {
      // Arrange
      const params = { allProperties: 'true', page: '3', limit: '500' }
      mockOnePage(false)
      await searchRentalObjects(
        SearchRentalObjectsQueryParamsSchema.parse(params),
        emptyScope
      )
      const [countWithout, pageWithout] = queries()
      mockPrisma.$queryRaw.mockReset()
      mockOnePage(true)

      // Act
      await searchRentalObjects(
        SearchRentalObjectsQueryParamsSchema.parse({
          ...params,
          includeDetails: 'true',
        }),
        emptyScope
      )

      // Assert
      const [countWith, pageWith] = queries()
      expect(countWith).toEqual(countWithout)
      expect(pageWith).toEqual(pageWithout)
    })
  })
})
