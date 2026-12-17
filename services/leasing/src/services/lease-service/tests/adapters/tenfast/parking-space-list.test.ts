jest.mock('../../../adapters/tenfast/tenfast-api', () => ({
  request: jest.fn(),
}))

import * as tenfastAdapter from '../../../adapters/tenfast/tenfast-adapter'
import { request } from '../../../adapters/tenfast/tenfast-api'
import * as factory from '../../factories'

// A fixed day, so a run that passes midnight can't change today.
const TODAY = '2026-12-09'

const page = (records: object[]) => ({
  status: 200,
  data: { records, prev: null, next: null, totalCount: records.length },
})

// The stages an avtal/search request filters on, in any order.
const searchedStages = (url: string) =>
  url.match(/filter\[stage\]=([^&]*)/)?.[1].split(',') ?? []

// Routes each request by URL, as in the vacant list's tests, so the tag cache
// being warm or not doesn't matter.
const mockTenfast = (opts: {
  vacantOrSoonVacant?: object[]
  givenNotice?: object[]
  claimed?: object[]
}) => {
  ;(request as jest.Mock).mockImplementation(({ url }: { url: string }) => {
    if (url.includes('/hyresvard/tags'))
      return Promise.resolve({ status: 200, data: [] })
    if (searchedStages(url).includes('terminationScheduled'))
      return Promise.resolve(page(opts.givenNotice ?? []))
    if (searchedStages(url).includes('upcoming'))
      return Promise.resolve(page(opts.claimed ?? []))
    return Promise.resolve(page(opts.vacantOrSoonVacant ?? []))
  })
}

const givenNoticeLease = (externalId: string, endDate: Date) =>
  factory.tenfastLease.build({
    stage: 'terminationScheduled',
    endDate,
    cancellation: {
      cancelled: false,
      requested: true,
      doneAutomatically: false,
      receivedCancellationAt: null,
      notifiedAt: null,
      handledAt: null,
      handledBy: null,
      preferredMoveOutDate: endDate,
      cancelledByType: null,
    },
    hyresobjekt: [
      factory.tenfastRentalObject.build({
        externalId,
        postadress: 'Stångjärnsgatan 82',
        subType: 'Kallgarage med el',
        avtal: undefined,
      }),
    ],
  })

describe(tenfastAdapter.getVacantParkingSpaceList, () => {
  beforeEach(() => {
    ;(request as jest.Mock).mockReset()
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'setTimeout'],
    })
    jest.setSystemTime(new Date(`${TODAY}T10:00:00Z`))
  })
  afterEach(() => jest.useRealTimers())

  it('maps a vacant space to code, street address, type and vacantFrom', async () => {
    mockTenfast({
      vacantOrSoonVacant: [
        factory.tenfastRentalObject.build({
          externalId: '211-901-00-0005',
          postadress: 'Stångjärnsgatan 76',
          subType: 'Kallgarage med el',
          avtal: [],
        }),
      ],
    })

    const result = await tenfastAdapter.getVacantParkingSpaceList(TODAY)

    expect(result).toEqual({
      ok: true,
      data: [
        {
          rentalObjectCode: '211-901-00-0005',
          address: 'Stångjärnsgatan 76',
          type: 'Kallgarage med el',
          vacantFrom: TODAY,
        },
      ],
    })
  })

  it('leaves out a space Tenfast lists as vacant that is leased until further notice', async () => {
    mockTenfast({
      vacantOrSoonVacant: [
        factory.tenfastRentalObject.build({
          externalId: '211-901-00-0006',
          postadress: 'Stångjärnsgatan 78',
          subType: 'Kallgarage med el',
          avtal: [{ externalId: 'L1', stage: 'active', endDate: null }],
        }),
      ],
    })

    const result = await tenfastAdapter.getVacantParkingSpaceList(TODAY)

    expect(result).toEqual({ ok: true, data: [] })
  })

  it.each([
    ['no type', { subType: undefined }],
    ['a blank type', { subType: '  ' }],
    ['no address', { postadress: undefined }],
  ])('leaves out a space with %s', async (_, overrides) => {
    mockTenfast({
      vacantOrSoonVacant: [
        factory.tenfastRentalObject.build({
          externalId: '211-901-00-0007',
          postadress: 'Stångjärnsgatan 80',
          subType: 'Kallgarage med el',
          avtal: [],
          ...overrides,
        }),
      ],
    })

    const result = await tenfastAdapter.getVacantParkingSpaceList(TODAY)

    expect(result).toEqual({ ok: true, data: [] })
  })

  it('reads only vacant and soon vacant parking spaces', async () => {
    mockTenfast({})

    await tenfastAdapter.getVacantParkingSpaceList(TODAY)

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringMatching(
          /\/hyresobjekt\?.*states=vacant,soon-vacant&typ=parkering&includeAvtal=all&paginate=/
        ),
      })
    )
  })

  it('leaves out a space a next tenant has a lease on that is not among its own leases', async () => {
    // includeAvtal only gives an object's 10 latest leases; the claiming
    // lease is found by the separate search, as in the vacant list.
    mockTenfast({
      vacantOrSoonVacant: [
        factory.tenfastRentalObject.build({
          externalId: '104-071-99-0082',
          avtal: [],
        }),
      ],
      claimed: [
        factory.tenfastLease.build({
          stage: 'signingInProgress',
          hyresobjekt: [
            factory.tenfastRentalObject.build({
              externalId: '104-071-99-0082',
              avtal: undefined,
            }),
          ],
        }),
      ],
    })

    const result = await tenfastAdapter.getVacantParkingSpaceList(TODAY)

    expect(result).toEqual({ ok: true, data: [] })
  })

  it('leaves out a space that becomes vacant after vacantBy, and keeps it on or before', async () => {
    mockTenfast({
      givenNotice: [
        givenNoticeLease('104-071-99-0083', new Date('2999-03-31')),
      ],
    })

    const before = await tenfastAdapter.getVacantParkingSpaceList('2999-03-31')
    const on = await tenfastAdapter.getVacantParkingSpaceList('2999-04-01')

    expect(before).toEqual({ ok: true, data: [] })
    expect(on.ok && on.data.map((space) => space.vacantFrom)).toEqual([
      '2999-04-01',
    ])
  })

  it('fails when Tenfast answers with an error', async () => {
    ;(request as jest.Mock).mockResolvedValue({ status: 500, data: {} })

    const result = await tenfastAdapter.getVacantParkingSpaceList(TODAY)

    expect(result.ok).toBe(false)
  })
})
