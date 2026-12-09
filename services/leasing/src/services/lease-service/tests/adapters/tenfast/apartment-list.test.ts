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

describe(tenfastAdapter.getApartmentList, () => {
  beforeEach(() => (request as jest.Mock).mockReset())

  it('reads apartments from Tenfast', async () => {
    ;(request as jest.Mock).mockResolvedValue(page([]))

    await tenfastAdapter.getApartmentList()

    const [config] = (request as jest.Mock).mock.calls[0]
    expect(decodeURIComponent(config.url)).toContain('typ=bostad')
  })

  it('maps each apartment to code, address, rooms, area, rent, category and vacantFrom', async () => {
    ;(request as jest.Mock).mockResolvedValue(
      page([
        {
          externalId: '306-001-01-0101',
          postadress: 'Kopparbergsvägen 41',
          roomCount: 1,
          kvm: 24.5,
          hyra: 4321.4,
          category: { code: 'STUD', label: 'Studentbostad' },
          avtal: [],
        },
      ])
    )

    const result = await tenfastAdapter.getApartmentList()

    expect(result).toEqual({
      ok: true,
      data: [
        {
          rentalObjectCode: '306-001-01-0101',
          address: 'Kopparbergsvägen 41',
          rooms: 1,
          area: 24.5,
          rent: 4321.4,
          category: 'STUD',
          vacantFrom: todayUtc(),
        },
      ],
    })
  })

  it('gives null and empty text for fields Tenfast leaves out', async () => {
    ;(request as jest.Mock).mockResolvedValue(
      page([{ externalId: '306-001-01-0102' }])
    )

    const result = await tenfastAdapter.getApartmentList()

    expect(result.ok && result.data[0]).toMatchObject({
      address: '',
      rooms: null,
      area: null,
      rent: null,
      category: '',
    })
  })

  it('gives no vacantFrom when a new lease is signed for the apartment', async () => {
    ;(request as jest.Mock).mockResolvedValue(
      page([
        {
          externalId: '306-001-01-0103',
          avtal: [{ externalId: 'L1', stage: 'upcoming', endDate: null }],
        },
      ])
    )

    const result = await tenfastAdapter.getApartmentList()

    expect(result.ok && result.data[0].vacantFrom).toBeNull()
  })

  it('fails when Tenfast answers with an error', async () => {
    ;(request as jest.Mock).mockResolvedValue({ status: 500, data: {} })

    const result = await tenfastAdapter.getApartmentList()

    expect(result).toEqual({ ok: false, err: 'could-not-get-apartment-list' })
  })
})
