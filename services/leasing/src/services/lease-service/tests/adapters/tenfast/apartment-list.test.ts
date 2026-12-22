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

describe(tenfastAdapter.getApartmentList, () => {
  beforeEach(() => (request as jest.Mock).mockReset())

  it('reads apartments from Tenfast', async () => {
    answer(page([]))

    await tenfastAdapter.getApartmentList()

    const config = objectsRequest()
    expect(decodeURIComponent(config.url)).toContain('typ=bostad')
  })

  it('maps each apartment to code, address, type, property, area, category and vacantFrom', async () => {
    answer(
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
    answer(page([]))

    await tenfastAdapter.getApartmentList()

    const config = objectsRequest()
    expect(new URL(config.url).searchParams.get('limit')).toBe('500')
  })

  it('populates the property so its designation can be read', async () => {
    answer(page([]))

    await tenfastAdapter.getApartmentList()

    const config = objectsRequest()
    expect(config.url).toContain('populate=fastighet')
  })

  it('gives the end and wished move-out of the lease that ends last', async () => {
    answer(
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
    answer(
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
    answer(page([{ externalId: '306-001-01-0102' }]))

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
    answer(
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

  it('gives no vacantFrom when a next tenant has a lease that is not among the own leases of the object', async () => {
    answer(page([{ externalId: '306-001-01-0101', avtal: [] }]), [
      {
        externalId: 'L2',
        stage: 'draft',
        hyresobjekt: [{ externalId: '306-001-01-0101' }],
      },
    ])

    const result = await tenfastAdapter.getApartmentList()

    expect(result.ok && result.data[0].vacantFrom).toBeNull()
  })

  it('moves vacantFrom past an upcoming lease that already has an end', async () => {
    answer(page([{ externalId: '306-001-01-0101', avtal: [] }]), [
      {
        externalId: 'L3',
        stage: 'upcoming',
        endDate: '2999-03-31',
        cancellation: { requested: true, cancelled: false },
        hyresobjekt: [{ externalId: '306-001-01-0101' }],
      },
    ])

    const result = await tenfastAdapter.getApartmentList()

    expect(result.ok && result.data[0].vacantFrom).toBe('2999-04-01')
  })

  it('searches the leases of next tenants without a type filter', async () => {
    answer(page([]))

    await tenfastAdapter.getApartmentList()

    const search = (request as jest.Mock).mock.calls
      .map(([config]) => decodeURIComponent(config.url))
      .find((url: string) => url.includes('/avtal/search'))
    expect(search).toContain('filter[stage]=upcoming,draft,signingInProgress')
    expect(search).not.toContain('filter[hyresobjekt][typ]')
  })

  it('fails, rather than list a claimed object as vacant, when the next tenants cannot be read', async () => {
    ;(request as jest.Mock).mockImplementation(({ url }: { url: string }) =>
      Promise.resolve(
        url.includes('/avtal/search')
          ? { status: 500, data: {} }
          : page([{ externalId: '306-001-01-0101', avtal: [] }])
      )
    )

    const result = await tenfastAdapter.getApartmentList()

    expect(result).toEqual({ ok: false, err: 'could-not-get-apartment-list' })
  })

  it('fails when Tenfast answers with an error', async () => {
    answer({ status: 500, data: {} })

    const result = await tenfastAdapter.getApartmentList()

    expect(result).toEqual({ ok: false, err: 'could-not-get-apartment-list' })
  })
})

describe('getApartmentList with onlyVacant', () => {
  beforeEach(() => (request as jest.Mock).mockReset())

  const studentApartment = (externalId: string, avtal: unknown[] = []) => ({
    externalId,
    postadress: 'Kopparbergsvägen 41',
    subType: '1 rum-och-kokvrå',
    fastighet: { fastighetsbeteckning: 'VALSBORG 10' },
    kvm: 24.5,
    category: { code: 'STUD', label: 'Studentbostad' },
    avtal,
  })

  // A lease given notice, ending 2027-01-31, on the objects given.
  const givenNotice = (objects: unknown[]) => ({
    externalId: 'lease-ending',
    stage: 'terminationScheduled',
    endDate: '2027-01-31T00:00:00.000Z',
    cancellation: { preferredMoveOutDate: '2027-01-31T00:00:00.000Z' },
    hyresobjekt: objects,
  })

  // Objects for the object list, leases given notice for that search, no
  // next tenants for the other lease search.
  const answerVacant = (objects: unknown[], terminating: unknown[]) =>
    (request as jest.Mock).mockImplementation(({ url }: { url: string }) =>
      Promise.resolve(
        decodeURIComponent(url).includes('filter[stage]=terminationScheduled')
          ? searchPage(terminating)
          : url.includes('/avtal/search')
            ? searchPage([])
            : page(objects)
      )
    )

  const urls = () =>
    (request as jest.Mock).mock.calls.map(([config]) =>
      decodeURIComponent(config.url)
    )

  it('asks Tenfast only for vacant and soon vacant apartments', async () => {
    answerVacant([], [])

    await tenfastAdapter.getApartmentList({ onlyVacant: true })

    expect(urls()).toContainEqual(
      expect.stringContaining('typ=bostad&states=vacant,soon-vacant')
    )
    expect(urls()).toContainEqual(
      expect.stringContaining(
        'filter[stage]=terminationScheduled&filter[hyresobjekt][typ]=bostad'
      )
    )
  })

  it('adds the apartments on a lease given notice, which Tenfast keeps occupied', async () => {
    const { avtal, ...occupied } = studentApartment('501-001-01-0307')
    void avtal
    answerVacant([], [givenNotice([occupied])])

    const result = await tenfastAdapter.getApartmentList({ onlyVacant: true })

    expect(result).toEqual({
      ok: true,
      data: [
        expect.objectContaining({
          rentalObjectCode: '501-001-01-0307',
          category: 'STUD',
          estate: 'VALSBORG 10',
          vacantFrom: '2027-02-01',
          lastLeaseEnd: '2027-01-31',
          preferredMoveOut: '2027-01-31',
        }),
      ],
    })
  })

  it('keeps an apartment in both answers once, as its own record', async () => {
    const own = studentApartment('306-001-01-0101')
    const { avtal, ...sameObject } = own
    void avtal
    answerVacant([own], [givenNotice([sameObject])])

    const result = await tenfastAdapter.getApartmentList({ onlyVacant: true })

    expect(result.ok && result.data).toEqual([
      expect.objectContaining({
        rentalObjectCode: '306-001-01-0101',
        lastLeaseEnd: null,
      }),
    ])
  })

  it('reads every apartment without onlyVacant', async () => {
    answerVacant([], [])

    await tenfastAdapter.getApartmentList()

    expect(urls().some((url) => url.includes('states='))).toBe(false)
    expect(urls().some((url) => url.includes('terminationScheduled'))).toBe(
      false
    )
  })
})
