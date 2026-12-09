import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

import config from '../../../common/config'
import * as leasingAdapter from '../../leasing-adapter'

const mockServer = setupServer()
const url = `${config.tenantsLeasesService.url}/apartments/tenfast-list`

const apartment = {
  rentalObjectCode: '501-007-01-0203',
  address: 'Anderslundsgatan 13',
  rooms: 2,
  area: 32,
  rent: 6407.61,
  category: 'STUD',
  vacantFrom: '2026-12-09',
}

describe(leasingAdapter.getApartmentList, () => {
  beforeAll(() => mockServer.listen())
  afterEach(() => mockServer.resetHandlers())
  afterAll(() => mockServer.close())

  it('returns the apartments', async () => {
    mockServer.use(
      http.get(url, () => HttpResponse.json({ content: [apartment] }))
    )

    const result = await leasingAdapter.getApartmentList()

    expect(result).toEqual({ ok: true, data: [apartment] })
  })

  it('gives unknown when leasing answers 500', async () => {
    mockServer.use(http.get(url, () => new HttpResponse(null, { status: 500 })))

    const result = await leasingAdapter.getApartmentList()

    expect(result).toEqual({ ok: false, err: 'unknown' })
  })
})
