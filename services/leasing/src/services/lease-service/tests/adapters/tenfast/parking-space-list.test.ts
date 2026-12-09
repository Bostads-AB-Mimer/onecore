jest.mock('../../../adapters/tenfast/tenfast-api', () => ({
  request: jest.fn(),
}))

import * as tenfastAdapter from '../../../adapters/tenfast/tenfast-adapter'
import { request } from '../../../adapters/tenfast/tenfast-api'
import * as factory from '../../factories'

const todayUtc = () => new Date().toISOString().split('T')[0]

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
      factory.tenfastRentalObject.build({ externalId, avtal: undefined }),
    ],
  })

describe(tenfastAdapter.getVacantParkingSpaceList, () => {
  beforeEach(() => (request as jest.Mock).mockReset())

  it('maps a vacant space to code, street address, type, district and vacantFrom', async () => {
    mockTenfast({
      vacantOrSoonVacant: [
        factory.tenfastRentalObject.build({
          externalId: '211-901-00-0005',
          postadress: 'Stångjärnsgatan 76',
          subType: 'Kallgarage med el',
          stadsdel: 'Bäckby',
          avtal: [],
        }),
      ],
    })

    const result = await tenfastAdapter.getVacantParkingSpaceList(todayUtc())

    expect(result).toEqual({
      ok: true,
      data: [
        {
          rentalObjectCode: '211-901-00-0005',
          address: 'Stångjärnsgatan 76',
          type: 'Kallgarage med el',
          district: 'Bäckby',
          vacantFrom: todayUtc(),
        },
      ],
    })
  })

  it('reads only vacant and soon vacant parking spaces, with their property', async () => {
    mockTenfast({})

    await tenfastAdapter.getVacantParkingSpaceList(todayUtc())

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringMatching(
          /\/hyresobjekt\?.*states=vacant,soon-vacant&typ=parkering&includeAvtal=all&populate=fastighet/
        ),
      })
    )
  })

  it('takes the district from the property when the space has none', async () => {
    mockTenfast({
      vacantOrSoonVacant: [
        {
          ...factory.tenfastRentalObject.build({
            externalId: '110-701-00-0001',
            stadsdel: '',
            avtal: [],
          }),
          fastighet: { stadsdel: 'Lillåudden' },
        },
      ],
    })

    const result = await tenfastAdapter.getVacantParkingSpaceList(todayUtc())

    expect(result.ok && result.data[0].district).toBe('Lillåudden')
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

    const result = await tenfastAdapter.getVacantParkingSpaceList(todayUtc())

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

    const result = await tenfastAdapter.getVacantParkingSpaceList(todayUtc())

    expect(result.ok).toBe(false)
  })
})
