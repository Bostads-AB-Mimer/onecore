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

const space = (rentalObjectCode: string) => ({
  rentalObjectCode,
  address: 'Stångjärnsgatan 76',
  type: 'Kallgarage med el',
  district: 'Bäckby',
  vacantFrom: '2026-12-08',
})

describe('GET /parking-spaces/list', () => {
  it('responds with the spaces vacant by the given day, sorted by rental id', async () => {
    const getList = jest
      .spyOn(tenfastAdapter, 'getVacantParkingSpaceList')
      .mockResolvedValueOnce({
        ok: true,
        data: [space('211-901-00-0005'), space('104-071-99-0082')],
      })

    const res = await request(app.callback()).get(
      '/parking-spaces/list?vacantBy=2026-12-09'
    )

    expect(res.status).toBe(200)
    expect(getList).toHaveBeenCalledWith('2026-12-09')
    expect(res.body.content).toEqual([
      space('104-071-99-0082'),
      space('211-901-00-0005'),
    ])
  })

  it.each([[''], ['?vacantBy=9 december'], ['?vacantBy=2026-13-01']])(
    'responds with 400 invalid-vacant-by for %p',
    async (query) => {
      const getList = jest.spyOn(tenfastAdapter, 'getVacantParkingSpaceList')

      const res = await request(app.callback()).get(
        `/parking-spaces/list${query}`
      )

      expect(res.status).toBe(400)
      expect(res.body.reason).toBe('invalid-vacant-by')
      expect(getList).not.toHaveBeenCalled()
    }
  )

  it('responds with 500 when the spaces cannot be read', async () => {
    jest
      .spyOn(tenfastAdapter, 'getVacantParkingSpaceList')
      .mockResolvedValueOnce({ ok: false, err: 'could-not-find-rental-object' })

    const res = await request(app.callback()).get(
      '/parking-spaces/list?vacantBy=2026-12-09'
    )

    expect(res.status).toBe(500)
  })
})
