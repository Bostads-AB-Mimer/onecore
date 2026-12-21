jest.mock('../../adapters/db', () => ({
  prisma: { $queryRaw: jest.fn() },
}))

import { Prisma } from '@prisma/client'

import { prisma } from '../../adapters/db'
import {
  clearRentalObjectDetailsCache,
  searchRentalObjects,
} from '../../adapters/rental-object-adapter'
import {
  SearchRentalObjectsQueryParams,
  SearchRentalObjectsQueryParamsSchema,
} from '../../types/rental-object'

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

// One row of the per-property details query, which also reads the free text
// and the facility id for /rental-objects/details.
const detailsRow = {
  rentalId: `${RENTAL_ID}   `,
  propertyCode: '04101',
  baseRent: new Prisma.Decimal('7250.00'),
  area: new Prisma.Decimal('72.5'),
  additionalInfo: 'Nyckel hos värden',
  malarEnergiFacilityId: '735999100000000001',
}

const queries = () =>
  mockPrisma.$queryRaw.mock.calls.map((call) => call[0] as Prisma.Sql)

// Count and id page run first, in parallel; then the page's rows and, with
// includeDetails, the details of the page's properties (on a cold cache).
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
    // The details cache is module-level; start every test cold.
    clearRentalObjectDetailsCache()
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
      // Arrange: built directly, past the schema's refines, which a route
      // caller can't bypass. page and limit are the schema's defaults.
      const params: SearchRentalObjectsQueryParams = { page: 1, limit: 50 }

      // Act
      const result = await searchRentalObjects(params, emptyScope)

      // Assert
      expect(result).toEqual({ rows: [], totalCount: 0 })
      expect(mockPrisma.$queryRaw).not.toHaveBeenCalled()
    })
  })

  describe('page rows', () => {
    it('orders the page rows by rental id and property code, so a duplicate id keeps the same placement as its details', async () => {
      // Arrange
      mockOnePage(false)
      const params = SearchRentalObjectsQueryParamsSchema.parse({
        allProperties: 'true',
      })

      // Act
      await searchRentalObjects(params, emptyScope)

      // Assert
      const rowsQuery = queries()[2]
      expect(rowsQuery.sql).toContain('b.hyresid IN')
      expect(rowsQuery.sql).toMatch(/ORDER BY b\.hyresid, b\.fstcode\s*$/)
    })
  })

  describe('includeDetails', () => {
    it('adds each row its base rent and area, looked up by the page property codes', async () => {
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
      expect(detailsQuery.sql).toContain('b.fstcode IN')
      expect(detailsQuery.values).toContain(JSON.stringify(['04101']))
      expect(detailsQuery.values).not.toContain(JSON.stringify([RENTAL_ID]))
    })

    it('returns only base rent and area, even though the cached details hold the free text and facility id', async () => {
      // Arrange
      mockOnePage(true)
      const params = SearchRentalObjectsQueryParamsSchema.parse({
        allProperties: 'true',
        includeDetails: 'true',
      })

      // Act
      const result = await searchRentalObjects(params, emptyScope)

      // Assert: the search is open to integration roles, so nothing else may leak.
      expect(result.rows[0].details).toStrictEqual({
        baseRent: 7250,
        area: 72.5,
      })
    })

    it('reads the details from the cache on a second search within the TTL', async () => {
      // Arrange
      mockOnePage(true)
      const params = SearchRentalObjectsQueryParamsSchema.parse({
        allProperties: 'true',
        includeDetails: 'true',
      })
      await searchRentalObjects(params, emptyScope)
      mockPrisma.$queryRaw.mockReset()
      mockOnePage(false)

      // Act
      const result = await searchRentalObjects(params, emptyScope)

      // Assert
      expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(3)
      expect(result.rows[0].details).toEqual({ baseRent: 7250, area: 72.5 })
    })

    it('gives a row without a property code no details and looks up only the codes present', async () => {
      // Arrange
      const otherId = '104-041-01-0102'
      mockPrisma.$queryRaw
        .mockResolvedValueOnce([{ total: 2 }])
        .mockResolvedValueOnce([{ rentalId: RENTAL_ID }, { rentalId: otherId }])
        .mockResolvedValueOnce([
          objectRow,
          { ...objectRow, rentalId: otherId, propertyCode: null },
        ])
        .mockResolvedValueOnce([detailsRow])
      const params = SearchRentalObjectsQueryParamsSchema.parse({
        allProperties: 'true',
        includeDetails: 'true',
      })

      // Act
      const result = await searchRentalObjects(params, emptyScope)

      // Assert
      expect(result.rows.map((row) => row.details)).toEqual([
        { baseRent: 7250, area: 72.5 },
        undefined,
      ])
      expect(queries()[3].values).toContain(JSON.stringify(['04101']))
    })

    it('runs no details query when no row on the page has a property code', async () => {
      // Arrange
      mockPrisma.$queryRaw
        .mockResolvedValueOnce([{ total: 1 }])
        .mockResolvedValueOnce([{ rentalId: RENTAL_ID }])
        .mockResolvedValueOnce([{ ...objectRow, propertyCode: null }])
      const params = SearchRentalObjectsQueryParamsSchema.parse({
        allProperties: 'true',
        includeDetails: 'true',
      })

      // Act
      const result = await searchRentalObjects(params, emptyScope)

      // Assert
      expect(result.rows).toHaveLength(1)
      expect(result.rows[0].details).toBeUndefined()
      expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(3)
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

    it('keeps the first details row when the details query returns an id twice', async () => {
      // Arrange
      mockPrisma.$queryRaw
        .mockResolvedValueOnce([{ total: 1 }])
        .mockResolvedValueOnce([{ rentalId: `${RENTAL_ID}   ` }])
        .mockResolvedValueOnce([objectRow])
        .mockResolvedValueOnce([
          detailsRow,
          { ...detailsRow, area: new Prisma.Decimal('1') },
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
    })

    it('orders the details query by rental id and property code, so a duplicate id lands under the same property every time', async () => {
      // Arrange
      mockOnePage(true)
      const params = SearchRentalObjectsQueryParamsSchema.parse({
        allProperties: 'true',
        includeDetails: 'true',
      })

      // Act
      await searchRentalObjects(params, emptyScope)

      // Assert
      expect(queries()[3].sql).toMatch(/ORDER BY b\.hyresid, b\.fstcode\s*$/)
    })

    it('gives a row the details cached under its own property when the same id is cached under another property too', async () => {
      // Arrange: two earlier searches cache the id under 04101 and, with
      // other values, under 04102 — as separate batches, so both entries hold it.
      const otherProperty = '04102'
      const otherId = '104-041-02-0201'
      const params = SearchRentalObjectsQueryParamsSchema.parse({
        allProperties: 'true',
        includeDetails: 'true',
      })
      mockOnePage(true)
      await searchRentalObjects(params, emptyScope)
      mockPrisma.$queryRaw
        .mockResolvedValueOnce([{ total: 1 }])
        .mockResolvedValueOnce([{ rentalId: otherId }])
        .mockResolvedValueOnce([
          { ...objectRow, rentalId: otherId, propertyCode: otherProperty },
        ])
        .mockResolvedValueOnce([
          {
            ...detailsRow,
            propertyCode: otherProperty,
            baseRent: new Prisma.Decimal('1'),
            area: new Prisma.Decimal('1'),
          },
        ])
      await searchRentalObjects(params, emptyScope)
      // The page under test shows the id under 04101, next to a row under
      // 04102; both entries are cached, so no details query runs.
      mockPrisma.$queryRaw
        .mockResolvedValueOnce([{ total: 2 }])
        .mockResolvedValueOnce([{ rentalId: RENTAL_ID }, { rentalId: otherId }])
        .mockResolvedValueOnce([
          objectRow,
          { ...objectRow, rentalId: otherId, propertyCode: otherProperty },
        ])

      // Act
      const result = await searchRentalObjects(params, emptyScope)

      // Assert
      expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(11)
      const row = result.rows.find((r) => r.rentalId === RENTAL_ID)
      expect(row?.propertyCode).toBe('04101')
      expect(row?.details).toEqual({ baseRent: 7250, area: 72.5 })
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
