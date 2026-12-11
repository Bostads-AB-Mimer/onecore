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

const space = (rentalObjectCode: string, address = 'Stångjärnsgatan 76') => ({
  rentalObjectCode,
  address,
  type: 'Kallgarage med el',
  vacantFrom: '2026-12-08',
})

describe('GET /parking-spaces/list', () => {
  it('responds with the spaces vacant by the given day, sorted by address then rental id', async () => {
    const getList = jest
      .spyOn(tenfastAdapter, 'getVacantParkingSpaceList')
      .mockResolvedValueOnce({
        ok: true,
        data: [
          space('211-901-00-0005'),
          space('104-071-99-0082'),
          space('110-701-00-0001', 'Östra Ringvägen 1'),
          space('306-001-00-0002', 'Stångjärnsgatan 8'),
          space('406-932-00-0003', 'Ängsgärdsgatan 2'),
          space('312-001-00-0004', 'Anundsgatan 4'),
        ],
      })

    const res = await request(app.callback()).get(
      '/parking-spaces/list?vacantBy=2026-12-09'
    )

    expect(res.status).toBe(200)
    expect(getList).toHaveBeenCalledWith('2026-12-09')
    // Swedish order puts Ä before Ö, after Z; numeric puts 8 before 76.
    expect(res.body.content).toEqual([
      space('312-001-00-0004', 'Anundsgatan 4'),
      space('306-001-00-0002', 'Stångjärnsgatan 8'),
      space('104-071-99-0082'),
      space('211-901-00-0005'),
      space('406-932-00-0003', 'Ängsgärdsgatan 2'),
      space('110-701-00-0001', 'Östra Ringvägen 1'),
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
