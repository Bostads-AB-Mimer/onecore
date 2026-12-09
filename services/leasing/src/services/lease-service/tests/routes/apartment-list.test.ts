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

describe('GET /apartments/tenfast-list', () => {
  it('responds with every apartment', async () => {
    const apartment = {
      rentalObjectCode: '306-001-01-0101',
      address: 'Kopparbergsvägen 41',
      type: '1 rum-och-kokvrå',
      estate: 'VALSBORG 10',
      area: 24.5,
      category: 'STUD',
      vacantFrom: '2027-01-01',
      lastLeaseEnd: '2026-12-31',
      preferredMoveOut: '2026-12-10',
    }
    jest
      .spyOn(tenfastAdapter, 'getApartmentList')
      .mockResolvedValueOnce({ ok: true, data: [apartment] })

    const res = await request(app.callback()).get('/apartments/tenfast-list')

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([apartment])
  })

  it('responds with 500 when Tenfast cannot be read', async () => {
    jest.spyOn(tenfastAdapter, 'getApartmentList').mockResolvedValueOnce({
      ok: false,
      err: 'could-not-get-apartment-list',
    })

    const res = await request(app.callback()).get('/apartments/tenfast-list')

    expect(res.status).toBe(500)
  })
})
