import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

import config from '../../../common/config'
import * as leasingAdapter from '../../leasing-adapter'

const mockServer = setupServer()
const url = `${config.tenantsLeasesService.url}/parking-spaces/list`

const space = {
  rentalObjectCode: '211-901-00-0005',
  address: 'Stångjärnsgatan 76',
  type: 'Kallgarage med el',
  vacantFrom: '2026-12-08',
}

describe(leasingAdapter.getVacantParkingSpaceList, () => {
  beforeAll(() => mockServer.listen())
  afterEach(() => mockServer.resetHandlers())
  afterAll(() => mockServer.close())

  it('asks for the spaces vacant by the given day and returns them', async () => {
    let vacantBy: string | null = null
    mockServer.use(
      http.get(url, ({ request }) => {
        vacantBy = new URL(request.url).searchParams.get('vacantBy')
        return HttpResponse.json({ content: [space] })
      })
    )

    const result = await leasingAdapter.getVacantParkingSpaceList('2026-12-09')

    expect(vacantBy).toBe('2026-12-09')
    expect(result).toEqual({ ok: true, data: [space] })
  })

  it('fails, rather than giving an empty list, when a field is renamed', async () => {
    const { vacantFrom, ...renamed } = space
    mockServer.use(
      http.get(url, () =>
        HttpResponse.json({ content: [{ ...renamed, freeFrom: vacantFrom }] })
      )
    )

    const result = await leasingAdapter.getVacantParkingSpaceList('2026-12-09')

    expect(result).toEqual({ ok: false, err: 'get-parking-space-list-failed' })
  })

  it.each([404, 500])('fails when leasing answers %i', async (status) => {
    mockServer.use(
      http.get(url, () => HttpResponse.json({ error: 'x' }, { status }))
    )

    const result = await leasingAdapter.getVacantParkingSpaceList('2026-12-09')

    expect(result).toEqual({ ok: false, err: 'get-parking-space-list-failed' })
  })

  it('gives invalid-vacant-by when leasing answers 400', async () => {
    mockServer.use(
      http.get(url, () =>
        HttpResponse.json({ reason: 'invalid-vacant-by' }, { status: 400 })
      )
    )

    const result = await leasingAdapter.getVacantParkingSpaceList('2026-12-09')

    expect(result).toEqual({ ok: false, err: 'invalid-vacant-by' })
  })
})
