jest.mock('../../../adapters/tenfast/tenfast-api', () => ({
  request: jest.fn(),
}))

import assert from 'node:assert'
import { logger } from '@onecore/utilities'
import { AxiosError, AxiosHeaders } from 'axios'
import * as tenfastAdapter from '../../../adapters/tenfast/tenfast-adapter'
import { request } from '../../../adapters/tenfast/tenfast-api'
import * as factory from '../../factories'
import {
  TenfastLease,
  toYearMonthDayString,
} from '../../../adapters/tenfast/schemas'

// Shared clock offset used to bust the module-level tag cache (TTL: 5 min) between tests.
// Each test that needs a fresh tag fetch increments this by 1 hour before mocking Date.now.
let tagTestClockOffset = 0
const TAG_CACHE_BASE_TIME = new Date('2100-01-01').getTime()

describe(tenfastAdapter.getRentalObject, () => {
  it('should return rental object when response is valid and status is 200', async () => {
    // Arrange
    const mockRentalObject = factory.tenfastRentalObject.build()
    const mockResponse = {
      status: 200,
      data: mockRentalObject,
    }
    ;(request as jest.Mock).mockResolvedValue(mockResponse)

    // Act
    const result = await tenfastAdapter.getRentalObject('RENTAL_CODE')

    // Assert
    expect(result).toEqual({
      ok: true,
      data: mockRentalObject,
    })
  })

  it('should return null when status is 404', async () => {
    // Arrange
    const mockResponse = {
      status: 404,
      data: { error: 'Not found' },
    }
    ;(request as jest.Mock).mockResolvedValue(mockResponse)

    // Act
    const result = await tenfastAdapter.getRentalObject('RENTAL_CODE')

    // Assert
    expect(result).toEqual({
      ok: true,
      data: null,
    })
  })

  it('should return error "could-not-fetch-rental-object" when status is not 200 or 404', async () => {
    // Arrange
    const mockResponse = {
      status: 500,
      data: { error: 'Internal server error' },
    }
    ;(request as jest.Mock).mockResolvedValue(mockResponse)

    // Act
    const result = await tenfastAdapter.getRentalObject('RENTAL_CODE')

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'could-not-fetch-rental-object',
    })
  })

  it('should return error "could-not-parse-rental-object" when schema parsing fails', async () => {
    // Arrange
    const mockResponse = {
      status: 200,
      data: { notARentalObject: true },
    }
    ;(request as jest.Mock).mockResolvedValue(mockResponse)

    // Act
    const result = await tenfastAdapter.getRentalObject('RENTAL_CODE')

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'could-not-parse-rental-object',
    })
  })

  it('should return error "could-not-fetch-rental-object" when request throws an exception', async () => {
    // Arrange
    ;(request as jest.Mock).mockRejectedValue(new Error('Network error'))

    // Act
    const result = await tenfastAdapter.getRentalObject('RENTAL_CODE')

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'could-not-fetch-rental-object',
    })
  })
})

describe(tenfastAdapter.getTenantByContactCode, () => {
  it('should return tenant when response is valid and status is 200', async () => {
    // Arrange
    const mockTenant = factory.tenfastTenant.build()
    const mockResponse = {
      status: 200,
      data: mockTenant,
    }
    ;(request as jest.Mock).mockResolvedValue(mockResponse)

    // Act
    const result = await tenfastAdapter.getTenantByContactCode('TENANT_CODE')

    // Assert
    expect(result).toEqual({
      ok: true,
      data: mockTenant,
    })
  })

  it('should return null when status is 404', async () => {
    // Arrange
    const mockResponse = {
      status: 404,
      data: { error: 'Not found' },
    }
    ;(request as jest.Mock).mockResolvedValue(mockResponse)

    // Act
    const result = await tenfastAdapter.getTenantByContactCode('TENANT_CODE')

    // Assert
    expect(result).toEqual({
      ok: true,
      data: null,
    })
  })

  it('should return error "could-not-retrieve-tenant" when status is not 200 or 404', async () => {
    // Arrange
    const mockResponse = {
      status: 500,
      data: { error: 'Internal server error' },
    }
    ;(request as jest.Mock).mockResolvedValue(mockResponse)

    // Act
    const result = await tenfastAdapter.getTenantByContactCode('TENANT_CODE')

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'could-not-retrieve-tenant',
    })
  })

  it('should return error "could-not-parse-tenant-response" when schema parsing fails', async () => {
    // Arrange
    const mockResponse = {
      status: 200,
      data: { notATenant: true },
    }
    ;(request as jest.Mock).mockResolvedValue(mockResponse)

    // Act
    const result = await tenfastAdapter.getTenantByContactCode('TENANT_CODE')

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'could-not-parse-tenant-response',
    })
  })

  it('should return error "could-not-retrieve-tenant" when tenfastApiRequest throws an exception', async () => {
    // Arrange
    ;(request as jest.Mock).mockRejectedValue(new Error('Network error'))

    // Act
    const result = await tenfastAdapter.getTenantByContactCode('TENANT_CODE')

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'could-not-retrieve-tenant',
    })
  })
})

describe(tenfastAdapter.getAvailabilityForVacantRentalObjects, () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  const mockPagedResponse = (records: object[]) => ({
    status: 200,
    data: {
      records,
      prev: null,
      next: null,
      totalCount: records.length,
    },
  })

  // Routes each request by URL rather than call order, so these tests don't
  // depend on whether the module-level tags cache happens to be warm from an
  // earlier test (which would change how many calls are made, and in what
  // order).
  // The stages an avtal/search request filters on, in any order.
  const searchedStages = (url: string) =>
    url.match(/filter\[stage\]=([^&]*)/)?.[1].split(',') ?? []

  const mockTenfastResponses = (opts: {
    vacantOrSoonVacant?: object[]
    givenNotice?: object[]
    claimed?: object[]
    tags?: object[]
  }) => {
    ;(request as jest.Mock).mockImplementation(({ url }: { url: string }) => {
      if (url.includes('/hyresvard/tags')) {
        return Promise.resolve({ status: 200, data: opts.tags ?? [] })
      }
      if (searchedStages(url).includes('terminationScheduled')) {
        return Promise.resolve(mockPagedResponse(opts.givenNotice ?? []))
      }
      if (searchedStages(url).includes('upcoming')) {
        return Promise.resolve(mockPagedResponse(opts.claimed ?? []))
      }
      return Promise.resolve(mockPagedResponse(opts.vacantOrSoonVacant ?? []))
    })
  }

  it('asks Tenfast for 500 records per page', async () => {
    // Arrange
    mockTenfastResponses({ vacantOrSoonVacant: [] })

    // Act
    await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    // Assert
    const vacantOrSoonVacantCall = (request as jest.Mock).mock.calls.find(
      ([{ url }]) => url.includes('/hyresvard/hyresobjekt?')
    )
    expect(vacantOrSoonVacantCall?.[0].url).toContain('limit=500')
  })

  it('should return availability info for rental objects without upcoming leases', async () => {
    // Arrange
    const rentalObject = factory.tenfastRentalObject.build({
      externalId: 'R1001',
      avtal: [],
    })
    mockTenfastResponses({ vacantOrSoonVacant: [rentalObject] })

    // Act
    const result = await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    // Assert
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data).toHaveLength(1)
    expect(result.data![0].rentalObjectCode).toBe('R1001')
  })

  it('should filter out rental objects with upcoming leases', async () => {
    // Arrange
    const upcomingLease = factory.tenfastLease.build({
      startDate: new Date('2026-06-01'), // starts in the future
      endDate: null, // until further notice
      stage: 'upcoming',
    })
    const rentalObjectWithUpcoming = factory.tenfastRentalObject.build({
      externalId: 'R1002',
      avtal: [upcomingLease],
    })
    const rentalObjectWithoutUpcoming = factory.tenfastRentalObject.build({
      externalId: 'R1003',
      avtal: [],
    })
    mockTenfastResponses({
      vacantOrSoonVacant: [
        rentalObjectWithUpcoming,
        rentalObjectWithoutUpcoming,
      ],
    })

    // Act
    const result = await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    // Assert
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data).toHaveLength(1)
    expect(result.data![0].rentalObjectCode).toBe('R1003')
  })

  it.each([
    ['a draft lease (not sent)', 'draft'],
    ['a lease out for signing', 'signingInProgress'],
  ])('filters out rental objects with %s', async (_description, stage) => {
    // Arrange
    const claimed = factory.tenfastRentalObject.build({
      externalId: 'R1004',
      avtal: [factory.tenfastLease.build({ stage })],
    })
    const free = factory.tenfastRentalObject.build({
      externalId: 'R1005',
      avtal: [],
    })
    mockTenfastResponses({ vacantOrSoonVacant: [claimed, free] })

    // Act
    const result = await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    // Assert
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data!.map((r) => r.rentalObjectCode)).toEqual(['R1005'])
  })

  it('keeps rental objects whose only next lease was voided', async () => {
    // Arrange
    const rentalObject = factory.tenfastRentalObject.build({
      externalId: 'R1006',
      avtal: [factory.tenfastLease.build({ stage: 'voided' })],
    })
    mockTenfastResponses({ vacantOrSoonVacant: [rentalObject] })

    // Act
    const result = await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    // Assert
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data!.map((r) => r.rentalObjectCode)).toEqual(['R1006'])
  })

  it('requests upcoming, draft and signing leases to find rental objects already claimed', async () => {
    mockTenfastResponses({})

    await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringContaining(
          '/avtal/search?hyresvard=test&filter[stage]=upcoming,draft,signingInProgress&filter[hyresobjekt][typ]=parkering'
        ),
      })
    )
  })

  it('requests leases given notice (stage terminationScheduled) for the rental object type', async () => {
    mockTenfastResponses({})

    await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringContaining(
          '/avtal/search?hyresvard=test&filter[stage]=terminationScheduled&filter[hyresobjekt][typ]=parkering'
        ),
      })
    )
  })

  it('includes rental objects whose current lease has been given notice, with vacantFrom the day after its end date', async () => {
    // Arrange
    const terminatingLease = factory.tenfastLease.build({
      externalId: '110-707-00-0004/07',
      startDate: new Date('2025-01-01'),
      endDate: new Date('2099-10-31'),
      stage: 'terminationScheduled',
      cancellation: {
        cancelled: false,
        requested: true,
        doneAutomatically: false,
        receivedCancellationAt: new Date('2026-07-22'),
        notifiedAt: null,
        handledAt: new Date('2026-07-23'),
        handledBy: null,
        preferredMoveOutDate: new Date('2099-10-31'),
        cancelledByType: null,
      },
      hyresobjekt: [
        factory.tenfastRentalObject.build({
          externalId: 'R2002',
          avtal: undefined,
        }),
      ],
    })
    mockTenfastResponses({ givenNotice: [terminatingLease] })

    // Act
    const result = await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    // Assert
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data).toHaveLength(1)
    expect(result.data![0].rentalObjectCode).toBe('R2002')
    expect(result.data![0].vacantFrom).toEqual(
      new Date('2099-11-01T00:00:00.000Z')
    )
  })

  it('excludes a rental object given notice if it has already been re-let (an upcoming lease exists)', async () => {
    // Arrange
    const terminatingLease = factory.tenfastLease.build({
      externalId: '110-707-00-0004/07',
      stage: 'terminationScheduled',
      cancellation: {
        cancelled: false,
        requested: true,
        doneAutomatically: false,
        receivedCancellationAt: new Date('2026-07-22'),
        notifiedAt: null,
        handledAt: new Date('2026-07-23'),
        handledBy: null,
        preferredMoveOutDate: new Date('2026-10-31'),
        cancelledByType: null,
      },
      hyresobjekt: [
        factory.tenfastRentalObject.build({
          externalId: 'R2003',
          avtal: undefined,
        }),
      ],
    })
    const upcomingLease = factory.tenfastLease.build({
      externalId: '110-707-00-0004/08',
      stage: 'upcoming',
      hyresobjekt: [
        factory.tenfastRentalObject.build({
          externalId: 'R2003',
          avtal: undefined,
        }),
      ],
    })
    mockTenfastResponses({
      givenNotice: [terminatingLease],
      claimed: [upcomingLease],
    })

    // Act
    const result = await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    // Assert
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data).toHaveLength(0)
  })

  it('includes a rental object given notice whose upcoming lease is also given notice, vacant the day after the upcoming lease ends', async () => {
    // Arrange — 307-705-00-0033 on production (AVTAL-517)
    const hyresobjekt = [
      factory.tenfastRentalObject.build({
        externalId: 'R2010',
        avtal: undefined,
      }),
    ]
    const terminatingLease = factory.tenfastLease.build({
      externalId: '307-705-00-0033/12',
      stage: 'terminationScheduled',
      endDate: new Date('2099-12-31'),
      hyresobjekt,
    })
    const terminatedUpcomingLease = factory.tenfastLease.build({
      externalId: '307-705-00-0033/13',
      stage: 'upcoming',
      endDate: new Date('2100-01-31'),
      cancellation: { requested: true },
      hyresobjekt,
    })
    mockTenfastResponses({
      givenNotice: [terminatingLease],
      claimed: [terminatedUpcomingLease],
    })

    // Act
    const result = await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    // Assert
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data).toEqual([
      expect.objectContaining({
        rentalObjectCode: 'R2010',
        vacantFrom: new Date('2100-02-01T00:00:00.000Z'),
      }),
    ])
  })

  it('includes a vacant rental object whose only upcoming lease has an end date, even if its own leases miss it', async () => {
    // Arrange — includeAvtal only returns an object's 10 latest leases.
    const rentalObject = factory.tenfastRentalObject.build({
      externalId: 'R2011',
      avtal: [],
    })
    mockTenfastResponses({
      vacantOrSoonVacant: [rentalObject],
      claimed: [
        {
          stage: 'upcoming',
          endDate: '2099-12-31T00:00:00.000Z',
          cancellation: { requested: true, cancelled: false },
          hyresobjekt: [{ externalId: 'R2011' }],
        },
      ],
    })

    // Act
    const result = await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    // Assert
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data).toEqual([
      expect.objectContaining({
        rentalObjectCode: 'R2011',
        vacantFrom: new Date('2100-01-01T00:00:00.000Z'),
      }),
    ])
  })

  it('excludes a rental object whose upcoming lease has an end date that cannot be read', async () => {
    // Arrange — the lease is kept without an end rather than failing the list.
    const claimed = factory.tenfastRentalObject.build({
      externalId: 'R2013',
      avtal: [],
    })
    const free = factory.tenfastRentalObject.build({
      externalId: 'R2014',
      avtal: [],
    })
    mockTenfastResponses({
      vacantOrSoonVacant: [claimed, free],
      claimed: [
        {
          stage: 'upcoming',
          endDate: 'not-a-date',
          cancellation: { requested: true, cancelled: null },
          hyresobjekt: [{ externalId: 'R2013' }],
        },
      ],
    })

    // Act
    const result = await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    // Assert
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data).toEqual([
      expect.objectContaining({ rentalObjectCode: 'R2014' }),
    ])
  })

  it('excludes a rental object with a terminated upcoming lease if a draft follows it', async () => {
    // Arrange
    const rentalObject = factory.tenfastRentalObject.build({
      externalId: 'R2012',
      avtal: [],
    })
    mockTenfastResponses({
      vacantOrSoonVacant: [rentalObject],
      claimed: [
        {
          stage: 'upcoming',
          endDate: '2099-12-31T00:00:00.000Z',
          hyresobjekt: [{ externalId: 'R2012' }],
        },
        { stage: 'draft', hyresobjekt: [{ externalId: 'R2012' }] },
      ],
    })

    // Act
    const result = await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    // Assert
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data).toHaveLength(0)
  })

  it.each(['draft', 'signingInProgress'])(
    'excludes a rental object given notice if a next tenant has a %s lease for it',
    async (stage) => {
      // Arrange
      const terminatingLease = factory.tenfastLease.build({
        externalId: '110-707-00-0004/07',
        stage: 'terminationScheduled',
        hyresobjekt: [
          factory.tenfastRentalObject.build({
            externalId: 'R2005',
            avtal: undefined,
          }),
        ],
      })
      const unsignedLease = factory.tenfastLease.build({
        externalId: '110-707-00-0004/08',
        stage,
        hyresobjekt: [
          factory.tenfastRentalObject.build({
            externalId: 'R2005',
            avtal: undefined,
          }),
        ],
      })
      mockTenfastResponses({
        givenNotice: [terminatingLease],
        claimed: [unsignedLease],
      })

      // Act
      const result = await tenfastAdapter.getAvailabilityForVacantRentalObjects(
        tenfastAdapter.RentalObjectType.ParkingSpace
      )

      // Assert
      expect(result.ok).toBe(true)
      if (!result.ok) return
      expect(result.data).toHaveLength(0)
    }
  )

  it('excludes a vacant rental object claimed in the lease search even if its own leases miss it', async () => {
    // Arrange — includeAvtal only returns an object's 10 latest leases, so
    // an older lease out for signing may be missing from record.avtal.
    const rentalObject = factory.tenfastRentalObject.build({
      externalId: 'R2006',
      avtal: [],
    })
    mockTenfastResponses({
      vacantOrSoonVacant: [rentalObject],
      claimed: [{ hyresobjekt: [{ externalId: 'R2006' }] }],
    })

    // Act
    const result = await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    // Assert
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data).toHaveLength(0)
  })

  it('excludes a vacant rental object with a lease whose stage is unknown', async () => {
    // Arrange
    const rentalObject = factory.tenfastRentalObject.build({
      externalId: 'R2007',
      avtal: [factory.tenfastLease.build({ stage: 'someNewStage' })],
    })
    mockTenfastResponses({ vacantOrSoonVacant: [rentalObject] })

    // Act
    const result = await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    // Assert
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data).toHaveLength(0)
  })

  it('does not fail the list on an incomplete draft in the lease search', async () => {
    // Arrange — drafts can lack fields a full lease has; only the rental
    // object codes are read from the search.
    const rentalObject = factory.tenfastRentalObject.build({
      externalId: 'R2008',
      avtal: [],
    })
    mockTenfastResponses({
      vacantOrSoonVacant: [rentalObject],
      claimed: [{ stage: 'draft', hyresobjekt: [{ externalId: 'R2009' }] }],
    })

    // Act
    const result = await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    // Assert
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data!.map((r) => r.rentalObjectCode)).toEqual(['R2008'])
  })

  it('deduplicates a rental object returned by both the states query and the given-notice query', async () => {
    // Arrange — same rentalObjectCode from both sources, in case Tenfast's
    // own `soon-vacant` state can ever coexist with a terminationScheduled lease.
    const rentalObject = factory.tenfastRentalObject.build({
      externalId: 'R2004',
      avtal: [],
    })
    const terminatingLease = factory.tenfastLease.build({
      externalId: '110-707-00-0004/07',
      stage: 'terminationScheduled',
      cancellation: {
        cancelled: false,
        requested: true,
        doneAutomatically: false,
        receivedCancellationAt: new Date('2026-07-22'),
        notifiedAt: null,
        handledAt: new Date('2026-07-23'),
        handledBy: null,
        preferredMoveOutDate: new Date('2026-10-31'),
        cancelledByType: null,
      },
      hyresobjekt: [
        factory.tenfastRentalObject.build({
          externalId: 'R2004',
          avtal: undefined,
        }),
      ],
    })
    mockTenfastResponses({
      vacantOrSoonVacant: [rentalObject],
      givenNotice: [terminatingLease],
    })

    // Act
    const result = await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    // Assert
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data).toHaveLength(1)
    expect(result.data![0].rentalObjectCode).toBe('R2004')
  })

  it('returns a distinct error code when fetching terminating leases fails', async () => {
    // Arrange
    ;(request as jest.Mock).mockImplementation(({ url }: { url: string }) => {
      if (url.includes('filter[stage]=terminationScheduled')) {
        return Promise.resolve({ status: 500, data: { error: 'boom' } })
      }
      if (url.includes('/hyresvard/tags')) {
        return Promise.resolve({ status: 200, data: [] })
      }
      return Promise.resolve(mockPagedResponse([]))
    })

    // Act
    const result = await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    // Assert
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.err).toBe('could-not-find-terminating-leases')
  })

  it('returns a distinct error code when fetching claimed leases fails', async () => {
    // Arrange
    ;(request as jest.Mock).mockImplementation(({ url }: { url: string }) => {
      if (searchedStages(url).includes('upcoming')) {
        return Promise.resolve({ status: 500, data: { error: 'boom' } })
      }
      if (url.includes('/hyresvard/tags')) {
        return Promise.resolve({ status: 200, data: [] })
      }
      return Promise.resolve(mockPagedResponse([]))
    })

    // Act
    const result = await tenfastAdapter.getAvailabilityForVacantRentalObjects(
      tenfastAdapter.RentalObjectType.ParkingSpace
    )

    // Assert
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.err).toBe('could-not-find-claimed-leases')
  })

  describe('tag propagation', () => {
    let nowSpy: jest.SpyInstance

    beforeEach(() => {
      tagTestClockOffset += 60 * 60 * 1000
      nowSpy = jest
        .spyOn(Date, 'now')
        .mockReturnValue(TAG_CACHE_BASE_TIME + tagTestClockOffset)
      ;(request as jest.Mock).mockReset()
    })

    afterEach(() => {
      nowSpy.mockRestore()
    })

    it('includes rentalTenureType and rentalTags in availability info', async () => {
      const rentalObject = factory.tenfastRentalObject.build({
        externalId: 'R1001',
        category: { code: 'BP', label: 'Bilplats' },
        tags: ['tag-1'],
        avtal: [],
      })
      mockTenfastResponses({
        vacantOrSoonVacant: [rentalObject],
        tags: [{ _id: 'tag-1', code: 'UNGDOM', name: 'Ungdomslägenhet' }],
      })

      const result = await tenfastAdapter.getAvailabilityForVacantRentalObjects(
        tenfastAdapter.RentalObjectType.ParkingSpace
      )

      assert(result.ok)
      expect(result.data![0].rentalTenureType).toEqual({
        id: 'BP',
        name: 'Bilplats',
      })
      expect(result.data![0].rentalTags).toEqual([
        { id: 'UNGDOM', name: 'Ungdomslägenhet' },
      ])
    })
  })
})

describe(tenfastAdapter.importContact, () => {
  beforeEach(() => {
    ;(request as jest.Mock).mockReset()
  })

  it('POSTs to /hyresgaster/import-contact with { contactCode } and returns the parsed tenant', async () => {
    const mockTenant = factory.tenfastTenant.build()
    ;(request as jest.Mock).mockResolvedValue({
      status: 200,
      data: mockTenant,
    })

    const result = await tenfastAdapter.importContact('P12345')

    expect(result).toEqual({ ok: true, data: mockTenant })
    expect(request).toHaveBeenCalledTimes(1)
    const call = (request as jest.Mock).mock.calls[0][0]
    expect(call.method).toBe('post')
    expect(call.url).toContain('/v1/hyresvard/hyresgaster/import-contact')
    expect(call.url).toContain('hyresvard=')
    expect(call.data).toEqual({ contactCode: 'P12345' })
  })

  it('returns "import-contact-bad-request" on 400', async () => {
    ;(request as jest.Mock).mockResolvedValue({
      status: 400,
      data: { error: 'bad' },
    })

    const result = await tenfastAdapter.importContact('P12345')

    expect(result).toEqual({ ok: false, err: 'import-contact-bad-request' })
  })

  it('returns "tenant-could-not-be-created" on non-2xx', async () => {
    ;(request as jest.Mock).mockResolvedValue({
      status: 500,
      data: { error: 'boom' },
    })

    const result = await tenfastAdapter.importContact('P12345')

    expect(result).toEqual({ ok: false, err: 'tenant-could-not-be-created' })
  })

  it('returns "tenant-could-not-be-parsed" when response does not match schema', async () => {
    ;(request as jest.Mock).mockResolvedValue({
      status: 200,
      data: { notATenant: true },
    })

    const result = await tenfastAdapter.importContact('P12345')

    expect(result).toEqual({ ok: false, err: 'tenant-could-not-be-parsed' })
  })

  it('returns "unknown" when the request throws', async () => {
    ;(request as jest.Mock).mockRejectedValue(new Error('network'))

    const result = await tenfastAdapter.importContact('P12345')

    expect(result).toEqual({ ok: false, err: 'unknown' })
  })
})

describe(tenfastAdapter.createLease, () => {
  let leaseStagesSpy: jest.SpyInstance

  beforeEach(() => {
    leaseStagesSpy = jest
      .spyOn(tenfastAdapter, 'getLeaseStagesForRentalObject')
      .mockResolvedValue({ ok: true, data: [] })
  })

  afterEach(() => {
    leaseStagesSpy.mockRestore()
  })

  describe('availability check', () => {
    beforeEach(() => {
      ;(request as jest.Mock).mockReset()
    })

    const fromDate = new Date('2099-11-01T00:00:00.000Z')

    const createLeaseFrom = (date: Date) =>
      tenfastAdapter.createLease(
        factory.contact.build(),
        'R1001',
        date,
        false,
        []
      )

    it.each(['upcoming', 'draft', 'signingInProgress'])(
      'returns "rental-object-not-available" without writing anything when a next tenant has a %s lease',
      async (stage) => {
        const tenantSpy = jest.spyOn(tenfastAdapter, 'getTenantByContactCode')
        leaseStagesSpy.mockResolvedValueOnce({
          ok: true,
          data: [{ externalId: 'R1001/02', stage, endDate: null }],
        })

        const result = await createLeaseFrom(fromDate)

        expect(result).toEqual({
          ok: false,
          err: 'rental-object-not-available',
        })
        // The lease search is stubbed, so any Tenfast request at all would
        // be a write (tenant import, lease create) or a lookup for one.
        expect(tenantSpy).not.toHaveBeenCalled()
        expect(request).not.toHaveBeenCalled()
        tenantSpy.mockRestore()
      }
    )

    it('returns "rental-object-not-available" when a lease runs until further notice', async () => {
      leaseStagesSpy.mockResolvedValueOnce({
        ok: true,
        data: [{ externalId: 'R1001/01', stage: 'active', endDate: null }],
      })

      expect(await createLeaseFrom(fromDate)).toEqual({
        ok: false,
        err: 'rental-object-not-available',
      })
    })

    it('returns "rental-object-not-available" when the lease starts on the last day of the running lease', async () => {
      leaseStagesSpy.mockResolvedValueOnce({
        ok: true,
        data: [
          {
            externalId: 'R1001/01',
            stage: 'terminationScheduled',
            endDate: new Date('2099-10-31'),
          },
        ],
      })

      expect(await createLeaseFrom(new Date('2099-10-31'))).toEqual({
        ok: false,
        err: 'rental-object-not-available',
      })
    })

    it('creates the lease when it starts the day after the running lease ends', async () => {
      leaseStagesSpy.mockResolvedValueOnce({
        ok: true,
        data: [
          {
            externalId: 'R1001/01',
            stage: 'terminationScheduled',
            endDate: new Date('2099-10-31'),
          },
          { externalId: 'R1001/00', stage: 'voided', endDate: null },
        ],
      })
      const tenantSpy = jest
        .spyOn(tenfastAdapter, 'getTenantByContactCode')
        .mockResolvedValue({ ok: true, data: factory.tenfastTenant.build() })
      const rentalObjectSpy = jest
        .spyOn(tenfastAdapter, 'getRentalObject')
        .mockResolvedValue({
          ok: true,
          data: factory.tenfastRentalObject.build(),
        })
      ;(request as jest.Mock).mockResolvedValueOnce({
        status: 200,
        data: factory.tenfastLease.build({ externalId: 'R1001/02' }),
      })

      const result = await createLeaseFrom(fromDate)

      tenantSpy.mockRestore()
      rentalObjectSpy.mockRestore()
      expect(result).toEqual({ ok: true, data: 'R1001/02' })
    })

    it('returns "could-not-find-leases" when the lease search fails', async () => {
      leaseStagesSpy.mockResolvedValueOnce({
        ok: false,
        err: 'could-not-find-leases',
      })

      expect(await createLeaseFrom(fromDate)).toEqual({
        ok: false,
        err: 'could-not-find-leases',
      })
    })
  })

  it('should return lease when all dependencies succeed and status is 200', async () => {
    // Arrange
    const mockTenant = factory.tenfastTenant.build()
    jest.spyOn(tenfastAdapter, 'getTenantByContactCode').mockResolvedValue({
      ok: true,
      data: mockTenant,
    })

    const mockRentalObject = factory.tenfastRentalObject.build()
    jest.spyOn(tenfastAdapter, 'getRentalObject').mockResolvedValue({
      ok: true,
      data: mockRentalObject,
    })

    // Mock tenfastApi.request to return a successful lease response, created
    // with the id createLease sends (the object has no earlier leases)
    const mockLease = factory.tenfastLease.build({
      externalId: 'RENTAL_CODE/01',
    })
    const mockLeaseResponse = {
      status: 200,
      data: mockLease,
    }
    ;(request as jest.Mock).mockResolvedValue(mockLeaseResponse)

    // Act
    const contact = factory.contact.build()
    const fromDate = new Date()
    const result = await tenfastAdapter.createLease(
      contact,
      'RENTAL_CODE',
      fromDate,
      false,
      []
    )

    // Assert
    expect(result).toEqual({
      ok: true,
      data: mockLease.externalId,
    })
  })

  it('does not fail when hyresgaster/hyresobjekt in the response are unpopulated ObjectId strings', async () => {
    // Arrange — only externalId is read from the response, so an unpopulated
    // response (raw ObjectId strings, which would fail TenfastLeaseSchema's
    // strict hyresgaster parse) must not matter here.
    const mockTenant = factory.tenfastTenant.build()
    jest
      .spyOn(tenfastAdapter, 'getTenantByContactCode')
      .mockResolvedValue({ ok: true, data: mockTenant })

    const mockRentalObject = factory.tenfastRentalObject.build()
    jest
      .spyOn(tenfastAdapter, 'getRentalObject')
      .mockResolvedValue({ ok: true, data: mockRentalObject })
    ;(request as jest.Mock).mockResolvedValue({
      status: 200,
      data: {
        externalId: 'RENTAL_CODE/01',
        hyresgaster: ['tenant-object-id'],
        hyresobjekt: ['rental-object-id'],
      },
    })

    // Act
    const contact = factory.contact.build()
    const result = await tenfastAdapter.createLease(
      contact,
      'RENTAL_CODE',
      new Date(),
      false,
      []
    )

    // Assert
    expect(result).toEqual({ ok: true, data: 'RENTAL_CODE/01' })
  })

  describe('lease number (AVTAL-612)', () => {
    const code = '704-703-00-0006'
    let tenantSpy: jest.SpyInstance
    let rentalObjectSpy: jest.SpyInstance
    let errorSpy: jest.SpyInstance
    let sentLease: { externalId?: string } | undefined

    beforeEach(() => {
      sentLease = undefined
      tenantSpy = jest
        .spyOn(tenfastAdapter, 'getTenantByContactCode')
        .mockResolvedValue({ ok: true, data: factory.tenfastTenant.build() })
      rentalObjectSpy = jest
        .spyOn(tenfastAdapter, 'getRentalObject')
        .mockResolvedValue({
          ok: true,
          data: factory.tenfastRentalObject.build(),
        })
      errorSpy = jest.spyOn(logger, 'error')
      ;(request as jest.Mock).mockReset()
      // Tenfast answers with the id it was sent.
      ;(request as jest.Mock).mockImplementation(({ data }) => {
        sentLease = data
        return Promise.resolve({
          status: 200,
          data: { externalId: data.externalId },
        })
      })
    })

    afterEach(() => {
      tenantSpy.mockRestore()
      rentalObjectSpy.mockRestore()
      errorSpy.mockRestore()
    })

    const createLease = (earlierLeaseIds: string[]) =>
      tenfastAdapter.createLease(
        factory.contact.build(),
        code,
        new Date(),
        false,
        earlierLeaseIds
      )

    it('sends /01 when the object has no leases in Tenfast or Xpand', async () => {
      const result = await createLease([])

      expect(sentLease?.externalId).toBe(`${code}/01`)
      expect(result).toEqual({ ok: true, data: `${code}/01` })
    })

    it('continues from the earlier leases when Tenfast has none, as on an object vacant at the migration', async () => {
      const result = await createLease([`${code}/01`, `${code}/04`])

      expect(sentLease?.externalId).toBe(`${code}/05`)
      expect(result).toEqual({ ok: true, data: `${code}/05` })
    })

    it('continues from the earlier leases when they go higher than the Tenfast leases, as on an object that already got a clashing number', async () => {
      leaseStagesSpy.mockResolvedValueOnce({
        ok: true,
        data: [
          { externalId: `${code}/01`, stage: 'terminated', endDate: null },
          { stage: 'voided', endDate: null },
        ],
      })

      await createLease([`${code}/03`, `${code}/04`])

      expect(sentLease?.externalId).toBe(`${code}/05`)
    })

    it('continues from the highest of the Tenfast leases, voided ones included, and the earlier leases', async () => {
      leaseStagesSpy.mockResolvedValueOnce({
        ok: true,
        data: [
          { externalId: `${code}/05`, stage: 'terminated', endDate: null },
          { externalId: `${code}/07M`, stage: 'voided', endDate: null },
        ],
      })

      await createLease([`${code}/06`])

      expect(sentLease?.externalId).toBe(`${code}/08`)
    })

    it.each([
      [400, 'create-lease-bad-request'],
      [409, 'lease-could-not-be-created'],
    ])(
      'logs the id it sent, once, when Tenfast refuses the lease with %i',
      async (status, err) => {
        ;(request as jest.Mock).mockResolvedValue({
          status,
          data: { error: 'refused' },
        })

        const result = await createLease([`${code}/04`])

        expect(result).toEqual({ ok: false, err })
        expect(errorSpy).toHaveBeenCalledTimes(1)
        expect(errorSpy).toHaveBeenCalledWith(
          { externalId: `${code}/05`, status, error: 'refused' },
          expect.stringContaining('did not create the lease with this id')
        )
      }
    )

    it('logs the id it sent when the create throws, as on a 5xx reply or a timeout', async () => {
      ;(request as jest.Mock).mockRejectedValue(new Error('timeout'))

      const result = await createLease([`${code}/04`])

      expect(result).toEqual({ ok: false, err: 'lease-could-not-be-created' })
      expect(errorSpy).toHaveBeenCalledTimes(1)
      expect(errorSpy).toHaveBeenCalledWith(
        expect.objectContaining({ externalId: `${code}/05` }),
        expect.stringContaining('caught exception')
      )
    })

    it('returns the id Tenfast created the lease with, and logs it, when it is not the one sent', async () => {
      ;(request as jest.Mock).mockResolvedValue({
        status: 200,
        data: { externalId: `${code}/01` },
      })

      const result = await createLease([`${code}/04`])

      expect(result).toEqual({ ok: true, data: `${code}/01` })
      expect(errorSpy).toHaveBeenCalledWith(
        { sentExternalId: `${code}/05`, externalId: `${code}/01` },
        expect.stringContaining('another id than the one sent')
      )
    })
  })

  describe('VAT rent row article swap', () => {
    // Each test here fetches the module-level articles cache (TTL: 5 min),
    // so each needs its own system time to avoid reusing a previous test's
    // cached catalog — see the `tag propagation` describe above for the same
    // pattern applied to the tags cache.
    afterEach(() => {
      jest.useRealTimers()
    })

    it('replaces a rent row article with its VAT counterpart (code + "M") when includeVAT is true', async () => {
      // Arrange
      jest.useFakeTimers()
      jest.setSystemTime(new Date('2020-01-01'))

      const mockTenant = factory.tenfastTenant.build()
      jest
        .spyOn(tenfastAdapter, 'getTenantByContactCode')
        .mockResolvedValue({ ok: true, data: mockTenant })

      const baseArticle = factory.tenfastArticle.build({
        code: 'HYRAG',
        vat: 0,
      })
      const vatArticle = factory.tenfastArticle.build({
        code: 'HYRAGM',
        vat: 0.25,
      })
      const rentRow = factory.tenfastInvoiceRow.build({
        article: baseArticle._id,
        vat: 0,
        consolidationLabel: 'Hyra lokal',
      })
      const mockRentalObject = factory.tenfastRentalObject.build({
        hyror: [rentRow],
      })
      jest
        .spyOn(tenfastAdapter, 'getRentalObject')
        .mockResolvedValue({ ok: true, data: mockRentalObject })

      let leaseRequestData: any
      ;(request as jest.Mock).mockImplementation(
        ({ url, data }: { url: string; data?: any }) => {
          if (url.includes('/hyresvard/articles')) {
            return Promise.resolve({
              status: 200,
              data: [baseArticle, vatArticle],
            })
          }
          leaseRequestData = data
          return Promise.resolve({ status: 200, data: {} })
        }
      )

      // Act
      const contact = factory.contact.build()
      const fromDate = new Date()
      await tenfastAdapter.createLease(
        contact,
        'RENTAL_CODE',
        fromDate,
        true,
        []
      )

      // Assert
      expect(leaseRequestData.hyror[0].article).toBe(vatArticle._id)
      expect(leaseRequestData.hyror[0].vat).toBe(0.25)
      expect(leaseRequestData.hyror[0].consolidationLabel).toBe('Hyra lokal')
      expect(leaseRequestData.vatEnabled).toBe(true)
    })

    it('leaves a rent row untouched when its article has no VAT counterpart, even when includeVAT is true', async () => {
      // Arrange — different system time than the previous test, so the
      // cached catalog from that test is stale.
      jest.useFakeTimers()
      jest.setSystemTime(new Date('2020-01-02'))

      const mockTenant = factory.tenfastTenant.build()
      jest
        .spyOn(tenfastAdapter, 'getTenantByContactCode')
        .mockResolvedValue({ ok: true, data: mockTenant })

      const baseArticle = factory.tenfastArticle.build({
        code: 'DEPOSIT',
        vat: 0,
      })
      const rentRow = factory.tenfastInvoiceRow.build({
        article: baseArticle._id,
        vat: 0,
      })
      const mockRentalObject = factory.tenfastRentalObject.build({
        hyror: [rentRow],
      })
      jest
        .spyOn(tenfastAdapter, 'getRentalObject')
        .mockResolvedValue({ ok: true, data: mockRentalObject })

      let leaseRequestData: any
      ;(request as jest.Mock).mockImplementation(
        ({ url, data }: { url: string; data?: any }) => {
          if (url.includes('/hyresvard/articles')) {
            // No "DEPOSITM" article exists in the catalog.
            return Promise.resolve({ status: 200, data: [baseArticle] })
          }
          leaseRequestData = data
          return Promise.resolve({ status: 200, data: {} })
        }
      )

      // Act
      const contact = factory.contact.build()
      const fromDate = new Date()
      await tenfastAdapter.createLease(
        contact,
        'RENTAL_CODE',
        fromDate,
        true,
        []
      )

      // Assert
      expect(leaseRequestData.hyror[0].article).toBe(baseArticle._id)
      expect(leaseRequestData.hyror[0].vat).toBe(0)
    })

    it('fails the lease instead of creating it without VAT when the article catalog cannot be fetched', async () => {
      // Arrange
      jest.useFakeTimers()
      jest.setSystemTime(new Date('2020-01-03'))

      const mockTenant = factory.tenfastTenant.build()
      jest
        .spyOn(tenfastAdapter, 'getTenantByContactCode')
        .mockResolvedValue({ ok: true, data: mockTenant })

      const rentRow = factory.tenfastInvoiceRow.build({
        article: 'some-article-id',
      })
      const mockRentalObject = factory.tenfastRentalObject.build({
        hyror: [rentRow],
      })
      jest
        .spyOn(tenfastAdapter, 'getRentalObject')
        .mockResolvedValue({ ok: true, data: mockRentalObject })

      ;(request as jest.Mock).mockImplementation(({ url }: { url: string }) => {
        if (url.includes('/hyresvard/articles')) {
          return Promise.resolve({ status: 500, data: { error: 'boom' } })
        }
        throw new Error('should not reach create-avtal when VAT lookup fails')
      })

      // Act
      const contact = factory.contact.build()
      const fromDate = new Date()
      const result = await tenfastAdapter.createLease(
        contact,
        'RENTAL_CODE',
        fromDate,
        true,
        []
      )

      // Assert
      expect(result).toEqual({ ok: false, err: 'could-not-fetch-articles' })
    })

    it('swaps only the matched row and leaves the unmatched row untouched in a multi-row lease', async () => {
      // Arrange
      jest.useFakeTimers()
      jest.setSystemTime(new Date('2020-01-04'))

      const mockTenant = factory.tenfastTenant.build()
      jest
        .spyOn(tenfastAdapter, 'getTenantByContactCode')
        .mockResolvedValue({ ok: true, data: mockTenant })

      const baseArticle = factory.tenfastArticle.build({
        code: 'HYRAG',
        vat: 0,
      })
      const vatArticle = factory.tenfastArticle.build({
        code: 'HYRAGM',
        vat: 0.25,
      })
      const depositArticle = factory.tenfastArticle.build({
        code: 'DEPOSIT',
        vat: 0,
      })
      const matchedRow = factory.tenfastInvoiceRow.build({
        article: baseArticle._id,
        vat: 0,
      })
      const unmatchedRow = factory.tenfastInvoiceRow.build({
        article: depositArticle._id,
        vat: 0,
      })
      const mockRentalObject = factory.tenfastRentalObject.build({
        hyror: [matchedRow, unmatchedRow],
      })
      jest
        .spyOn(tenfastAdapter, 'getRentalObject')
        .mockResolvedValue({ ok: true, data: mockRentalObject })

      let leaseRequestData: any
      ;(request as jest.Mock).mockImplementation(
        ({ url, data }: { url: string; data?: any }) => {
          if (url.includes('/hyresvard/articles')) {
            return Promise.resolve({
              status: 200,
              data: [baseArticle, vatArticle, depositArticle],
            })
          }
          leaseRequestData = data
          return Promise.resolve({ status: 200, data: {} })
        }
      )

      // Act
      const contact = factory.contact.build()
      const fromDate = new Date()
      await tenfastAdapter.createLease(
        contact,
        'RENTAL_CODE',
        fromDate,
        true,
        []
      )

      // Assert
      expect(leaseRequestData.hyror[0].article).toBe(vatArticle._id)
      expect(leaseRequestData.hyror[0].vat).toBe(0.25)
      expect(leaseRequestData.hyror[1].article).toBe(depositArticle._id)
      expect(leaseRequestData.hyror[1].vat).toBe(0)
    })
  })

  it('passes rent rows through unmodified and does not fetch articles when includeVAT is false', async () => {
    // Arrange — a non-zero vat is used to prove rows really are passed
    // through as-is (not force-zeroed); see the comment on buildLeaseRequestData
    // for why this is deliberately a pass-through (confirmed with product,
    // AVTAL-326).
    const mockTenant = factory.tenfastTenant.build()
    jest
      .spyOn(tenfastAdapter, 'getTenantByContactCode')
      .mockResolvedValue({ ok: true, data: mockTenant })

    const rentRow = factory.tenfastInvoiceRow.build({
      article: 'some-article-id',
      vat: 0.25,
      includeInContract: false,
      consolidationLabel: 'Hyra bilplats',
    })
    const mockRentalObject = factory.tenfastRentalObject.build({
      hyror: [rentRow],
    })
    jest
      .spyOn(tenfastAdapter, 'getRentalObject')
      .mockResolvedValue({ ok: true, data: mockRentalObject })

    ;(request as jest.Mock).mockClear()
    let leaseRequestData: any
    ;(request as jest.Mock).mockImplementation(
      ({ data }: { url: string; data?: any }) => {
        leaseRequestData = data
        return Promise.resolve({ status: 200, data: {} })
      }
    )

    // Act
    const contact = factory.contact.build()
    const fromDate = new Date()
    await tenfastAdapter.createLease(
      contact,
      'RENTAL_CODE',
      fromDate,
      false,
      []
    )

    // Assert
    const requestedUrls = (request as jest.Mock).mock.calls.map(
      ([call]) => call.url
    )
    expect(
      requestedUrls.some((url: string) => url.includes('/hyresvard/articles'))
    ).toBe(false)
    expect(leaseRequestData.hyror[0].article).toBe('some-article-id')
    expect(leaseRequestData.hyror[0].vat).toBe(0.25)
    // Read for the rent total only, never sent back to Tenfast.
    expect(leaseRequestData.hyror[0]).not.toHaveProperty('includeInContract')
    expect(leaseRequestData.hyror[0].consolidationLabel).toBe('Hyra bilplats')
    expect(leaseRequestData.vatEnabled).toBe(false)
    expect(leaseRequestData.aviseringsTyp).toBe('stralfors')
  })

  it('should return lease when all dependencies succeed and status is 201', async () => {
    // Arrange
    const mockTenant = factory.tenfastTenant.build()
    jest.spyOn(tenfastAdapter, 'getTenantByContactCode').mockResolvedValue({
      ok: true,
      data: mockTenant,
    })

    const mockRentalObject = factory.tenfastRentalObject.build()
    jest.spyOn(tenfastAdapter, 'getRentalObject').mockResolvedValue({
      ok: true,
      data: mockRentalObject,
    })

    const mockLease = factory.tenfastLease.build()
    const mockLeaseResponse = {
      status: 201,
      data: mockLease,
    }
    ;(request as jest.Mock).mockResolvedValue(mockLeaseResponse)

    // Act
    const contact = factory.contact.build()
    const fromDate = new Date()
    const result = await tenfastAdapter.createLease(
      contact,
      'RENTAL_CODE',
      fromDate,
      false,
      []
    )

    // Assert
    expect(result).toEqual({
      ok: true,
      data: mockLease.externalId,
    })
  })

  it('should return error "could-not-parse-lease" when Tenfast\'s create-lease response fails schema validation', async () => {
    // Arrange
    const mockTenant = factory.tenfastTenant.build()
    jest.spyOn(tenfastAdapter, 'getTenantByContactCode').mockResolvedValue({
      ok: true,
      data: mockTenant,
    })

    const mockRentalObject = factory.tenfastRentalObject.build()
    jest.spyOn(tenfastAdapter, 'getRentalObject').mockResolvedValue({
      ok: true,
      data: mockRentalObject,
    })
    ;(request as jest.Mock).mockResolvedValue({ status: 200, data: {} })

    // Act
    const contact = factory.contact.build()
    const fromDate = new Date()
    const result = await tenfastAdapter.createLease(
      contact,
      'RENTAL_CODE',
      fromDate,
      false,
      []
    )

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'could-not-parse-lease',
    })
  })

  it('should return error "could-not-retrieve-tenant" when getOrCreateTenant fails or returns no data', async () => {
    // Arrange
    jest.spyOn(tenfastAdapter, 'getTenantByContactCode').mockResolvedValue({
      ok: false,
      err: 'could-not-retrieve-tenant',
    })

    const contact = factory.contact.build()
    const fromDate = new Date()

    // Act
    const result = await tenfastAdapter.createLease(
      contact,
      'RENTAL_CODE',
      fromDate,
      true,
      []
    )

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'could-not-retrieve-tenant',
    })
  })

  it('should return error "could-not-find-rental-object" when getRentalObject fails or returns no data', async () => {
    // Arrange
    const mockTenant = factory.tenfastTenant.build()
    jest.spyOn(tenfastAdapter, 'getTenantByContactCode').mockResolvedValue({
      ok: true,
      data: mockTenant,
    })

    jest.spyOn(tenfastAdapter, 'getRentalObject').mockResolvedValue({
      ok: false,
      err: 'could-not-fetch-rental-object',
    })

    const contact = factory.contact.build()
    const fromDate = new Date()

    // Act
    const result = await tenfastAdapter.createLease(
      contact,
      'RENTAL_CODE',
      fromDate,
      true,
      []
    )

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'could-not-find-rental-object',
    })
  })

  it('should return error "rent-article-is-missing" when getRentalObject returns a rental object without rent article', async () => {
    // Arrange
    const mockTenant = factory.tenfastTenant.build()
    jest.spyOn(tenfastAdapter, 'getTenantByContactCode').mockResolvedValue({
      ok: true,
      data: mockTenant,
    })

    const mockRentalObject = factory.tenfastRentalObject.build()
    mockRentalObject.hyror = [] // Remove rent articles to simulate missing rent article

    jest.spyOn(tenfastAdapter, 'getRentalObject').mockResolvedValue({
      ok: true,
      data: mockRentalObject,
    })

    const contact = factory.contact.build()
    const fromDate = new Date()

    // Act
    const result = await tenfastAdapter.createLease(
      contact,
      'RENTAL_CODE',
      fromDate,
      true,
      []
    )

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'rent-article-is-missing',
    })
  })

  it('should return error "create-lease-bad-request" when leaseResponse status is 400', async () => {
    // Arrange
    const mockTenant = factory.tenfastTenant.build()
    jest.spyOn(tenfastAdapter, 'getTenantByContactCode').mockResolvedValue({
      ok: true,
      data: mockTenant,
    })

    const mockRentalObject = factory.tenfastRentalObject.build()
    jest.spyOn(tenfastAdapter, 'getRentalObject').mockResolvedValue({
      ok: true,
      data: mockRentalObject,
    })

    const mockLeaseResponse = {
      status: 400,
      data: { error: 'Bad request' },
    }
    ;(request as jest.Mock).mockResolvedValue(mockLeaseResponse)

    // Act
    const contact = factory.contact.build()
    const fromDate = new Date()
    const result = await tenfastAdapter.createLease(
      contact,
      'RENTAL_CODE',
      fromDate,
      false,
      []
    )

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'create-lease-bad-request',
    })
  })

  it('should return error "lease-could-not-be-created" when leaseResponse status is not 200, 201, or 400', async () => {
    // Arrange
    const mockTenant = factory.tenfastTenant.build()
    jest.spyOn(tenfastAdapter, 'getTenantByContactCode').mockResolvedValue({
      ok: true,
      data: mockTenant,
    })

    const mockRentalObject = factory.tenfastRentalObject.build()
    jest.spyOn(tenfastAdapter, 'getRentalObject').mockResolvedValue({
      ok: true,
      data: mockRentalObject,
    })

    const mockLeaseResponse = {
      status: 500,
      data: { error: 'Internal server error' },
    }
    ;(request as jest.Mock).mockResolvedValue(mockLeaseResponse)

    // Act
    const contact = factory.contact.build()
    const fromDate = new Date()
    const result = await tenfastAdapter.createLease(
      contact,
      'RENTAL_CODE',
      fromDate,
      false,
      []
    )

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'lease-could-not-be-created',
    })
  })

  it('should return error "lease-could-not-be-created" when tenfastApiRequest throws an exception', async () => {
    // Arrange
    const mockTenant = factory.tenfastTenant.build()
    jest.spyOn(tenfastAdapter, 'getTenantByContactCode').mockResolvedValue({
      ok: true,
      data: mockTenant,
    })

    const mockRentalObject = factory.tenfastRentalObject.build()
    jest.spyOn(tenfastAdapter, 'getRentalObject').mockResolvedValue({
      ok: true,
      data: mockRentalObject,
    })
    ;(request as jest.Mock).mockRejectedValue(new Error('Network error'))

    // Act
    const contact = factory.contact.build()
    const fromDate = new Date()
    const result = await tenfastAdapter.createLease(
      contact,
      'RENTAL_CODE',
      fromDate,
      false,
      []
    )

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'lease-could-not-be-created',
    })
  })
})

describe(tenfastAdapter.importLease, () => {
  const leaseId = '216-704-00-0022/02'
  const rentalObjectCode = '216-704-00-0022'
  const fromDate = new Date('2025-01-01T00:00:00.000Z')

  beforeEach(() => {
    jest.clearAllMocks()
    // Default: no existing lease, so the create path runs as before. Tests
    // for the idempotency guard itself override this per-test.
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValue({ ok: false, err: 'not-found' })
  })

  // Restore the getLeaseByExternalId spy so it doesn't leak into the
  // separate describe(tenfastAdapter.getLeaseByExternalId, ...) suite below,
  // which needs the real implementation.
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('skips creating a lease and returns the existing one when externalId already exists', async () => {
    const existingLease = factory.tenfastLease.build({
      _id: 'existing-lease-id',
      startDate: fromDate,
    })
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValue({ ok: true, data: existingLease })
    const getTenantSpy = jest.spyOn(tenfastAdapter, 'getTenantByContactCode')
    const getRentalObjectSpy = jest.spyOn(tenfastAdapter, 'getRentalObject')

    const result = await tenfastAdapter.importLease(
      leaseId,
      'P12345',
      rentalObjectCode,
      fromDate
    )

    expect(result).toEqual({
      ok: true,
      data: { _id: 'existing-lease-id', hasContractFile: true },
    })
    expect(request).not.toHaveBeenCalled()
    expect(getTenantSpy).not.toHaveBeenCalled()
    expect(getRentalObjectSpy).not.toHaveBeenCalled()
  })

  it('returns the existing lease when both start dates fall on the same Swedish day', async () => {
    jest.spyOn(tenfastAdapter, 'getLeaseByExternalId').mockResolvedValue({
      ok: true,
      data: factory.tenfastLease.build({
        _id: 'existing-lease-id',
        startDate: new Date('2027-01-31T23:00:00.000Z'),
      }),
    })

    const result = await tenfastAdapter.importLease(
      leaseId,
      'P12345',
      rentalObjectCode,
      new Date('2027-02-01T00:00:00.000Z')
    )

    expect(result).toEqual({
      ok: true,
      data: { _id: 'existing-lease-id', hasContractFile: true },
    })
    expect(request).not.toHaveBeenCalled()
  })

  it('returns "lease-number-taken" when a voided lease has the number, even with the same start day', async () => {
    jest.spyOn(tenfastAdapter, 'getLeaseByExternalId').mockResolvedValue({
      ok: true,
      data: factory.tenfastLease.build({
        externalId: leaseId,
        stage: 'voided',
        startDate: fromDate,
      }),
    })

    const result = await tenfastAdapter.importLease(
      leaseId,
      'P12345',
      rentalObjectCode,
      fromDate
    )

    expect(result).toEqual({
      ok: false,
      err: 'lease-number-taken',
      detail: `${leaseId} is held by a voided lease in Tenfast`,
    })
    expect(request).not.toHaveBeenCalled()
  })

  it('returns "lease-number-taken" when the existing lease with the number starts on another day', async () => {
    const existingLease = factory.tenfastLease.build({
      externalId: leaseId,
      stage: 'terminated',
      startDate: new Date('2025-03-01T00:00:00.000Z'),
    })
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValue({ ok: true, data: existingLease })
    const getTenantSpy = jest.spyOn(tenfastAdapter, 'getTenantByContactCode')
    const getRentalObjectSpy = jest.spyOn(tenfastAdapter, 'getRentalObject')

    const result = await tenfastAdapter.importLease(
      leaseId,
      'P12345',
      rentalObjectCode,
      new Date('2027-02-01T00:00:00.000Z')
    )

    expect(result).toEqual({
      ok: false,
      err: 'lease-number-taken',
      detail: `${leaseId} in Tenfast is terminated from 2025-03-01, Xpand starts 2027-02-01`,
    })
    expect(request).not.toHaveBeenCalled()
    expect(getTenantSpy).not.toHaveBeenCalled()
    expect(getRentalObjectSpy).not.toHaveBeenCalled()
  })

  const importOverLeaseStartingAnotherDay = (stage: string) => {
    jest.spyOn(tenfastAdapter, 'getLeaseByExternalId').mockResolvedValue({
      ok: true,
      data: factory.tenfastLease.build({
        externalId: leaseId,
        stage,
        startDate: new Date('2025-03-01T00:00:00.000Z'),
      }),
    })
    return tenfastAdapter.importLease(
      leaseId,
      'P12345',
      rentalObjectCode,
      fromDate
    )
  }

  it.each(['active', 'upcoming', 'preTermination'])(
    'returns "lease-start-date-mismatch" when the %s lease with the number starts on another day',
    async (stage) => {
      const result = await importOverLeaseStartingAnotherDay(stage)

      expect(result).toEqual({
        ok: false,
        err: 'lease-start-date-mismatch',
        detail: `${leaseId} in Tenfast is ${stage} from 2025-03-01, Xpand starts 2025-01-01`,
      })
      expect(request).not.toHaveBeenCalled()
    }
  )

  it('calls the number taken only when the lease starting on another day has ended or is ending', async () => {
    const errors: Record<string, string> = {}
    for (const stage of [
      'voided',
      'terminated',
      'archived',
      'terminationScheduled',
      'active',
    ]) {
      const result = await importOverLeaseStartingAnotherDay(stage)
      errors[stage] = result.ok ? 'ok' : result.err
    }

    expect(errors).toEqual({
      voided: 'lease-number-taken',
      terminated: 'lease-number-taken',
      archived: 'lease-number-taken',
      terminationScheduled: 'lease-number-taken',
      active: 'lease-start-date-mismatch',
    })
  })

  it('returns "unknown" when checking for an existing lease fails', async () => {
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValue({ ok: false, err: 'unknown' })

    const result = await tenfastAdapter.importLease(
      leaseId,
      'P12345',
      rentalObjectCode,
      fromDate
    )

    expect(result).toEqual({ ok: false, err: 'unknown' })
    expect(request).not.toHaveBeenCalled()
  })

  it('sends externalId=leaseId and the expected sync payload to Tenfast', async () => {
    const mockTenant = factory.tenfastTenant.build()
    jest.spyOn(tenfastAdapter, 'getTenantByContactCode').mockResolvedValue({
      ok: true,
      data: mockTenant,
    })

    // includeInContract is read for the rent total only, never sent back.
    // consolidationLabel must reach the lease's rows.
    const mockRentalObject = factory.tenfastRentalObject.build({
      hyror: [
        factory.tenfastInvoiceRow.build({
          includeInContract: false,
          consolidationLabel: 'Hyra bostad',
        }),
      ],
    })
    jest.spyOn(tenfastAdapter, 'getRentalObject').mockResolvedValue({
      ok: true,
      data: mockRentalObject,
    })
    ;(request as jest.Mock).mockResolvedValue({
      status: 201,
      data: { _id: 'created-lease-id' },
    })

    const result = await tenfastAdapter.importLease(
      leaseId,
      'P12345',
      rentalObjectCode,
      fromDate
    )

    expect(result).toEqual({
      ok: true,
      data: { _id: 'created-lease-id', hasContractFile: false },
    })

    expect(request).toHaveBeenCalledTimes(1)
    const call = (request as jest.Mock).mock.calls[0][0]
    expect(call.method).toBe('post')
    expect(call.data).toEqual({
      externalId: leaseId,
      hyresgaster: [mockTenant._id],
      hyresobjekt: [mockRentalObject._id],
      startDate: fromDate.toISOString(),
      avtalsbyggare: false,
      aviseringsTyp: 'stralfors',
      aviseringsFrekvens: '1m',
      forskottAvisering: '12d',
      betalningsOffset: '1d',
      betalasForskott: true,
      hyror: (mockRentalObject.hyror ?? []).map(
        ({ _id, includeInContract: _includeInContract, ...rest }) => ({
          ...rest,
          hyresobjekt: mockRentalObject._id,
        })
      ),
      method: 'import',
      signed: true,
    })
    expect(call.data.hyror[0].consolidationLabel).toBe('Hyra bostad')
  })

  it('returns "could-not-retrieve-tenant" when getTenantByContactCode fails', async () => {
    jest.spyOn(tenfastAdapter, 'getTenantByContactCode').mockResolvedValue({
      ok: false,
      err: 'could-not-retrieve-tenant',
    })

    const result = await tenfastAdapter.importLease(
      leaseId,
      'P12345',
      rentalObjectCode,
      fromDate
    )

    expect(result).toEqual({ ok: false, err: 'could-not-retrieve-tenant' })
    expect(request).not.toHaveBeenCalled()
  })

  it('imports the contact via /hyresgaster/import-contact when tenant does not yet exist', async () => {
    jest.spyOn(tenfastAdapter, 'getTenantByContactCode').mockResolvedValue({
      ok: true,
      data: null,
    })
    const importedTenant = factory.tenfastTenant.build({
      _id: 'imported-tenant-id',
    })
    jest
      .spyOn(tenfastAdapter, 'importContact')
      .mockResolvedValue({ ok: true, data: importedTenant })

    const mockRentalObject = factory.tenfastRentalObject.build()
    jest.spyOn(tenfastAdapter, 'getRentalObject').mockResolvedValue({
      ok: true,
      data: mockRentalObject,
    })
    ;(request as jest.Mock).mockResolvedValue({
      status: 201,
      data: { _id: 'created-lease-id' },
    })

    const result = await tenfastAdapter.importLease(
      leaseId,
      'P12345',
      rentalObjectCode,
      fromDate
    )

    expect(result).toEqual({
      ok: true,
      data: { _id: 'created-lease-id', hasContractFile: false },
    })
    expect(tenfastAdapter.importContact).toHaveBeenCalledWith('P12345')
    const leaseCall = (request as jest.Mock).mock.calls.at(-1)![0]
    expect(leaseCall.data.hyresgaster).toEqual(['imported-tenant-id'])
  })

  it('returns "could-not-create-tenant" when import-contact fails', async () => {
    jest.spyOn(tenfastAdapter, 'getTenantByContactCode').mockResolvedValue({
      ok: true,
      data: null,
    })
    jest.spyOn(tenfastAdapter, 'importContact').mockResolvedValue({
      ok: false,
      err: 'tenant-could-not-be-created',
    })

    const result = await tenfastAdapter.importLease(
      leaseId,
      'P12345',
      rentalObjectCode,
      fromDate
    )

    expect(result).toEqual({ ok: false, err: 'could-not-create-tenant' })
  })

  it('returns "could-not-find-rental-object" when rental object lookup fails', async () => {
    const mockTenant = factory.tenfastTenant.build()
    jest.spyOn(tenfastAdapter, 'getTenantByContactCode').mockResolvedValue({
      ok: true,
      data: mockTenant,
    })

    jest.spyOn(tenfastAdapter, 'getRentalObject').mockResolvedValue({
      ok: false,
      err: 'could-not-fetch-rental-object',
    })

    const result = await tenfastAdapter.importLease(
      leaseId,
      'P12345',
      rentalObjectCode,
      fromDate
    )

    expect(result).toEqual({ ok: false, err: 'could-not-find-rental-object' })
    expect(request).not.toHaveBeenCalled()
  })

  it('returns "lease-rejected" when Tenfast returns non-2xx', async () => {
    const mockTenant = factory.tenfastTenant.build()
    jest.spyOn(tenfastAdapter, 'getTenantByContactCode').mockResolvedValue({
      ok: true,
      data: mockTenant,
    })

    const mockRentalObject = factory.tenfastRentalObject.build()
    jest.spyOn(tenfastAdapter, 'getRentalObject').mockResolvedValue({
      ok: true,
      data: mockRentalObject,
    })
    const leaseStagesSpy = jest
      .spyOn(tenfastAdapter, 'getLeaseStagesForRentalObject')
      .mockResolvedValue({ ok: true, data: [] })
    ;(request as jest.Mock).mockResolvedValue({
      status: 409,
      data: { error: 'boom' },
    })

    const result = await tenfastAdapter.importLease(
      leaseId,
      'P12345',
      rentalObjectCode,
      fromDate
    )

    expect(result).toEqual({
      ok: false,
      err: 'lease-rejected',
      status: 409,
      tenfastError: 'boom',
    })
    expect(leaseStagesSpy).toHaveBeenCalledWith(rentalObjectCode)
  })

  describe('when Tenfast refuses the import', () => {
    let leaseStagesSpy: jest.SpyInstance

    beforeEach(() => {
      jest.spyOn(tenfastAdapter, 'getTenantByContactCode').mockResolvedValue({
        ok: true,
        data: factory.tenfastTenant.build(),
      })
      jest.spyOn(tenfastAdapter, 'getRentalObject').mockResolvedValue({
        ok: true,
        data: factory.tenfastRentalObject.build(),
      })
      leaseStagesSpy = jest
        .spyOn(tenfastAdapter, 'getLeaseStagesForRentalObject')
        .mockResolvedValue({ ok: true, data: [] })
    })

    const importRefused = (status: number, data: unknown) => {
      ;(request as jest.Mock).mockResolvedValue({ status, data })
      return tenfastAdapter.importLease(
        leaseId,
        'P12345',
        rentalObjectCode,
        fromDate
      )
    }

    it('lists the body fields when Tenfast gives no error string', async () => {
      const result = await importRefused(409, {
        code: 'AVTAL_OVERLAP',
        message: 'Överlappar',
      })

      expect(result).toEqual({
        ok: false,
        err: 'lease-rejected',
        status: 409,
        tenfastError: 'code=AVTAL_OVERLAP, message=Överlappar',
      })
    })

    it('says there was no error body when Tenfast sends none', async () => {
      const result = await importRefused(400, '')

      expect(result).toEqual({
        ok: false,
        err: 'lease-rejected',
        status: 400,
        tenfastError: 'no error body',
      })
    })

    it('keeps a reason that Tenfast nests in an object', async () => {
      const result = await importRefused(409, {
        error: { message: 'Överlappar' },
      })

      expect(result).toEqual({
        ok: false,
        err: 'lease-rejected',
        status: 409,
        tenfastError: 'error={"message":"Överlappar"}',
      })
    })

    it('cuts a long error string to 300 characters and passes a short plain body on whole', async () => {
      const longError = await importRefused(400, {
        error: 'a'.repeat(300) + 'b'.repeat(100),
      })
      const plainBody = await importRefused(400, 'Bad Request')

      expect(longError).toMatchObject({ tenfastError: 'a'.repeat(300) })
      expect(plainBody).toMatchObject({ tenfastError: 'Bad Request' })
    })

    it.each(['voided', 'terminated'] as const)(
      'returns "lease-number-taken" when a %s lease on the object holds the number',
      async (stage) => {
        leaseStagesSpy.mockResolvedValue({
          ok: true,
          data: [{ externalId: leaseId, stage, endDate: null }],
        })

        const result = await importRefused(400, { error: 'refused' })

        expect(result).toEqual({
          ok: false,
          err: 'lease-number-taken',
          detail: `${leaseId} is held by a ${stage} lease in Tenfast`,
        })
        expect(leaseStagesSpy).toHaveBeenCalledWith(rentalObjectCode)
      }
    )

    it('returns "lease-rejected" when the object only holds the number with an M suffix', async () => {
      leaseStagesSpy.mockResolvedValue({
        ok: true,
        data: [{ externalId: `${leaseId}M`, stage: 'voided', endDate: null }],
      })

      const result = await importRefused(400, { error: 'refused' })

      expect(result).toEqual({
        ok: false,
        err: 'lease-rejected',
        status: 400,
        tenfastError: 'refused',
      })
    })

    it('returns "lease-rejected" when the lease search fails', async () => {
      leaseStagesSpy.mockResolvedValue({
        ok: false,
        err: 'could-not-find-leases',
      })

      const result = await importRefused(400, { error: 'refused' })

      expect(result).toEqual({
        ok: false,
        err: 'lease-rejected',
        status: 400,
        tenfastError: 'refused',
      })
    })

    it('returns "lease-rejected" with the 409 when no lease on the object has the number', async () => {
      leaseStagesSpy.mockResolvedValue({
        ok: true,
        data: [
          {
            externalId: `${rentalObjectCode}/01`,
            stage: 'terminated',
            endDate: null,
          },
        ],
      })

      const result = await importRefused(409, { error: 'refused' })

      expect(result).toEqual({
        ok: false,
        err: 'lease-rejected',
        status: 409,
        tenfastError: 'refused',
      })
    })
  })

  it('returns "unknown" when the request throws', async () => {
    const mockTenant = factory.tenfastTenant.build()
    jest.spyOn(tenfastAdapter, 'getTenantByContactCode').mockResolvedValue({
      ok: true,
      data: mockTenant,
    })

    const mockRentalObject = factory.tenfastRentalObject.build()
    jest.spyOn(tenfastAdapter, 'getRentalObject').mockResolvedValue({
      ok: true,
      data: mockRentalObject,
    })
    ;(request as jest.Mock).mockRejectedValue(new Error('Network error'))

    const result = await tenfastAdapter.importLease(
      leaseId,
      'P12345',
      rentalObjectCode,
      fromDate
    )

    expect(result).toEqual({ ok: false, err: 'unknown' })
  })
})

describe(tenfastAdapter.preliminaryTerminateLease, () => {
  const leaseId = '216-704-00-0022/02'
  const contactCode = 'P12345'
  const lastDebitDate = new Date('2025-12-31')
  const desiredMoveDate = new Date('2025-12-31')
  const reason = 'Flyttar till annan ort'

  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('should successfully terminate lease when all requests succeed', async () => {
    // Arrange
    const mockLeaseResponse = {
      status: 200,
      data: {
        _id: '693aa758ba075dbac223a1ff',
        externalId: leaseId,
      },
    }

    const mockTerminationResponse = {
      status: 200,
      data: { message: 'Signerings begäran skickad' },
    }

    ;(request as jest.Mock)
      .mockResolvedValueOnce(mockLeaseResponse) // Get lease by externalId
      .mockResolvedValueOnce(mockTerminationResponse) // Terminate lease

    // Act
    const result = await tenfastAdapter.preliminaryTerminateLease(
      leaseId,
      contactCode,
      lastDebitDate,
      desiredMoveDate,
      reason
    )

    // Assert
    expect(result).toEqual({
      ok: true,
      data: { message: 'Signerings begäran skickad' },
    })
    expect(request).toHaveBeenCalledTimes(2)
    expect(request).toHaveBeenNthCalledWith(1, {
      method: 'get',
      url: expect.stringContaining(
        `/v1/hyresvard/extras/avtal/${encodeURIComponent(leaseId)}`
      ),
    })
    expect(request).toHaveBeenNthCalledWith(2, {
      method: 'patch',
      url: expect.stringContaining(
        '/v1/hyresvard/avtal/693aa758ba075dbac223a1ff/send-simplesign-termination'
      ),
      data: {
        endDate: '2025-12-31',
        cancelledByType: 'hyresgast',
        reason,
        preferredMoveOutDate: '2025-12-31',
      },
    })
  })

  it('should send dates given as Swedish midnight as the Swedish day', async () => {
    // Arrange
    ;(request as jest.Mock)
      .mockResolvedValueOnce({
        status: 200,
        data: { _id: '693aa758ba075dbac223a1ff', externalId: leaseId },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: { message: 'Signerings begäran skickad' },
      })

    // Act: 23:00 UTC on Dec 30 is midnight on Dec 31 in Sweden
    await tenfastAdapter.preliminaryTerminateLease(
      leaseId,
      contactCode,
      new Date('2025-12-30T23:00:00.000Z'),
      new Date('2025-12-14T23:00:00.000Z'),
      reason
    )

    // Assert
    expect(request).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({
          endDate: '2025-12-31',
          preferredMoveOutDate: '2025-12-15',
        }),
      })
    )
  })

  it('should return "lease-not-found" when lease lookup returns 404', async () => {
    // Arrange
    const mockLeaseResponse = {
      status: 404,
      data: { error: 'Not found' },
    }

    ;(request as jest.Mock).mockResolvedValueOnce(mockLeaseResponse)

    // Act
    const result = await tenfastAdapter.preliminaryTerminateLease(
      leaseId,
      contactCode,
      lastDebitDate,
      desiredMoveDate,
      reason
    )

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'lease-not-found',
    })
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('should return "termination-failed" when lease lookup fails with non-404 error', async () => {
    // Arrange
    const mockLeaseResponse = {
      status: 500,
      data: { error: 'Internal server error' },
    }

    ;(request as jest.Mock).mockResolvedValueOnce(mockLeaseResponse)

    // Act
    const result = await tenfastAdapter.preliminaryTerminateLease(
      leaseId,
      contactCode,
      lastDebitDate,
      desiredMoveDate,
      reason
    )

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'termination-failed',
    })
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('should return "termination-failed" when termination request returns 400', async () => {
    // Arrange
    const mockLeaseResponse = {
      status: 200,
      data: { _id: '693aa758ba075dbac223a1ff' },
    }

    const mockTerminationResponse = {
      status: 400,
      data: { error: 'Invalid request data' },
    }

    ;(request as jest.Mock)
      .mockResolvedValueOnce(mockLeaseResponse)
      .mockResolvedValueOnce(mockTerminationResponse)

    // Act
    const result = await tenfastAdapter.preliminaryTerminateLease(
      leaseId,
      contactCode,
      lastDebitDate,
      desiredMoveDate,
      reason
    )

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'termination-failed',
    })
  })

  it('should return "lease-not-found" when termination request returns 404', async () => {
    // Arrange
    const mockLeaseResponse = {
      status: 200,
      data: { _id: '693aa758ba075dbac223a1ff' },
    }

    const mockTerminationResponse = {
      status: 404,
      data: { error: 'Lease not found' },
    }

    ;(request as jest.Mock)
      .mockResolvedValueOnce(mockLeaseResponse)
      .mockResolvedValueOnce(mockTerminationResponse)

    // Act
    const result = await tenfastAdapter.preliminaryTerminateLease(
      leaseId,
      contactCode,
      lastDebitDate,
      desiredMoveDate,
      reason
    )

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'lease-not-found',
    })
  })

  it('should return "termination-failed" when termination request returns 500', async () => {
    // Arrange
    const mockLeaseResponse = {
      status: 200,
      data: { _id: '693aa758ba075dbac223a1ff' },
    }

    const mockTerminationResponse = {
      status: 500,
      data: { error: 'Server error' },
    }

    ;(request as jest.Mock)
      .mockResolvedValueOnce(mockLeaseResponse)
      .mockResolvedValueOnce(mockTerminationResponse)

    // Act
    const result = await tenfastAdapter.preliminaryTerminateLease(
      leaseId,
      contactCode,
      lastDebitDate,
      desiredMoveDate,
      reason
    )

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'termination-failed',
    })
  })

  it('should return "unknown" when termination request returns unexpected status code', async () => {
    // Arrange
    const mockLeaseResponse = {
      status: 200,
      data: { _id: '693aa758ba075dbac223a1ff' },
    }

    const mockTerminationResponse = {
      status: 418, // I'm a teapot
      data: { error: 'Unexpected error' },
    }

    ;(request as jest.Mock)
      .mockResolvedValueOnce(mockLeaseResponse)
      .mockResolvedValueOnce(mockTerminationResponse)

    // Act
    const result = await tenfastAdapter.preliminaryTerminateLease(
      leaseId,
      contactCode,
      lastDebitDate,
      desiredMoveDate,
      reason
    )

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'unknown',
    })
  })

  it('should return "termination-failed" when request throws an exception', async () => {
    // Arrange
    ;(request as jest.Mock).mockRejectedValueOnce(new Error('Network error'))

    // Act
    const result = await tenfastAdapter.preliminaryTerminateLease(
      leaseId,
      contactCode,
      lastDebitDate,
      desiredMoveDate,
      reason
    )

    // Assert
    expect(result).toEqual({
      ok: false,
      err: 'termination-failed',
    })
  })

  it('should properly URL encode leaseId with special characters', async () => {
    // Arrange
    const leaseIdWithSlash = '216-704-00-0022/02'
    const mockLeaseResponse = {
      status: 200,
      data: { _id: '693aa758ba075dbac223a1ff' },
    }

    const mockTerminationResponse = {
      status: 200,
      data: { message: 'Success' },
    }

    ;(request as jest.Mock)
      .mockResolvedValueOnce(mockLeaseResponse)
      .mockResolvedValueOnce(mockTerminationResponse)

    // Act
    await tenfastAdapter.preliminaryTerminateLease(
      leaseIdWithSlash,
      contactCode,
      lastDebitDate,
      desiredMoveDate,
      reason
    )

    // Assert
    expect(request).toHaveBeenNthCalledWith(1, {
      method: 'get',
      url: expect.stringContaining('216-704-00-0022%2F02'),
    })
  })
})

describe(tenfastAdapter.getLeaseStagesForRentalObject, () => {
  beforeEach(() => {
    ;(request as jest.Mock).mockReset()
  })

  it('searches every lease on the one rental object, whatever its stage', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({
      status: 200,
      data: { records: [], prev: null, next: null, totalCount: 0 },
    })

    await tenfastAdapter.getLeaseStagesForRentalObject('216-701-00-0014')

    const [{ url }] = (request as jest.Mock).mock.calls[0]
    expect(url).toContain('/avtal/search?')
    expect(url).toContain('filter[hyresobjekt][externalId]=216-701-00-0014')
    expect(url).not.toContain('filter[stage]')
  })

  it('does not fail on an incomplete draft', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({
      status: 200,
      data: {
        records: [{ stage: 'draft' }],
        prev: null,
        next: null,
        totalCount: 1,
      },
    })

    expect(await tenfastAdapter.getLeaseStagesForRentalObject('R1001')).toEqual(
      { ok: true, data: [{ stage: 'draft', endDate: null }] }
    )
  })

  it('returns "could-not-find-leases" on an error status', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({ status: 500, data: {} })

    expect(await tenfastAdapter.getLeaseStagesForRentalObject('R1001')).toEqual(
      { ok: false, err: 'could-not-find-leases' }
    )
  })
})

describe(tenfastAdapter.getRentalObjectWithLeases, () => {
  it('asks batch-get for the one code with its signed leases', async () => {
    const rentalObject = factory.tenfastRentalObject.build({
      externalId: 'R1001',
    })
    ;(request as jest.Mock).mockResolvedValueOnce({
      status: 200,
      data: [rentalObject],
    })

    const result = await tenfastAdapter.getRentalObjectWithLeases('R1001')

    expect(result).toEqual({ ok: true, data: rentalObject })
    const call = (request as jest.Mock).mock.calls.at(-1)[0]
    expect(call.method).toBe('post')
    expect(call.url).toContain('/hyresobjekt/batch-get?')
    expect(call.url).toContain('includeAvtal=signed')
    expect(call.data).toEqual({ externalIds: ['R1001'] })
  })

  it('returns null when Tenfast leaves the code out', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({ status: 200, data: [] })

    expect(await tenfastAdapter.getRentalObjectWithLeases('NOPE')).toEqual({
      ok: true,
      data: null,
    })
  })

  it('returns "could-not-find-rental-object" on an error status', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({
      status: 500,
      data: { error: 'Internal server error' },
    })

    expect(await tenfastAdapter.getRentalObjectWithLeases('R1001')).toEqual({
      ok: false,
      err: 'could-not-find-rental-object',
    })
  })

  it('returns "could-not-parse-rental-object" when the object does not parse', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({
      status: 200,
      data: [{ externalId: 'R1001' }],
    })

    expect(await tenfastAdapter.getRentalObjectWithLeases('R1001')).toEqual({
      ok: false,
      err: 'could-not-parse-rental-object',
    })
  })
})

describe(tenfastAdapter.getAvailabilityForRentalObject, () => {
  let leaseStagesSpy: jest.SpyInstance

  beforeEach(() => {
    leaseStagesSpy = jest
      .spyOn(tenfastAdapter, 'getLeaseStagesForRentalObject')
      .mockResolvedValue({ ok: true, data: [] })
  })

  afterEach(() => {
    leaseStagesSpy.mockRestore()
  })

  it('should return rent when rental object is found and parsed', async () => {
    // Arrange
    const mockRentalObject = factory.tenfastRentalObject.build({
      externalId: '10011',
      hyra: 287.17,
    })

    jest
      .spyOn(tenfastAdapter, 'getRentalObjectWithLeases')
      .mockResolvedValueOnce({ ok: true, data: mockRentalObject })

    // Act
    const result = await tenfastAdapter.getAvailabilityForRentalObject(
      mockRentalObject.externalId,
      true
    )

    // Assert
    assert(result.ok)
    expect(result.data.rent).toEqual(
      expect.objectContaining({
        amount: 287.17,
      })
    )
  })

  it('should return error if the rental object lookup fails', async () => {
    // Arrange
    jest
      .spyOn(tenfastAdapter, 'getRentalObjectWithLeases')
      .mockResolvedValueOnce({ ok: false, err: 'could-not-find-rental-object' })

    // Act
    const result = await tenfastAdapter.getAvailabilityForRentalObject(
      'NOTFOUND',
      true
    )

    // Assert
    assert(!result.ok)
    expect(result.err).toBe('could-not-find-rental-object')
  })

  it('should return error if the rental object is not found', async () => {
    // Arrange
    jest
      .spyOn(tenfastAdapter, 'getRentalObjectWithLeases')
      .mockResolvedValueOnce({ ok: true, data: null })

    // Act
    const result = await tenfastAdapter.getAvailabilityForRentalObject(
      'NOTFOUND',
      true
    )

    // Assert
    assert(!result.ok)
    expect(result.err).toBe('rental-object-not-found')
  })

  it('is vacant the day after a terminated lease ends, not today', async () => {
    const lease = factory.tenfastLease.build({
      startDate: new Date('2026-01-01'),
      endDate: new Date('2099-10-31'),
      cancellation: {
        cancelled: false,
        requested: true,
        doneAutomatically: false,
        receivedCancellationAt: null,
        notifiedAt: null,
        handledAt: null,
        handledBy: null,
        preferredMoveOutDate: null,
        cancelledByType: null,
      },
    })
    jest
      .spyOn(tenfastAdapter, 'getRentalObjectWithLeases')
      .mockResolvedValueOnce({
        ok: true,
        data: factory.tenfastRentalObject.build({ externalId: 'R1001' }),
      })
    leaseStagesSpy.mockResolvedValueOnce({ ok: true, data: [lease] })

    const result = await tenfastAdapter.getAvailabilityForRentalObject(
      'R1001',
      false
    )

    assert(result.ok)
    expect(result.data.vacantFrom).toEqual(new Date('2099-11-01T00:00:00.000Z'))
  })

  it.each(['draft', 'signingInProgress'])(
    'is not vacant when a next tenant has a %s lease',
    async (stage) => {
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectWithLeases')
        .mockResolvedValueOnce({
          ok: true,
          data: factory.tenfastRentalObject.build({ avtal: [] }),
        })
      leaseStagesSpy.mockResolvedValueOnce({
        ok: true,
        data: [{ externalId: 'R1001/02', stage, endDate: null }],
      })

      const result = await tenfastAdapter.getAvailabilityForRentalObject(
        'R1001',
        false
      )

      assert(result.ok)
      expect(result.data.vacantFrom).toBeUndefined()
    }
  )

  it('reads the leases from the lease search, not the ones on the rental object', async () => {
    // batch-get only carries the 10 latest signed leases, so a running lease
    // can be missing there.
    jest
      .spyOn(tenfastAdapter, 'getRentalObjectWithLeases')
      .mockResolvedValueOnce({
        ok: true,
        data: factory.tenfastRentalObject.build({ avtal: [] }),
      })
    leaseStagesSpy.mockResolvedValueOnce({
      ok: true,
      data: [{ externalId: 'R1001/01', stage: 'active', endDate: null }],
    })

    const result = await tenfastAdapter.getAvailabilityForRentalObject(
      'R1001',
      false
    )

    assert(result.ok)
    expect(result.data.vacantFrom).toBeUndefined()
  })

  it('returns "could-not-find-leases" when the lease search fails', async () => {
    jest
      .spyOn(tenfastAdapter, 'getRentalObjectWithLeases')
      .mockResolvedValueOnce({
        ok: true,
        data: factory.tenfastRentalObject.build(),
      })
    leaseStagesSpy.mockResolvedValueOnce({
      ok: false,
      err: 'could-not-find-leases',
    })

    const result = await tenfastAdapter.getAvailabilityForRentalObject(
      'R1001',
      false
    )

    assert(!result.ok)
    expect(result.err).toBe('could-not-find-leases')
  })

  it('is not vacant when a terminated lease has a signed successor', async () => {
    const terminated = factory.tenfastLease.build({
      stage: 'terminationScheduled',
      endDate: new Date('2099-10-31'),
    })
    const successor = factory.tenfastLease.build({
      stage: 'upcoming',
      startDate: new Date('2099-11-01'),
      endDate: null,
    })
    jest
      .spyOn(tenfastAdapter, 'getRentalObjectWithLeases')
      .mockResolvedValueOnce({
        ok: true,
        data: factory.tenfastRentalObject.build(),
      })
    leaseStagesSpy.mockResolvedValueOnce({
      ok: true,
      data: [terminated, successor],
    })

    const result = await tenfastAdapter.getAvailabilityForRentalObject(
      'R1001',
      false
    )

    assert(result.ok)
    expect(result.data.vacantFrom).toBeUndefined()
  })

  it('does not fail on a lease without cancellation', async () => {
    const { cancellation: _, ...leaseWithoutCancellation } =
      factory.tenfastLease.build()
    jest
      .spyOn(tenfastAdapter, 'getRentalObjectWithLeases')
      .mockResolvedValueOnce({
        ok: true,
        data: factory.tenfastRentalObject.build(),
      })
    leaseStagesSpy.mockResolvedValueOnce({
      ok: true,
      data: [leaseWithoutCancellation],
    })

    const result = await tenfastAdapter.getAvailabilityForRentalObject(
      'R1001',
      false
    )

    assert(result.ok)
  })

  describe('tag and tenure type propagation', () => {
    let nowSpy: jest.SpyInstance

    beforeEach(() => {
      tagTestClockOffset += 60 * 60 * 1000
      nowSpy = jest
        .spyOn(Date, 'now')
        .mockReturnValue(TAG_CACHE_BASE_TIME + tagTestClockOffset)
      ;(request as jest.Mock).mockReset()
    })

    afterEach(() => {
      nowSpy.mockRestore()
    })

    it('includes rentalTenureType and rentalTags in returned availability info', async () => {
      const rentalObject = factory.tenfastRentalObject.build({
        externalId: 'R1001',
        category: { code: 'BP', label: 'Bilplats' },
        tags: ['tag-1'],
      })
      jest
        .spyOn(tenfastAdapter, 'getRentalObjectWithLeases')
        .mockResolvedValueOnce({ ok: true, data: rentalObject })
      ;(request as jest.Mock).mockResolvedValueOnce({
        status: 200,
        data: [{ _id: 'tag-1', code: 'UNGDOM', name: 'Ungdomslägenhet' }],
      }) // tags

      const result = await tenfastAdapter.getAvailabilityForRentalObject(
        'R1001',
        true
      )

      assert(result.ok)
      expect(result.data.rentalTenureType).toEqual({
        id: 'BP',
        name: 'Bilplats',
      })
      expect(result.data.rentalTags).toEqual([
        { id: 'UNGDOM', name: 'Ungdomslägenhet' },
      ])
    })
  })

  it('should return rent with correct VAT values when includeVAT is true', async () => {
    // Arrange
    const mockRentalObject = factory.tenfastRentalObject.build({
      _id: 'rent1',
      externalId: '123-456-789',
      hyra: 1000,
      hyraExcludingVat: 800,
      hyraVat: 200,
      hyror: [
        {
          _id: 'row1',
          amount: 800,
          vat: 200,
          label: 'Hyra',
          from: toYearMonthDayString(new Date('2023-01-01')),
          to: toYearMonthDayString(new Date('2023-12-31')),
          article: 'A1',
        },
      ],
    })
    jest
      .spyOn(tenfastAdapter, 'getRentalObjectWithLeases')
      .mockResolvedValueOnce({ ok: true, data: mockRentalObject })

    // Act
    const result = await tenfastAdapter.getAvailabilityForRentalObject(
      mockRentalObject.externalId,
      true
    )

    // Assert
    assert(result.ok)
    expect(result.data.rent.amount).toBe(1000)
    expect(result.data.rent.vat).toBe(200)
    expect(result.data.rent.rows[0].amount).toBe(1000) // 800 + 200
    expect(result.data.rent.rows[0].vatPercentage).toBe(200)
  })

  it('should return rent with correct VAT values when includeVAT is false', async () => {
    // Arrange
    const mockRentalObject = factory.tenfastRentalObject.build({
      _id: 'rent1',
      externalId: '123-456-789',
      hyra: 1000,
      hyraExcludingVat: 800,
      hyraVat: 200,
      hyror: [
        {
          _id: 'row1',
          amount: 800,
          vat: 200,
          label: 'Hyra',
          from: toYearMonthDayString(new Date('2023-01-01')),
          to: toYearMonthDayString(new Date('2023-12-31')),
          article: 'A1',
        },
      ],
    })
    jest
      .spyOn(tenfastAdapter, 'getRentalObjectWithLeases')
      .mockResolvedValueOnce({ ok: true, data: mockRentalObject })
    // Act
    const result = await tenfastAdapter.getAvailabilityForRentalObject(
      mockRentalObject.externalId,
      false
    )

    // Assert
    assert(result.ok)
    expect(result.data.rent.amount).toBe(800)
    expect(result.data.rent.vat).toBe(0)
    expect(result.data.rent.rows[0].amount).toBe(800)
    expect(result.data.rent.rows[0].vatPercentage).toBe(0)
  })
})

describe(tenfastAdapter.getRentalObjectAvailabilityInfo, () => {
  it('should return rents for all provided rentalObjectCodes', async () => {
    // Arrange
    const rentalObjectCodes = ['R1001', 'R1002']
    const mockRentalObjects = [
      factory.tenfastRentalObject.build({
        externalId: 'R1001',
      }),
      factory.tenfastRentalObject.build({
        externalId: 'R1002',
      }),
    ]
    const mockResponse = {
      status: 200,
      data: mockRentalObjects,
    }
    ;(request as jest.Mock).mockResolvedValue(mockResponse)

    // Act
    const result = await tenfastAdapter.getRentalObjectAvailabilityInfo(
      rentalObjectCodes,
      true
    )

    // Assert
    assert(result.ok)
    expect(result.data).toHaveLength(2)
    expect(result.data[0].rentalObjectCode).toBe('R1001')
    expect(result.data[1].rentalObjectCode).toBe('R1002')
  })

  it('should return error "get-rental-objects-bad-request" when status is 400', async () => {
    // Arrange
    const rentalObjectCodes = ['R1001', 'R1002']
    const mockResponse = {
      status: 400,
      data: { error: 'Bad request' },
    }
    ;(request as jest.Mock).mockResolvedValue(mockResponse)

    // Act
    const result = await tenfastAdapter.getRentalObjectAvailabilityInfo(
      rentalObjectCodes,
      true
    )

    // Assert
    assert(!result.ok)
    expect(result.err).toBe('get-rental-objects-bad-request')
  })

  it('should return error "could-not-find-rental-objects" when status is 404', async () => {
    // Arrange
    const rentalObjectCodes = ['R1001', 'R1002']
    const mockResponse = {
      status: 404,
      data: { error: 'Internal server error' },
    }
    ;(request as jest.Mock).mockResolvedValue(mockResponse)

    // Act
    const result = await tenfastAdapter.getRentalObjectAvailabilityInfo(
      rentalObjectCodes,
      true
    )

    // Assert
    assert(!result.ok)
    expect(result.err).toBe('could-not-find-rental-objects')
  })

  it('should throw and return error "could-not-parse-rental-objects" if schema parsing fails', async () => {
    // Arrange
    const rentalObjectCodes = ['R1001']
    // Return invalid data for the schema
    const mockResponse = {
      status: 200,
      data: [{ notARentalObject: true }],
    }
    ;(request as jest.Mock).mockResolvedValue(mockResponse)

    // Act
    const result = await tenfastAdapter.getRentalObjectAvailabilityInfo(
      rentalObjectCodes,
      true
    )

    // Assert
    assert(!result.ok)
    expect(result.err).toBe('could-not-parse-rental-objects')
  })

  it('should handle batching if more than 500 rentalObjectCodes are provided', async () => {
    // Arrange
    const rentalObjectCodes = Array.from(
      { length: 1001 },
      (_, i) => `R${i + 1}`
    )
    const batch1 = rentalObjectCodes.slice(0, 500).map((code) =>
      factory.tenfastRentalObject.build({
        externalId: code,
      })
    )
    const batch2 = rentalObjectCodes.slice(500, 1000).map((code) =>
      factory.tenfastRentalObject.build({
        externalId: code,
      })
    )
    const batch3 = rentalObjectCodes.slice(1000).map((code) =>
      factory.tenfastRentalObject.build({
        externalId: code,
      })
    )
    ;(request as jest.Mock)
      .mockResolvedValueOnce({ status: 200, data: batch1 })
      .mockResolvedValueOnce({ status: 200, data: batch2 })
      .mockResolvedValueOnce({ status: 200, data: batch3 })

    // Act
    const result = await tenfastAdapter.getRentalObjectAvailabilityInfo(
      rentalObjectCodes,
      true
    )

    // Assert
    assert(result.ok)
    expect(result.data).toHaveLength(1001)
    expect(result.data[0].rentalObjectCode).toBe('R1')
    expect(result.data[1000].rentalObjectCode).toBe('R1001')
  })

  it('should return error "unknown" when request throws an exception', async () => {
    // Arrange
    const rentalObjectCodes = ['R1001', 'R1002']
    ;(request as jest.Mock).mockRejectedValue(new Error('Network error'))

    // Act
    const result = await tenfastAdapter.getRentalObjectAvailabilityInfo(
      rentalObjectCodes,
      true
    )

    // Assert
    assert(!result.ok)
    expect(result.err).toBe('unknown')
  })

  describe('tag and tenure type propagation', () => {
    let nowSpy: jest.SpyInstance

    beforeEach(() => {
      tagTestClockOffset += 60 * 60 * 1000
      nowSpy = jest
        .spyOn(Date, 'now')
        .mockReturnValue(TAG_CACHE_BASE_TIME + tagTestClockOffset)
      ;(request as jest.Mock).mockReset()
    })

    afterEach(() => {
      nowSpy.mockRestore()
    })

    it('includes rentalTenureType derived from category', async () => {
      const rentalObject = factory.tenfastRentalObject.build({
        externalId: 'R1001',
        category: { code: 'BP', label: 'Bilplats' },
        tags: [],
      })
      ;(request as jest.Mock)
        .mockResolvedValueOnce({ status: 200, data: [] }) // tags
        .mockResolvedValueOnce({ status: 200, data: [rentalObject] }) // batch-get

      const result = await tenfastAdapter.getRentalObjectAvailabilityInfo(
        ['R1001'],
        true
      )

      assert(result.ok)
      expect(result.data[0].rentalTenureType).toEqual({
        id: 'BP',
        name: 'Bilplats',
      })
    })

    it('resolves rentalTags from tag IDs via the tags API', async () => {
      const rentalObject = factory.tenfastRentalObject.build({
        externalId: 'R1001',
        tags: ['tag-1', 'tag-2'],
      })
      ;(request as jest.Mock)
        .mockResolvedValueOnce({
          status: 200,
          data: [
            { _id: 'tag-1', code: 'UNGDOM', name: 'Ungdomslägenhet' },
            { _id: 'tag-2', code: 'SENIOR', name: 'Seniorlägenhet' },
          ],
        }) // tags
        .mockResolvedValueOnce({ status: 200, data: [rentalObject] }) // batch-get

      const result = await tenfastAdapter.getRentalObjectAvailabilityInfo(
        ['R1001'],
        true
      )

      assert(result.ok)
      expect(result.data[0].rentalTags).toEqual([
        { id: 'UNGDOM', name: 'Ungdomslägenhet' },
        { id: 'SENIOR', name: 'Seniorlägenhet' },
      ])
    })

    it('omits tag IDs not present in the tags API response', async () => {
      const rentalObject = factory.tenfastRentalObject.build({
        externalId: 'R1001',
        tags: ['tag-known', 'tag-unknown'],
      })
      ;(request as jest.Mock)
        .mockResolvedValueOnce({
          status: 200,
          data: [{ _id: 'tag-known', code: 'KNOWN', name: 'Känd tagg' }],
        }) // tags
        .mockResolvedValueOnce({ status: 200, data: [rentalObject] }) // batch-get

      const result = await tenfastAdapter.getRentalObjectAvailabilityInfo(
        ['R1001'],
        true
      )

      assert(result.ok)
      expect(result.data[0].rentalTags).toEqual([
        { id: 'KNOWN', name: 'Känd tagg' },
      ])
    })

    it('includes rentalTenureType and rentalTags across multiple objects in batch', async () => {
      const r1 = factory.tenfastRentalObject.build({
        externalId: 'R1001',
        category: { code: 'BP', label: 'Bilplats' },
        tags: ['tag-1'],
      })
      const r2 = factory.tenfastRentalObject.build({
        externalId: 'R1002',
        category: { code: 'LGH', label: 'Lägenhet' },
        tags: [],
      })
      ;(request as jest.Mock)
        .mockResolvedValueOnce({
          status: 200,
          data: [{ _id: 'tag-1', code: 'UNGDOM', name: 'Ungdomslägenhet' }],
        }) // tags
        .mockResolvedValueOnce({ status: 200, data: [r1, r2] }) // batch-get

      const result = await tenfastAdapter.getRentalObjectAvailabilityInfo(
        ['R1001', 'R1002'],
        true
      )

      assert(result.ok)
      expect(result.data[0].rentalTenureType).toEqual({
        id: 'BP',
        name: 'Bilplats',
      })
      expect(result.data[0].rentalTags).toEqual([
        { id: 'UNGDOM', name: 'Ungdomslägenhet' },
      ])
      expect(result.data[1].rentalTenureType).toEqual({
        id: 'LGH',
        name: 'Lägenhet',
      })
      expect(result.data[1].rentalTags).toEqual([])
    })
  })
})

describe(tenfastAdapter.getLeaseByExternalId, () => {
  it('should return lease when response is valid', async () => {
    const mockLease = factory.tenfastLease.build()
    ;(request as jest.Mock).mockResolvedValue({
      status: 200,
      data: mockLease,
    })

    const result = await tenfastAdapter.getLeaseByExternalId('123-456/01')

    expect(result).toEqual({
      ok: true,
      data: expect.objectContaining({
        externalId: mockLease.externalId,
      }),
    })
  })

  it('should return not-found when status is 404', async () => {
    ;(request as jest.Mock).mockResolvedValue({
      status: 404,
      data: { error: 'Not found' },
    })

    const result = await tenfastAdapter.getLeaseByExternalId('NOT-FOUND')

    expect(result).toEqual({ ok: false, err: 'not-found' })
  })

  it('should return unknown when status is not 200 or 404', async () => {
    ;(request as jest.Mock).mockResolvedValue({
      status: 500,
      data: { error: 'Internal server error' },
    })

    const result = await tenfastAdapter.getLeaseByExternalId('123-456/01')

    expect(result).toEqual({ ok: false, err: 'unknown' })
  })

  it('should return schema-error when parsing fails', async () => {
    ;(request as jest.Mock).mockResolvedValue({
      status: 200,
      data: { invalid: 'data' },
    })

    const result = await tenfastAdapter.getLeaseByExternalId('123-456/01')

    expect(result).toEqual({
      ok: false,
      err: expect.objectContaining({ tag: 'schema-error' }),
    })
  })

  it('should return unknown when request throws an exception', async () => {
    ;(request as jest.Mock).mockRejectedValue(new Error('Network error'))

    const result = await tenfastAdapter.getLeaseByExternalId('123-456/01')

    expect(result).toEqual({ ok: false, err: 'unknown' })
  })

  describe(tenfastAdapter.updateLeaseInvoiceRows, () => {
    it('returns unknown when request throws an exception', async () => {
      ;(request as jest.Mock).mockRejectedValue(new Error('Network error'))

      const result = await tenfastAdapter.updateLeaseInvoiceRows({
        leaseId: '123-456/01',
        rowsToDelete: [],
        rowsToAdd: [],
      })

      expect(result).toEqual({ ok: false, err: 'unknown' })
    })

    it('returns null when request is successful', async () => {
      ;(request as jest.Mock).mockResolvedValue({
        status: 200,
        data: null,
      })

      const result = await tenfastAdapter.updateLeaseInvoiceRows({
        leaseId: '123-456/01',
        rowsToDelete: ['foo'],
        rowsToAdd: [],
      })

      expect(result).toEqual({ ok: true, data: null })
    })
  })
})

describe(tenfastAdapter.getLeasesByTenantId, () => {
  it('should return leases when response is valid', async () => {
    const mockLease = factory.tenfastLease.build()
    ;(request as jest.Mock).mockResolvedValue({
      status: 200,
      data: { records: [mockLease], next: null, prev: null, totalCount: 1 },
    })

    const result = await tenfastAdapter.getLeasesByTenantId('tenant-1')

    expect(result).toEqual({
      ok: true,
      data: [expect.objectContaining({ externalId: mockLease.externalId })],
    })
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'get',
        url: expect.stringContaining(
          '/v1/hyresvard/avtal?hyresgast=tenant-1&populate=hyresobjekt%2Chyresgaster'
        ),
      })
    )
  })

  it('asks Tenfast for 500 records per page, on the first page and on a cursor page', async () => {
    // Arrange — routed by URL, not call order, so leftover queued mocks
    // from other tests in this file can't shift which response lands where.
    // mockReset clears any unconsumed mockResolvedValueOnce queue too, which
    // would otherwise take priority over the mockImplementation below.
    const lease1 = factory.tenfastLease.build()
    ;(request as jest.Mock).mockReset()
    ;(request as jest.Mock).mockImplementation(({ url }: { url: string }) =>
      Promise.resolve(
        url.includes('paginate=cursor-456')
          ? {
              status: 200,
              data: { records: [], prev: null, next: null, totalCount: 2 },
            }
          : {
              status: 200,
              data: {
                records: [lease1],
                prev: null,
                next: 'cursor-456',
                totalCount: 2,
              },
            }
      )
    )

    // Act
    await tenfastAdapter.getLeasesByTenantId('tenant-1')

    // Assert
    const calls = (request as jest.Mock).mock.calls
    const firstPageCall = calls.find(([{ url }]) => !url.includes('paginate='))
    const cursorPageCall = calls.find(([{ url }]) =>
      url.includes('paginate=cursor-456')
    )
    expect(firstPageCall?.[0].url).toContain('limit=500')
    expect(cursorPageCall?.[0].url).toContain('limit=500')

    // Cleanup: mockImplementation is a persistent default. Without this, a
    // later test that calls `request` more times than it has its own
    // mockResolvedValueOnce queued would silently fall through to this
    // test's URL-routed response instead of failing with a clear
    // "no mock configured" error.
    ;(request as jest.Mock).mockReset()
  })

  it('should fetch subsequent pages until all records are retrieved', async () => {
    const lease1 = factory.tenfastLease.build()
    const lease2 = factory.tenfastLease.build()
    ;(request as jest.Mock)
      .mockResolvedValueOnce({
        status: 200,
        data: {
          records: [lease1],
          next: 'cursor-123',
          prev: null,
          totalCount: 2,
        },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: { records: [lease2], next: null, prev: null, totalCount: 2 },
      })

    const result = await tenfastAdapter.getLeasesByTenantId('tenant-1')

    expect(result).toEqual({
      ok: true,
      data: [
        expect.objectContaining({ externalId: lease1.externalId }),
        expect.objectContaining({ externalId: lease2.externalId }),
      ],
    })
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringContaining('paginate=cursor-123'),
      })
    )
  })

  it('should filter leases by status', async () => {
    const activeLease = factory.tenfastLease.build({ stage: 'active' })
    const archivedLease = factory.tenfastLease.build({ stage: 'archived' })
    ;(request as jest.Mock).mockResolvedValue({
      status: 200,
      data: {
        records: [activeLease, archivedLease],
        next: null,
        prev: null,
        totalCount: 2,
      },
    })

    const result = await tenfastAdapter.getLeasesByTenantId('tenant-1', {
      status: ['current'],
    })

    expect(result).toEqual({
      ok: true,
      data: [expect.objectContaining({ externalId: activeLease.externalId })],
    })
  })

  it('should return unknown when response fails schema validation', async () => {
    ;(request as jest.Mock).mockResolvedValue({
      status: 200,
      data: {
        records: [{ invalid: 'data' }],
        next: null,
        prev: null,
        totalCount: 1,
      },
    })

    const result = await tenfastAdapter.getLeasesByTenantId('tenant-1')

    expect(result).toEqual({ ok: false, err: 'unknown' })
  })

  it('should return unknown when response status is not 200 or 201', async () => {
    ;(request as jest.Mock).mockResolvedValue({
      status: 500,
      data: { error: 'Internal server error' },
    })

    const result = await tenfastAdapter.getLeasesByTenantId('tenant-1')

    expect(result).toEqual({ ok: false, err: 'unknown' })
  })

  it('should return unknown when request throws an exception', async () => {
    ;(request as jest.Mock).mockRejectedValue(new Error('Network error'))

    const result = await tenfastAdapter.getLeasesByTenantId('tenant-1')

    expect(result).toEqual({ ok: false, err: 'unknown' })
  })
})

describe(tenfastAdapter.getLeasesByRentalPropertyId, () => {
  it('should return leases when response is valid', async () => {
    const mockLease = factory.tenfastLease.build()
    ;(request as jest.Mock).mockResolvedValue({
      status: 200,
      data: [mockLease],
    })

    const result = await tenfastAdapter.getLeasesByRentalPropertyId('rental-1')

    expect(result).toEqual({
      ok: true,
      data: [expect.objectContaining({ externalId: mockLease.externalId })],
    })
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'get',
        url: expect.stringContaining(
          '/hyresobjekt/rental-1/avtal?populate=hyresobjekt,hyresgaster'
        ),
      })
    )
  })

  it('should filter leases by status', async () => {
    const activeLease = factory.tenfastLease.build({ stage: 'active' })
    const archivedLease = factory.tenfastLease.build({ stage: 'archived' })
    ;(request as jest.Mock).mockResolvedValue({
      status: 200,
      data: [activeLease, archivedLease],
    })

    const result = await tenfastAdapter.getLeasesByRentalPropertyId(
      'rental-1',
      { status: ['current'] }
    )

    expect(result).toEqual({
      ok: true,
      data: [expect.objectContaining({ externalId: activeLease.externalId })],
    })
  })

  it('should return schema-error when parsing fails', async () => {
    ;(request as jest.Mock).mockResolvedValue({
      status: 200,
      data: [{ invalid: 'data' }],
    })

    const result = await tenfastAdapter.getLeasesByRentalPropertyId('rental-1')

    expect(result).toEqual({
      ok: false,
      err: expect.objectContaining({ tag: 'schema-error' }),
    })
  })

  it('should return unknown when request throws an exception', async () => {
    ;(request as jest.Mock).mockRejectedValue(new Error('Network error'))

    const result = await tenfastAdapter.getLeasesByRentalPropertyId('rental-1')

    expect(result).toEqual({ ok: false, err: 'unknown' })
  })
})

describe(tenfastAdapter.syncTenant, () => {
  beforeEach(() => {
    jest.restoreAllMocks()
    ;(request as jest.Mock).mockReset()
  })

  it('should update tenant when request is successful', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({
      status: 200,
      data: { updatedCount: 1 },
    })

    const result = await tenfastAdapter.syncTenant('P12345')

    expect(result).toEqual({ ok: true, data: { updatedCount: 1 } })
    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'post',
        url: expect.stringContaining('/v1/hyresvard/extras/contacts/P12345'),
      })
    )
    expect((request as jest.Mock).mock.calls[0][0].data).toBeUndefined()
  })

  it('should skip when Tenfast returns 404', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({
      status: 404,
      data: { error: 'not found' },
    })

    const result = await tenfastAdapter.syncTenant('P12345')

    expect(result).toEqual({ ok: true, data: null })
  })

  it('should return error when update fails', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({
      status: 500,
      data: { error: 'Internal server error' },
    })

    const result = await tenfastAdapter.syncTenant('P12345')

    expect(result).toEqual({ ok: false, err: 'could-not-update-tenant' })
  })

  it('should return ok with updatedCount:0 when response omits the field', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({
      status: 200,
      data: {},
    })

    const result = await tenfastAdapter.syncTenant('P12345')

    expect(result).toEqual({ ok: true, data: { updatedCount: 0 } })
  })
})

describe(tenfastAdapter.terminateLease, () => {
  const terminateBody: tenfastAdapter.TerminateLeaseBody = {
    endDate: new Date('2026-04-30T00:00:00.000Z'),
    reason: 'Synced from xpand',
    notifyHg: false,
    supplementaryAgreements: true,
    handled: true,
  }

  beforeEach(() => {
    jest.restoreAllMocks()
    ;(request as jest.Mock).mockReset()
  })

  it('returns ok:true with action:terminated on successful POST /terminate', async () => {
    const lease = factory.tenfastLease.build({
      externalId: '211-021-09-0101/08',
    })
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValueOnce({ ok: true, data: lease })
    ;(request as jest.Mock).mockResolvedValueOnce({ status: 200, data: {} })

    const result = await tenfastAdapter.terminateLease(
      lease.externalId,
      terminateBody
    )

    expect(result).toEqual({
      ok: true,
      data: {
        action: 'terminated',
        leaseId: lease.externalId,
        tenfastLeaseId: lease._id,
      },
    })
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'post',
        url: expect.stringContaining(`/avtal/${lease._id}/terminate`),
        data: {
          endDate: '2026-04-30',
          reason: 'Synced from xpand',
          notifyHg: false,
          supplementaryAgreements: true,
          handled: true,
        },
      })
    )
  })

  it('fails with lease-not-found when getLeaseByExternalId returns not-found', async () => {
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValueOnce({ ok: false, err: 'not-found' })

    const result = await tenfastAdapter.terminateLease('999/01', terminateBody)

    expect(result).toEqual({ ok: false, err: 'lease-not-found' })
  })

  it('skips the POST when the Tenfast lease already has a handled termination', async () => {
    const lease = factory.tenfastLease.build({
      endDate: new Date('2026-04-30'),
      cancellation: {
        ...factory.tenfastLease.build().cancellation,
        requested: true,
        handledAt: new Date('2026-04-01'),
      },
    })
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValueOnce({ ok: true, data: lease })

    const result = await tenfastAdapter.terminateLease(
      lease.externalId,
      terminateBody
    )

    expect(result).toEqual({
      ok: true,
      data: {
        action: 'skipped',
        leaseId: lease.externalId,
        tenfastLeaseId: lease._id,
        skipReason: 'already-terminated',
      },
    })
    expect(request).not.toHaveBeenCalled()
  })

  it('fails with end-date-mismatch when the handled termination ends on another date', async () => {
    const lease = factory.tenfastLease.build({
      endDate: new Date('2026-05-31'),
      cancellation: {
        ...factory.tenfastLease.build().cancellation,
        requested: true,
        handledAt: new Date('2026-04-01'),
      },
    })
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValueOnce({ ok: true, data: lease })

    const result = await tenfastAdapter.terminateLease(
      lease.externalId,
      terminateBody
    )

    expect(result).toEqual({
      ok: false,
      err: 'end-date-mismatch',
      tenfastEndDate: '2026-05-31',
      endDate: '2026-04-30',
    })
    expect(request).not.toHaveBeenCalled()
  })

  it('returns ok:false err:unknown when the end date is invalid', async () => {
    const lease = factory.tenfastLease.build()
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValueOnce({ ok: true, data: lease })

    const result = await tenfastAdapter.terminateLease(lease.externalId, {
      ...terminateBody,
      endDate: new Date('not a date'),
    })

    expect(result).toEqual({ ok: false, err: 'unknown' })
    expect(request).not.toHaveBeenCalled()
  })

  it('still POSTs terminate when the tenant has only requested termination', async () => {
    const lease = factory.tenfastLease.build({
      cancellation: {
        ...factory.tenfastLease.build().cancellation,
        requested: true,
      },
    })
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValueOnce({ ok: true, data: lease })
    ;(request as jest.Mock).mockResolvedValueOnce({ status: 200, data: {} })

    const result = await tenfastAdapter.terminateLease(
      lease.externalId,
      terminateBody
    )

    expect(result.ok && result.data.action).toBe('terminated')
    expect(request).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['Avtalet kan inte sägas upp', 'already-terminated'],
    [
      'Avtalet kommer löpa ut inom uppsägningstiden. Ingen uppsägning krävs.',
      'not-required',
    ],
  ])(
    'returns ok:true with action:skipped when Tenfast returns 400: %s',
    async (error, skipReason) => {
      const lease = factory.tenfastLease.build({
        endDate: new Date('2026-04-30'),
      })
      jest
        .spyOn(tenfastAdapter, 'getLeaseByExternalId')
        .mockResolvedValueOnce({ ok: true, data: lease })
      ;(request as jest.Mock).mockResolvedValueOnce({
        status: 400,
        data: { error },
      })

      const result = await tenfastAdapter.terminateLease(
        lease.externalId,
        terminateBody
      )

      expect(result).toEqual({
        ok: true,
        data: {
          action: 'skipped',
          leaseId: lease.externalId,
          tenfastLeaseId: lease._id,
          skipReason,
        },
      })
    }
  )

  it('treats a Tenfast end date at Swedish midnight as the same day', async () => {
    const lease = factory.tenfastLease.build({
      endDate: new Date('2026-04-29T22:00:00.000Z'),
    })
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValueOnce({ ok: true, data: lease })
    ;(request as jest.Mock).mockResolvedValueOnce({
      status: 400,
      data: {
        error:
          'Avtalet kommer löpa ut inom uppsägningstiden. Ingen uppsägning krävs.',
      },
    })

    const result = await tenfastAdapter.terminateLease(
      lease.externalId,
      terminateBody
    )

    expect(result.ok && result.data.skipReason).toBe('not-required')
  })

  it.each([
    [
      'Avtalet kommer löpa ut inom uppsägningstiden. Ingen uppsägning krävs.',
      'ends later in Tenfast',
      new Date('2026-05-31'),
      '2026-05-31',
    ],
    [
      'Avtalet kommer löpa ut inom uppsägningstiden. Ingen uppsägning krävs.',
      'ends earlier in Tenfast',
      new Date('2026-03-31'),
      '2026-03-31',
    ],
    [
      'Avtalet kommer löpa ut inom uppsägningstiden. Ingen uppsägning krävs.',
      'has no end date in Tenfast',
      null,
      null,
    ],
    [
      'Avtalet kan inte sägas upp',
      'ends later in Tenfast',
      new Date('2026-05-31'),
      '2026-05-31',
    ],
  ])(
    'fails with end-date-mismatch when Tenfast answers "%s" but the lease %s',
    async (error, _case, endDate, tenfastEndDate) => {
      const lease = factory.tenfastLease.build({ endDate })
      jest
        .spyOn(tenfastAdapter, 'getLeaseByExternalId')
        .mockResolvedValueOnce({ ok: true, data: lease })
      ;(request as jest.Mock).mockResolvedValueOnce({
        status: 400,
        data: { error },
      })

      const result = await tenfastAdapter.terminateLease(
        lease.externalId,
        terminateBody
      )

      expect(result).toEqual({
        ok: false,
        err: 'end-date-mismatch',
        tenfastEndDate,
        endDate: '2026-04-30',
      })
    }
  )

  it('returns ok:false err:terminate-failed on unexpected 4xx response', async () => {
    const lease = factory.tenfastLease.build()
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValueOnce({ ok: true, data: lease })
    ;(request as jest.Mock).mockResolvedValueOnce({
      status: 400,
      data: { error: 'Something else went wrong' },
    })

    const result = await tenfastAdapter.terminateLease(
      lease.externalId,
      terminateBody
    )

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.err).toBe('terminate-failed')
  })

  it('returns ok:false err:unknown on network error', async () => {
    const lease = factory.tenfastLease.build()
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValueOnce({ ok: true, data: lease })
    ;(request as jest.Mock).mockRejectedValueOnce(new Error('Network error'))

    const result = await tenfastAdapter.terminateLease(
      lease.externalId,
      terminateBody
    )

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.err).toBe('unknown')
  })
})

describe(tenfastAdapter.voidLease, () => {
  beforeEach(() => {
    jest.restoreAllMocks()
    ;(request as jest.Mock).mockReset()
  })

  it('returns ok:true with action:voided on successful PATCH /void', async () => {
    const lease = factory.tenfastLease.build({
      externalId: '104-013-01-0106/10',
    })
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValueOnce({ ok: true, data: lease })
    ;(request as jest.Mock).mockResolvedValueOnce({ status: 200, data: {} })

    const result = await tenfastAdapter.voidLease(lease.externalId)

    expect(result).toEqual({
      ok: true,
      data: { action: 'voided', leaseId: lease.externalId },
    })
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'patch',
        url: expect.stringContaining(`/avtal/${lease._id}/void`),
        data: { reason: 'Synced from xpand' },
      })
    )
  })

  it('fails with lease-not-found when getLeaseByExternalId returns not-found', async () => {
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValueOnce({ ok: false, err: 'not-found' })

    const result = await tenfastAdapter.voidLease('999/01')

    expect(result).toEqual({ ok: false, err: 'lease-not-found' })
  })

  it('returns ok:false err:void-failed on unexpected 4xx response', async () => {
    const lease = factory.tenfastLease.build()
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValueOnce({ ok: true, data: lease })
    ;(request as jest.Mock).mockResolvedValueOnce({
      status: 400,
      data: { error: 'Something else went wrong' },
    })

    const result = await tenfastAdapter.voidLease(lease.externalId)

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.err).toBe('void-failed')
  })

  it('returns ok:false err:unknown on network error', async () => {
    const lease = factory.tenfastLease.build()
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValueOnce({ ok: true, data: lease })
    ;(request as jest.Mock).mockRejectedValueOnce(new Error('Network error'))

    const result = await tenfastAdapter.voidLease(lease.externalId)

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.err).toBe('unknown')
  })
})

describe(tenfastAdapter.hasTerminationFile, () => {
  beforeEach(() => {
    jest.restoreAllMocks()
    ;(request as jest.Mock).mockReset()
  })

  it('returns true when termination-file-url responds 200', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({ status: 200 })

    const result = await tenfastAdapter.hasTerminationFile('tenfast-lease-id')

    expect(result).toEqual({ ok: true, data: true })
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'get',
        url: expect.stringContaining('/termination-file-url'),
      })
    )
  })

  it('returns false when termination-file-url responds 404', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({ status: 404 })

    const result = await tenfastAdapter.hasTerminationFile('tenfast-lease-id')

    expect(result).toEqual({ ok: true, data: false })
  })

  it('returns lookup-failed on unexpected status', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({ status: 500 })

    const result = await tenfastAdapter.hasTerminationFile('tenfast-lease-id')

    expect(result).toEqual({ ok: false, err: 'lookup-failed' })
  })
})

describe(tenfastAdapter.uploadTerminationFile, () => {
  beforeEach(() => {
    jest.restoreAllMocks()
    ;(request as jest.Mock).mockReset()
  })

  it('returns ok when upload-termination-file succeeds', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({ status: 200, data: {} })

    const result = await tenfastAdapter.uploadTerminationFile(
      'tenfast-lease-id',
      Buffer.from('pdf'),
      'Uppsägning av bostad.pdf'
    )

    expect(result).toEqual({ ok: true, data: undefined })
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'post',
        url: expect.stringContaining('/upload-termination-file'),
        timeout: 60_000,
      }),
      { contentType: false }
    )
  })

  it('returns upload-failed when Tenfast rejects the file', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({
      status: 400,
      data: 'bad request',
    })

    const result = await tenfastAdapter.uploadTerminationFile(
      'tenfast-lease-id',
      Buffer.from('pdf'),
      'Uppsägning av bostad.pdf'
    )

    expect(result).toEqual({ ok: false, err: 'upload-failed' })
  })
})

describe(tenfastAdapter.uploadLeaseFile, () => {
  beforeEach(() => {
    jest.restoreAllMocks()
    ;(request as jest.Mock).mockReset()
  })

  it('returns ok when upload-file succeeds', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({ status: 200, data: {} })

    const result = await tenfastAdapter.uploadLeaseFile(
      'tenfast-lease-id',
      Buffer.from('pdf'),
      'kontrakt.pdf'
    )

    expect(result).toEqual({ ok: true, data: undefined })
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'post',
        url: expect.stringContaining('/upload-file'),
        timeout: 60_000,
      }),
      { contentType: false }
    )
  })

  it('returns upload-failed when Tenfast rejects the file', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({
      status: 400,
      data: 'bad request',
    })

    const result = await tenfastAdapter.uploadLeaseFile(
      'tenfast-lease-id',
      Buffer.from('pdf'),
      'kontrakt.pdf'
    )

    expect(result).toEqual({ ok: false, err: 'upload-failed' })
  })
})

describe(tenfastAdapter.updateRentalObjectCategory, () => {
  const category = { code: 'POÄNGFRITT', label: 'Poängfritt' }

  it('sends a JSON PATCH with the category and returns ok on 200', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({ status: 200, data: {} })

    const result = await tenfastAdapter.updateRentalObjectCategory(
      'tf-1',
      category
    )

    expect(result).toEqual({ ok: true, data: null })
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'patch',
        url: expect.stringMatching(
          /\/v1\/hyresvard\/hyresobjekt\/tf-1\?hyresvard=/
        ),
        data: { category },
      })
    )
  })

  it.each([400, 422])(
    'returns update-rejected when Tenfast answers %i',
    async (status) => {
      ;(request as jest.Mock).mockResolvedValueOnce({
        status,
        data: { error: 'invalid category' },
      })

      const result = await tenfastAdapter.updateRentalObjectCategory(
        'tf-1',
        category
      )

      expect(result).toEqual({ ok: false, err: 'update-rejected' })
    }
  )

  it('returns ok on 204', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({ status: 204, data: '' })

    const result = await tenfastAdapter.updateRentalObjectCategory(
      'tf-1',
      category
    )

    expect(result).toEqual({ ok: true, data: null })
  })

  it('returns update-failed on any other non-2xx response', async () => {
    ;(request as jest.Mock).mockResolvedValueOnce({
      status: 404,
      data: { error: 'Not found' },
    })

    const result = await tenfastAdapter.updateRentalObjectCategory(
      'tf-1',
      category
    )

    expect(result).toEqual({ ok: false, err: 'update-failed' })
  })

  it('returns update-failed when the request throws', async () => {
    ;(request as jest.Mock).mockRejectedValueOnce(new Error('socket hang up'))

    const result = await tenfastAdapter.updateRentalObjectCategory(
      'tf-1',
      category
    )

    expect(result).toEqual({ ok: false, err: 'update-failed' })
  })

  it('logs only the message and status when the request throws, not the request', async () => {
    const errorSpy = jest.spyOn(logger, 'error').mockImplementation()
    const err = Object.assign(new Error('timeout of 5000ms exceeded'), {
      config: { headers: { 'api-token': 'secret' } },
      response: { status: 504 },
    })
    ;(request as jest.Mock).mockRejectedValueOnce(err)

    await tenfastAdapter.updateRentalObjectCategory('tf-1', category)

    expect(errorSpy).toHaveBeenCalledWith(
      {
        tenfastRentalObjectId: 'tf-1',
        status: 504,
        message: 'timeout of 5000ms exceeded',
      },
      'tenfast-adapter.updateRentalObjectCategory'
    )
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('secret')
    errorSpy.mockRestore()
  })
})

describe(tenfastAdapter.getSubletLeases, () => {
  const contactCode = factory.tenfastTenant.build().externalId

  const relationsResponse = (leaseIds: string[]) => ({
    status: 200,
    data: {
      contactId: contactCode,
      hyresgast: null,
      relationsFrom: {
        fakturaMottagare: [],
        trustee: [],
        andraHandHyresgast: [],
      },
      relationsTo: {
        fakturaMottagare: [],
        trustee: [],
        andraHandHyresgast: leaseIds.map((externalId) => ({
          avtal: { _id: 'avtal-id', externalId, reference: 1 },
          andraHandHG: { contactId: contactCode },
          hyresgaster: [],
        })),
      },
    },
  })

  const leaseResponse = (lease: TenfastLease) => ({ status: 200, data: lease })

  const mockTenfast = (
    relations: { status: number; data: unknown },
    leases: Record<string, { status: number; data: unknown }> = {}
  ) => {
    ;(request as jest.Mock).mockImplementation(({ url }: { url: string }) => {
      if (url.includes('/relations')) return Promise.resolve(relations)
      const match = Object.keys(leases).find((id) =>
        url.includes(encodeURIComponent(id))
      )
      return Promise.resolve(
        match ? leases[match] : { status: 404, data: { error: 'Not found' } }
      )
    })
  }

  const subletLease = (endDate: Date, overrides: Partial<TenfastLease> = {}) =>
    factory.tenfastLease.build({
      andraHandHG: {
        externalId: contactCode,
        startDate: new Date('2026-01-01'),
        endDate,
      },
      ...overrides,
    })

  beforeEach(() => {
    ;(request as jest.Mock).mockReset()
  })

  it('calls the relations endpoint for the contact code', async () => {
    mockTenfast(relationsResponse([]))

    await tenfastAdapter.getSubletLeases(contactCode)

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'get',
        url: expect.stringContaining(
          `/v1/hyresvard/extras/contacts/${contactCode}/relations?hyresvard=`
        ),
      })
    )
  })

  it('returns the leases where the contact is the sublet tenant', async () => {
    const lease = subletLease(new Date('2100-01-01'))
    mockTenfast(relationsResponse([lease.externalId]), {
      [lease.externalId]: leaseResponse(lease),
    })

    const result = await tenfastAdapter.getSubletLeases(contactCode)

    assert(result.ok)
    expect(result.data.map((l) => l.externalId)).toEqual([lease.externalId])
  })

  it('leaves out sublets whose end date has passed', async () => {
    const ended = subletLease(new Date('2025-06-30'))
    const running = subletLease(new Date('2100-01-01'))
    mockTenfast(relationsResponse([ended.externalId, running.externalId]), {
      [ended.externalId]: leaseResponse(ended),
      [running.externalId]: leaseResponse(running),
    })

    const result = await tenfastAdapter.getSubletLeases(contactCode)

    assert(result.ok)
    expect(result.data.map((l) => l.externalId)).toEqual([running.externalId])
  })

  describe('on the last day of a sublet, in Stockholm time', () => {
    beforeEach(() => {
      jest.useFakeTimers({
        now: new Date('2026-10-28T09:00:00+01:00'),
        doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
      })
    })

    afterEach(() => {
      jest.useRealTimers()
    })

    it.each([
      ['UTC midnight', '2026-10-28T00:00:00.000Z'],
      ['Stockholm midnight', '2026-10-27T23:00:00.000Z'],
    ])('keeps a sublet ending today (%s)', async (_, endDate) => {
      const lease = subletLease(new Date(endDate))
      mockTenfast(relationsResponse([lease.externalId]), {
        [lease.externalId]: leaseResponse(lease),
      })

      const result = await tenfastAdapter.getSubletLeases(contactCode)

      assert(result.ok)
      expect(result.data.map((l) => l.externalId)).toEqual([lease.externalId])
    })

    it('drops a sublet that ended yesterday', async () => {
      const lease = subletLease(new Date('2026-10-27T00:00:00.000Z'))
      mockTenfast(relationsResponse([lease.externalId]), {
        [lease.externalId]: leaseResponse(lease),
      })

      expect(await tenfastAdapter.getSubletLeases(contactCode)).toEqual({
        ok: true,
        data: [],
      })
    })
  })

  it('returns an empty list when the contact has no sublets', async () => {
    mockTenfast(relationsResponse([]))

    expect(await tenfastAdapter.getSubletLeases(contactCode)).toEqual({
      ok: true,
      data: [],
    })
  })

  it('returns an empty list when Tenfast does not know the contact', async () => {
    mockTenfast({ status: 404, data: { error: 'Not found' } })

    expect(await tenfastAdapter.getSubletLeases(contactCode)).toEqual({
      ok: true,
      data: [],
    })
  })

  it('skips a sublet lease that Tenfast no longer has', async () => {
    const missing = subletLease(new Date('2100-01-01'))
    const working = subletLease(new Date('2100-01-01'))
    mockTenfast(relationsResponse([missing.externalId, working.externalId]), {
      [working.externalId]: leaseResponse(working),
    })

    const result = await tenfastAdapter.getSubletLeases(contactCode)

    assert(result.ok)
    expect(result.data.map((l) => l.externalId)).toEqual([working.externalId])
  })

  it('fails when a sublet lease cannot be fetched', async () => {
    const failing = subletLease(new Date('2100-01-01'))
    const working = subletLease(new Date('2100-01-01'))
    mockTenfast(relationsResponse([failing.externalId, working.externalId]), {
      [failing.externalId]: { status: 500, data: { error: 'boom' } },
      [working.externalId]: leaseResponse(working),
    })

    expect(await tenfastAdapter.getSubletLeases(contactCode)).toEqual({
      ok: false,
      err: 'unknown',
    })
  })

  it('returns no leases when the response has no sublet relations', async () => {
    mockTenfast({
      status: 200,
      data: { contactId: contactCode, hyresgast: null, relationsTo: {} },
    })

    const result = await tenfastAdapter.getSubletLeases(contactCode)

    expect(result).toEqual({ ok: true, data: [] })
  })

  it('returns no leases when the response has no relationsTo', async () => {
    mockTenfast({
      status: 200,
      data: { contactId: contactCode, hyresgast: null },
    })

    const result = await tenfastAdapter.getSubletLeases(contactCode)

    expect(result).toEqual({ ok: true, data: [] })
  })

  it('skips relations whose lease has no external id', async () => {
    const lease = subletLease(new Date('2100-01-01'))
    const relations = relationsResponse([lease.externalId])
    relations.data.relationsTo.andraHandHyresgast.push({
      avtal: { _id: 'draft-id', externalId: null, reference: 2 },
      andraHandHG: { contactId: contactCode },
      hyresgaster: [],
    } as never)
    mockTenfast(relations, { [lease.externalId]: leaseResponse(lease) })

    const result = await tenfastAdapter.getSubletLeases(contactCode)

    assert(result.ok)
    expect(result.data.map((l) => l.externalId)).toEqual([lease.externalId])
  })

  it('leaves out a lease whose sublet now names another contact', async () => {
    const lease = factory.tenfastLease.build({
      andraHandHG: {
        externalId: `${contactCode}-other`,
        startDate: new Date('2026-01-01'),
        endDate: new Date('2100-01-01'),
      },
    })
    mockTenfast(relationsResponse([lease.externalId]), {
      [lease.externalId]: leaseResponse(lease),
    })

    expect(await tenfastAdapter.getSubletLeases(contactCode)).toEqual({
      ok: true,
      data: [],
    })
  })

  it('leaves out a sublet on a lease that has itself ended', async () => {
    const lease = subletLease(new Date('2100-01-01'), {
      endDate: new Date('2025-06-30'),
    })
    mockTenfast(relationsResponse([lease.externalId]), {
      [lease.externalId]: leaseResponse(lease),
    })

    expect(await tenfastAdapter.getSubletLeases(contactCode)).toEqual({
      ok: true,
      data: [],
    })
  })

  it('applies the status filter to sublet leases', async () => {
    const archived = subletLease(new Date('2100-01-01'), { stage: 'archived' })
    mockTenfast(relationsResponse([archived.externalId]), {
      [archived.externalId]: leaseResponse(archived),
    })

    const result = await tenfastAdapter.getSubletLeases(contactCode, {
      status: ['current'],
    })

    expect(result).toEqual({ ok: true, data: [] })
  })

  it('returns "unknown" on an unexpected status', async () => {
    mockTenfast({ status: 500, data: { error: 'boom' } })

    expect(await tenfastAdapter.getSubletLeases(contactCode)).toEqual({
      ok: false,
      err: 'unknown',
    })
  })

  it('returns a schema error when the response has an unexpected shape', async () => {
    mockTenfast({
      status: 200,
      data: { relationsTo: { andraHandHyresgast: 'nope' } },
    })

    const result = await tenfastAdapter.getSubletLeases(contactCode)

    assert(!result.ok)
    expect(result.err).toMatchObject({ tag: 'schema-error' })
  })

  it('returns "unknown" when the request throws', async () => {
    ;(request as jest.Mock).mockRejectedValue(new Error('ECONNRESET'))

    expect(await tenfastAdapter.getSubletLeases(contactCode)).toEqual({
      ok: false,
      err: 'unknown',
    })
  })
})

describe(tenfastAdapter.getLeasesWithHomeInsurance, () => {
  it('filters only on the states the Tenfast endpoint accepts', async () => {
    const lease = factory.tenfastLease.build()
    ;(request as jest.Mock).mockResolvedValueOnce({
      status: 200,
      data: { records: [lease], prev: null, next: null, totalCount: 1 },
    })

    const result = await tenfastAdapter.getLeasesWithHomeInsurance()

    assert(result.ok)
    expect(result.data.map((l) => l.externalId)).toEqual([lease.externalId])
    const url = new URL((request as jest.Mock).mock.calls.at(-1)[0].url)
    expect(url.searchParams.get('states')).toBe(
      'active,upcoming,preTermination,terminationScheduled'
    )
  })

  it("logs Tenfast's status and error body when Tenfast rejects the request", async () => {
    const errorSpy = jest.spyOn(logger, 'error').mockImplementation()
    ;(request as jest.Mock).mockResolvedValueOnce({
      status: 400,
      data: { error: 'Kunde inte hitta artikeln' },
    })

    const result = await tenfastAdapter.getLeasesWithHomeInsurance()

    expect(result).toEqual({ ok: false, err: 'unknown' })
    expect(errorSpy).toHaveBeenCalledWith(
      { status: 400, error: { error: 'Kunde inte hitta artikeln' } },
      'unknown'
    )
    errorSpy.mockRestore()
  })
})

describe(tenfastAdapter.tenfastErrorLogFields, () => {
  it('returns status and body for a TenfastHttpError', () => {
    const err = new tenfastAdapter.TenfastHttpError(400, { error: 'bad' })

    expect(tenfastAdapter.tenfastErrorLogFields(err)).toEqual({
      status: 400,
      error: { error: 'bad' },
    })
  })

  it('returns status, body and code for an AxiosError, not the request', () => {
    const err = new AxiosError(
      'Request failed',
      'ERR_BAD_RESPONSE',
      { headers: new AxiosHeaders({ 'api-token': 'secret' }) },
      undefined,
      {
        status: 502,
        statusText: 'Bad Gateway',
        data: { error: 'upstream' },
        headers: {},
        config: { headers: new AxiosHeaders() },
      }
    )

    const fields = tenfastAdapter.tenfastErrorLogFields(err)

    expect(fields).toEqual({
      status: 502,
      error: { error: 'upstream' },
      code: 'ERR_BAD_RESPONSE',
    })
    expect(JSON.stringify(fields)).not.toContain('secret')
  })

  it('keeps an Error under err so the logger serializes message and stack', () => {
    const err = new Error('boom')

    expect(tenfastAdapter.tenfastErrorLogFields(err)).toEqual({ err })
  })

  it('logs anything else as error', () => {
    expect(
      tenfastAdapter.tenfastErrorLogFields({ status: 500, error: 'x' })
    ).toEqual({ error: { status: 500, error: 'x' } })
  })
})

describe(tenfastAdapter.getRentRowsByRentalObjectCodes, () => {
  // The article catalog is cached at module level for 5 minutes. Each test
  // moves the clock a day on so it fetches its own catalog.
  let articleCacheDay = 0
  beforeEach(() => {
    jest.useFakeTimers()
    jest.setSystemTime(new Date(2200, 0, 1 + ++articleCacheDay))
  })
  afterEach(() => {
    jest.useRealTimers()
  })

  const hyrag = factory.tenfastArticle.build({ code: 'HYRAG' })

  const mockTenfast = (
    batchGet: { status: number; data: unknown },
    articles: { status: number; data: unknown } = {
      status: 200,
      data: [hyrag],
    }
  ) =>
    (request as jest.Mock).mockImplementation(({ url }: { url: string }) =>
      Promise.resolve(url.includes('/hyresvard/articles') ? articles : batchGet)
    )

  it('asks batch-get for all codes in one call, without leases', async () => {
    // Arrange
    mockTenfast({ status: 200, data: [] })

    // Act
    await tenfastAdapter.getRentRowsByRentalObjectCodes(['R1', 'R2'])

    // Assert
    const batchGetCalls = (request as jest.Mock).mock.calls.filter(([call]) =>
      call.url.includes('/hyresobjekt/batch-get?')
    )
    expect(batchGetCalls).toHaveLength(1)
    expect(batchGetCalls[0][0].url).not.toContain('includeAvtal')
    expect(batchGetCalls[0][0].data).toEqual({ externalIds: ['R1', 'R2'] })
  })

  it("gives each object its rows with the article's code", async () => {
    // Arrange
    const row = factory.tenfastInvoiceRow.build({
      article: hyrag._id,
      amount: 8000,
      vat: 0,
    })
    mockTenfast({
      status: 200,
      data: [
        factory.tenfastRentalObject.build({ externalId: 'R1', hyror: [row] }),
        factory.tenfastRentalObject.build({ externalId: 'R2', hyror: [] }),
      ],
    })

    // Act
    const result = await tenfastAdapter.getRentRowsByRentalObjectCodes([
      'R1',
      'R2',
    ])

    // Assert
    assert(result.ok)
    expect(result.data).toEqual([
      {
        rentalObjectCode: 'R1',
        rows: [expect.objectContaining({ code: 'HYRAG', yearlyAmount: 96000 })],
      },
      { rentalObjectCode: 'R2', rows: [] },
    ])
  })

  it('leaves out codes Tenfast does not have', async () => {
    // Arrange
    mockTenfast({
      status: 200,
      data: [factory.tenfastRentalObject.build({ externalId: 'R1' })],
    })

    // Act
    const result = await tenfastAdapter.getRentRowsByRentalObjectCodes([
      'R1',
      'NOPE',
    ])

    // Assert
    assert(result.ok)
    expect(result.data.map((o) => o.rentalObjectCode)).toEqual(['R1'])
  })

  it.each([
    [500, 'could-not-find-rental-objects'],
    [503, 'could-not-find-rental-objects'],
    [400, 'rent-rows-request-rejected'],
    [401, 'rent-rows-request-rejected'],
  ])('maps a %i from Tenfast to "%s"', async (status, err) => {
    // Arrange
    mockTenfast({ status, data: { error: 'whatever' } })

    // Act
    const result = await tenfastAdapter.getRentRowsByRentalObjectCodes(['R1'])

    // Assert
    expect(result).toEqual({ ok: false, err })
  })

  it('returns "could-not-find-rental-objects" when the call to Tenfast throws', async () => {
    // Arrange
    ;(request as jest.Mock).mockImplementation(({ url }: { url: string }) =>
      url.includes('/hyresvard/articles')
        ? Promise.resolve({ status: 200, data: [hyrag] })
        : Promise.reject(new Error('timeout of 10000ms exceeded'))
    )

    // Act
    const result = await tenfastAdapter.getRentRowsByRentalObjectCodes(['R1'])

    // Assert
    expect(result).toEqual({ ok: false, err: 'could-not-find-rental-objects' })
  })

  it('returns "could-not-parse-rental-objects" when a row has a date that is not a day', async () => {
    // Arrange
    const row = factory.tenfastInvoiceRow.build({
      from: toYearMonthDayString(new Date(2026, 0, 1)),
    })
    mockTenfast({
      status: 200,
      data: [
        {
          externalId: 'R1',
          hyror: [{ ...row, from: '2026-01-01T00:00:00Z' }],
        },
      ],
    })

    // Act
    const result = await tenfastAdapter.getRentRowsByRentalObjectCodes(['R1'])

    // Assert
    expect(result).toEqual({ ok: false, err: 'could-not-parse-rental-objects' })
  })

  it('logs the article ids missing from the catalog', async () => {
    // Arrange
    const warn = jest.spyOn(logger, 'warn')
    const row = factory.tenfastInvoiceRow.build({ article: 'article-new' })
    mockTenfast({
      status: 200,
      data: [
        factory.tenfastRentalObject.build({ externalId: 'R1', hyror: [row] }),
      ],
    })

    // Act
    const result = await tenfastAdapter.getRentRowsByRentalObjectCodes(['R1'])

    // Assert
    assert(result.ok)
    expect(result.data[0].rows[0].code).toBeNull()
    expect(warn).toHaveBeenCalledWith(
      { unknownArticleIds: ['article-new'] },
      expect.any(String)
    )
  })

  it('returns "could-not-fetch-articles" when the article catalog fails, rather than rows without codes', async () => {
    // Arrange
    mockTenfast(
      {
        status: 200,
        data: [factory.tenfastRentalObject.build({ externalId: 'R1' })],
      },
      { status: 500, data: { error: 'Internal server error' } }
    )

    // Act
    const result = await tenfastAdapter.getRentRowsByRentalObjectCodes(['R1'])

    // Assert
    expect(result).toEqual({ ok: false, err: 'could-not-fetch-articles' })
  })

  it('returns "could-not-parse-rental-objects" when a row does not parse', async () => {
    // Arrange
    mockTenfast({
      status: 200,
      data: [{ externalId: 'R1', hyror: [{ amount: 'not a number' }] }],
    })

    // Act
    const result = await tenfastAdapter.getRentRowsByRentalObjectCodes(['R1'])

    // Assert
    expect(result).toEqual({ ok: false, err: 'could-not-parse-rental-objects' })
  })
})
