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

describe(tenfastAdapter.getParkingSpaceList, () => {
  beforeEach(() => (request as jest.Mock).mockReset())

  it('maps each space to code, street address, type, district and states', async () => {
    ;(request as jest.Mock).mockResolvedValue(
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
          vacantFrom: todayUtc(),
        },
      ],
    })
  })

  it('gives the category code of the space', async () => {
    ;(request as jest.Mock).mockResolvedValue(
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

  it('takes the district from the property when the space has none', async () => {
    ;(request as jest.Mock).mockResolvedValue(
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
    ;(request as jest.Mock).mockResolvedValue(
      page([{ externalId: '103-701-00-0001' }])
    )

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
    ;(request as jest.Mock).mockResolvedValue(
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
    ;(request as jest.Mock).mockResolvedValue(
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

  it('fails when Tenfast answers with an error', async () => {
    ;(request as jest.Mock).mockResolvedValue({ status: 500, data: {} })

    const result = await tenfastAdapter.getParkingSpaceList()

    expect(result).toEqual({
      ok: false,
      err: 'could-not-get-parking-space-list',
    })
  })
})
