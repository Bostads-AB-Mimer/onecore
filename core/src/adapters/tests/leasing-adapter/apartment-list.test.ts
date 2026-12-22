import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

import config from '../../../common/config'
import * as leasingAdapter from '../../leasing-adapter'

const mockServer = setupServer()
const url = `${config.tenantsLeasesService.url}/apartments/tenfast-list`

const apartment = {
  rentalObjectCode: '501-007-01-0203',
  address: 'Anderslundsgatan 13',
  type: '1 rum-och-kokvrå',
  estate: 'VALSBORG 10',
  area: 32,
  category: 'STUD',
  vacantFrom: '2026-12-09',
  lastLeaseEnd: '2026-11-30',
  preferredMoveOut: '2026-11-15',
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

  it('asks leasing for only the vacant apartments with onlyVacant', async () => {
    let query = ''
    mockServer.use(
      http.get(url, ({ request }) => {
        query = new URL(request.url).search
        return HttpResponse.json({ content: [apartment] })
      })
    )

    await leasingAdapter.getApartmentList({ onlyVacant: true })

    expect(query).toBe('?onlyVacant=true')
  })

  it('asks leasing for every apartment by default', async () => {
    let query = 'unset'
    mockServer.use(
      http.get(url, ({ request }) => {
        query = new URL(request.url).search
        return HttpResponse.json({ content: [apartment] })
      })
    )

    await leasingAdapter.getApartmentList()

    expect(query).toBe('')
  })

  it('gives unknown when leasing answers 500', async () => {
    mockServer.use(http.get(url, () => new HttpResponse(null, { status: 500 })))

    const result = await leasingAdapter.getApartmentList()

    expect(result).toEqual({ ok: false, err: 'unknown' })
  })
})
