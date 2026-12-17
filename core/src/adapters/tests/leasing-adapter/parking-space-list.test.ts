import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

import config from '../../../common/config'
import * as leasingAdapter from '../../leasing-adapter'

const mockServer = setupServer()
const url = `${config.tenantsLeasesService.url}/parking-spaces/tenfast-list`

const parkingSpace = {
  rentalObjectCode: '216-704-00-0022',
  address: 'Kopparbergsvägen 5',
  type: 'Parkeringsplats utan el',
  district: 'Centrum',
  states: [],
  category: 'STD',
  estate: 'KOPPARBLECKET 1',
  area: 0,
  vacantFrom: '2026-12-09',
  lastLeaseEnd: '2026-11-30',
  preferredMoveOut: null,
}

describe(leasingAdapter.getParkingSpaceList, () => {
  beforeAll(() => mockServer.listen())
  afterEach(() => mockServer.resetHandlers())
  afterAll(() => mockServer.close())

  it('returns the parking spaces', async () => {
    mockServer.use(
      http.get(url, () => HttpResponse.json({ content: [parkingSpace] }))
    )

    const result = await leasingAdapter.getParkingSpaceList()

    expect(result).toEqual({ ok: true, data: [parkingSpace] })
  })

  it('fails, rather than giving no data, when leasing answers 404', async () => {
    mockServer.use(http.get(url, () => new HttpResponse(null, { status: 404 })))

    const result = await leasingAdapter.getParkingSpaceList()

    expect(result).toEqual({ ok: false, err: 'get-parking-space-list-failed' })
  })

  it('fails when leasing answers 500', async () => {
    mockServer.use(http.get(url, () => new HttpResponse(null, { status: 500 })))

    const result = await leasingAdapter.getParkingSpaceList()

    expect(result).toEqual({ ok: false, err: 'get-parking-space-list-failed' })
  })

  it('fails when a field is missing from the answer', async () => {
    const { vacantFrom: _vacantFrom, ...withoutVacantFrom } = parkingSpace
    mockServer.use(
      http.get(url, () => HttpResponse.json({ content: [withoutVacantFrom] }))
    )

    const result = await leasingAdapter.getParkingSpaceList()

    expect(result).toEqual({ ok: false, err: 'get-parking-space-list-failed' })
  })
})
