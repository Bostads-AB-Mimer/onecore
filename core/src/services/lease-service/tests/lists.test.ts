import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'

import { routes } from '../lists'
import * as leasingAdapter from '../../../adapters/leasing-adapter'
import type { ParkingSpaceListItem } from '../../../adapters/leasing-adapter/rental-objects'

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(router.routes())

const BOM = String.fromCharCode(0xfeff)
const today = new Date().toISOString().split('T')[0]

const space = (
  overrides: Partial<ParkingSpaceListItem>
): ParkingSpaceListItem => ({
  rentalObjectCode: '211-901-00-0005',
  address: 'Stångjärnsgatan 76',
  type: 'Kallgarage med el',
  district: 'Bäckby',
  states: ['vacant'],
  vacantFrom: today,
  ...overrides,
})

describe('GET /lists/securitas', () => {
  afterEach(() => jest.restoreAllMocks())

  it('lists spaces vacant up to today without the excluded types and test objects', async () => {
    jest.spyOn(leasingAdapter, 'getParkingSpaceList').mockResolvedValue({
      ok: true,
      data: [
        space({ rentalObjectCode: '406-932-00-0003', district: 'Gryta' }),
        space({
          rentalObjectCode: '100-000-00-0001',
          vacantFrom: '2999-01-01',
        }),
        space({ rentalObjectCode: '100-000-00-0002', vacantFrom: null }),
        space({ rentalObjectCode: '100-000-00-0003', type: 'Besöksparkering' }),
        space({
          rentalObjectCode: '100-000-00-0004',
          type: 'Parkering Centrumanläggning',
        }),
        space({
          rentalObjectCode: '100-000-00-0005',
          type: 'Parkeringsplats för rörelsehindrade',
        }),
        space({ rentalObjectCode: '000-700-00-0001' }),
        space({ states: ['soon-vacant'] }),
      ],
    })

    const res = await request(app.callback()).get('/lists/securitas')

    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toContain('text/csv')
    expect(res.headers['content-disposition']).toContain(
      `securitas-${today}.csv`
    )
    expect(res.text.startsWith(BOM)).toBe(true)
    expect(res.text.slice(1).split('\r\n')).toEqual([
      'Hyres-ID;Adress;Typ;Stadsdel',
      `211-901-00-0005;Stångjärnsgatan 76;Kallgarage med el;Bäckby`,
      `406-932-00-0003;Stångjärnsgatan 76;Kallgarage med el;Gryta`,
    ])
  })

  it('quotes a cell holding a semicolon', async () => {
    jest.spyOn(leasingAdapter, 'getParkingSpaceList').mockResolvedValue({
      ok: true,
      data: [space({ address: 'Gatan 1; uppgång B' })],
    })

    const res = await request(app.callback()).get('/lists/securitas')

    expect(res.text).toContain('"Gatan 1; uppgång B"')
  })

  it('answers 500 when leasing fails', async () => {
    jest.spyOn(leasingAdapter, 'getParkingSpaceList').mockResolvedValue({
      ok: false,
      err: 'get-parking-space-list-failed',
    })

    const res = await request(app.callback()).get('/lists/securitas')

    expect(res.status).toBe(500)
  })
})
