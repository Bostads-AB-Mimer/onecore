import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'

import * as tenfastAdapter from '../../adapters/tenfast/tenfast-adapter'
import { routes } from '../../routes/rental-objects'

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(bodyParser())
app.use(router.routes())

beforeEach(jest.restoreAllMocks)

describe('GET /parking-spaces/tenfast-list', () => {
  it('responds with every parking space', async () => {
    const space = {
      rentalObjectCode: '211-901-00-0005',
      address: 'Stångjärnsgatan 76',
      type: 'Kallgarage med el',
      district: 'Bäckby',
      states: ['vacant'],
      category: 'STD',
      estate: 'HANEN 6',
      area: null,
      vacantFrom: '2026-12-08',
      lastLeaseEnd: null,
      preferredMoveOut: null,
    }
    jest
      .spyOn(tenfastAdapter, 'getParkingSpaceList')
      .mockResolvedValueOnce({ ok: true, data: [space] })

    const res = await request(app.callback()).get(
      '/parking-spaces/tenfast-list'
    )

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([space])
  })

  it('responds with 500 when Tenfast cannot be read', async () => {
    jest.spyOn(tenfastAdapter, 'getParkingSpaceList').mockResolvedValueOnce({
      ok: false,
      err: 'could-not-get-parking-space-list',
    })

    const res = await request(app.callback()).get(
      '/parking-spaces/tenfast-list'
    )

    expect(res.status).toBe(500)
  })
})
