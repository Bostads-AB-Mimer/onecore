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

  it('maps each apartment to code, address, type, property, area, category and vacantFrom', async () => {
    ;(request as jest.Mock).mockResolvedValue(
      page([
        {
          externalId: '306-001-01-0101',
          postadress: 'Kopparbergsvägen 41',
          subType: '1 rum-och-kokvrå',
          fastighet: { fastighetsbeteckning: 'VALSBORG 10' },
          kvm: 24.5,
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
          type: '1 rum-och-kokvrå',
          estate: 'VALSBORG 10',
          area: 24.5,
          category: 'STUD',
          vacantFrom: todayUtc(),
          lastLeaseEnd: null,
          preferredMoveOut: null,
        },
      ],
    })
  })

  it('asks for 500 apartments a page, the most Tenfast gives', async () => {
    ;(request as jest.Mock).mockResolvedValue(page([]))

    await tenfastAdapter.getApartmentList()

    const [config] = (request as jest.Mock).mock.calls[0]
    expect(new URL(config.url).searchParams.get('limit')).toBe('500')
  })

  it('populates the property so its designation can be read', async () => {
    ;(request as jest.Mock).mockResolvedValue(page([]))

    await tenfastAdapter.getApartmentList()

    const [config] = (request as jest.Mock).mock.calls[0]
    expect(config.url).toContain('populate=fastighet')
  })

  it('gives the end and wished move-out of the lease that ends last', async () => {
    ;(request as jest.Mock).mockResolvedValue(
      page([
        {
          externalId: '501-007-01-0208',
          avtal: [
            {
              externalId: 'OLD',
              stage: 'terminated',
              endDate: '2020-05-31T00:00:00.000Z',
              cancellation: {
                requested: true,
                cancelled: true,
                preferredMoveOutDate: '2020-05-15T00:00:00.000Z',
              },
            },
            {
              externalId: 'NOW',
              stage: 'terminationScheduled',
              endDate: '2999-12-31T00:00:00.000Z',
              cancellation: {
                requested: true,
                cancelled: false,
                preferredMoveOutDate: '2999-12-10T00:00:00.000Z',
              },
            },
            {
              externalId: 'VOID',
              stage: 'voided',
              endDate: '3000-01-31T00:00:00.000Z',
            },
          ],
        },
      ])
    )

    const result = await tenfastAdapter.getApartmentList()

    expect(result.ok && result.data[0]).toMatchObject({
      lastLeaseEnd: '2999-12-31',
      preferredMoveOut: '2999-12-10',
      vacantFrom: '3000-01-01',
    })
  })

  it('gives the end of a lease that already ended', async () => {
    ;(request as jest.Mock).mockResolvedValue(
      page([
        {
          externalId: '104-012-01-310B',
          avtal: [
            {
              externalId: 'GONE',
              stage: 'terminated',
              endDate: '2020-07-31T00:00:00.000Z',
              cancellation: { requested: true, cancelled: true },
            },
          ],
        },
      ])
    )

    const result = await tenfastAdapter.getApartmentList()

    expect(result.ok && result.data[0]).toMatchObject({
      lastLeaseEnd: '2020-07-31',
      preferredMoveOut: null,
      vacantFrom: todayUtc(),
    })
  })

  it('gives null and empty text for fields Tenfast leaves out', async () => {
    ;(request as jest.Mock).mockResolvedValue(
      page([{ externalId: '306-001-01-0102' }])
    )

    const result = await tenfastAdapter.getApartmentList()

    expect(result.ok && result.data[0]).toMatchObject({
      address: '',
      type: '',
      estate: '',
      area: null,
      category: '',
      lastLeaseEnd: null,
      preferredMoveOut: null,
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
