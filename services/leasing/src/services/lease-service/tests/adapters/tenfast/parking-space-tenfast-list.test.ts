jest.mock('../../../adapters/tenfast/tenfast-api', () => ({
  request: jest.fn(),
}))

import * as tenfastAdapter from '../../../adapters/tenfast/tenfast-adapter'
import { request } from '../../../adapters/tenfast/tenfast-api'

const page = (records: unknown[]) => ({
  status: 200,
  data: { records, next: null, totalCount: records.length },
})

const todayUtc = () => new Date().toISOString().split('T')[0]

// The lease search pages with prev, as Tenfast gives them.
const searchPage = (records: unknown[]) => ({
  status: 200,
  data: { records, prev: null, next: null, totalCount: records.length },
})

// Answers the lease search for next tenants (avtal/search) with `nextLeases`,
// and every other request, the list of objects, with `objects`.
const answer = (
  objects: { status: number; data: unknown },
  nextLeases: unknown[] = []
) =>
  (request as jest.Mock).mockImplementation(({ url }: { url: string }) =>
    Promise.resolve(
      url.includes('/avtal/search') ? searchPage(nextLeases) : objects
    )
  )

// The request for the objects, not the lease search.
const objectsRequest = () =>
  (request as jest.Mock).mock.calls
    .map(([config]) => config)
    .find((config) => !config.url.includes('/avtal/search'))

describe(tenfastAdapter.getParkingSpaceList, () => {
  beforeEach(() => (request as jest.Mock).mockReset())

  it('asks for 500 spaces a page, the most Tenfast gives', async () => {
    answer(page([]))

    await tenfastAdapter.getParkingSpaceList()

    const config = objectsRequest()
    expect(new URL(config.url).searchParams.get('limit')).toBe('500')
  })

  it('maps each space to code, street address, type, district and states', async () => {
    answer(
      page([
        {
          externalId: '211-901-00-0005',
          postadress: 'Stångjärnsgatan 76',
          subType: 'Kallgarage med el',
          stadsdel: 'Bäckby',
          states: ['vacant'],
          avtal: [],
        },
      ])
    )

    const result = await tenfastAdapter.getParkingSpaceList()

    expect(result).toEqual({
      ok: true,
      data: [
        {
          rentalObjectCode: '211-901-00-0005',
          address: 'Stångjärnsgatan 76',
          type: 'Kallgarage med el',
          district: 'Bäckby',
          states: ['vacant'],
          category: '',
          estate: '',
          area: null,
          vacantFrom: todayUtc(),
          lastLeaseEnd: null,
          preferredMoveOut: null,
        },
      ],
    })
  })

  it('gives the category code of the space', async () => {
    answer(
      page([
        {
          externalId: '211-901-00-0005',
          category: { code: 'STD', label: 'Standard hyresobjektstyp' },
        },
      ])
    )

    const result = await tenfastAdapter.getParkingSpaceList()

    expect(result.ok && result.data[0].category).toBe('STD')
  })

  it('gives the property, area, and the end and wished move-out of the last lease', async () => {
    answer(
      page([
        {
          externalId: '706-706-00-0014',
          fastighet: { stadsdel: 'Hammarby', fastighetsbeteckning: 'HANEN 6' },
          kvm: 0,
          avtal: [
            {
              externalId: 'L1',
              stage: 'terminationScheduled',
              endDate: '2999-12-31T00:00:00.000Z',
              cancellation: {
                requested: true,
                cancelled: false,
                preferredMoveOutDate: '2999-09-30T00:00:00.000Z',
              },
            },
          ],
        },
      ])
    )

    const result = await tenfastAdapter.getParkingSpaceList()

    expect(result.ok && result.data[0]).toMatchObject({
      estate: 'HANEN 6',
      area: 0,
      lastLeaseEnd: '2999-12-31',
      preferredMoveOut: '2999-09-30',
      vacantFrom: '3000-01-01',
    })
  })

  it('takes the district from the property when the space has none', async () => {
    answer(
      page([
        {
          externalId: '110-701-00-0001',
          stadsdel: '',
          fastighet: { stadsdel: 'Lillåudden' },
        },
      ])
    )

    const result = await tenfastAdapter.getParkingSpaceList()

    expect(result.ok && result.data[0].district).toBe('Lillåudden')
  })

  it('gives empty text and no states for fields Tenfast leaves out', async () => {
    answer(page([{ externalId: '103-701-00-0001' }]))

    const result = await tenfastAdapter.getParkingSpaceList()

    expect(result.ok && result.data[0]).toMatchObject({
      address: '',
      type: '',
      district: '',
      category: '',
      states: [],
    })
  })

  it('gives no vacantFrom for a space leased until further notice', async () => {
    answer(
      page([
        {
          externalId: '104-071-99-0082',
          avtal: [{ externalId: 'L1', stage: 'active', endDate: null }],
        },
      ])
    )

    const result = await tenfastAdapter.getParkingSpaceList()

    expect(result.ok && result.data[0].vacantFrom).toBeNull()
  })

  it('gives the day after the lease ends as vacantFrom', async () => {
    answer(
      page([
        {
          externalId: '104-071-99-0083',
          avtal: [
            {
              externalId: 'L2',
              stage: 'terminationScheduled',
              endDate: '2999-03-31',
              cancellation: { requested: true, cancelled: false },
            },
          ],
        },
      ])
    )

    const result = await tenfastAdapter.getParkingSpaceList()

    expect(result.ok && result.data[0].vacantFrom).toBe('2999-04-01')
  })

  it('gives no vacantFrom when a next tenant has a lease that is not among the own leases of the object', async () => {
    answer(page([{ externalId: '211-901-00-0005', avtal: [] }]), [
      {
        externalId: 'L2',
        stage: 'draft',
        hyresobjekt: [{ externalId: '211-901-00-0005' }],
      },
    ])

    const result = await tenfastAdapter.getParkingSpaceList()

    expect(result.ok && result.data[0].vacantFrom).toBeNull()
  })

  it('moves vacantFrom past an upcoming lease that already has an end', async () => {
    answer(page([{ externalId: '211-901-00-0005', avtal: [] }]), [
      {
        externalId: 'L3',
        stage: 'upcoming',
        endDate: '2999-03-31',
        cancellation: { requested: true, cancelled: false },
        hyresobjekt: [{ externalId: '211-901-00-0005' }],
      },
    ])

    const result = await tenfastAdapter.getParkingSpaceList()

    expect(result.ok && result.data[0].vacantFrom).toBe('2999-04-01')
  })

  it('searches the leases of next tenants on parking spaces', async () => {
    answer(page([]))

    await tenfastAdapter.getParkingSpaceList()

    const search = (request as jest.Mock).mock.calls
      .map(([config]) => decodeURIComponent(config.url))
      .find((url: string) => url.includes('/avtal/search'))
    expect(search).toContain('filter[stage]=upcoming,draft,signingInProgress')
    expect(search).toContain('filter[hyresobjekt][typ]=parkering')
  })

  it('fails, rather than list a claimed object as vacant, when the next tenants cannot be read', async () => {
    ;(request as jest.Mock).mockImplementation(({ url }: { url: string }) =>
      Promise.resolve(
        url.includes('/avtal/search')
          ? { status: 500, data: {} }
          : page([{ externalId: '211-901-00-0005', avtal: [] }])
      )
    )

    const result = await tenfastAdapter.getParkingSpaceList()

    expect(result).toEqual({
      ok: false,
      err: 'could-not-get-parking-space-list',
    })
  })

  it('fails when Tenfast answers with an error', async () => {
    answer({ status: 500, data: {} })

    const result = await tenfastAdapter.getParkingSpaceList()

    expect(result).toEqual({
      ok: false,
      err: 'could-not-get-parking-space-list',
    })
  })
})
