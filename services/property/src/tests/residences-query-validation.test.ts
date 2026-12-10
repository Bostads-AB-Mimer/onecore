jest.mock('../adapters/db', () => ({ prisma: {} }))

import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'

import { routes } from '../routes/residences'

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(router.routes())

describe('GET /residences query validation', () => {
  it('returns 400 with our own text when buildingCode is missing', async () => {
    // Act
    const res = await request(app.callback()).get('/residences')

    // Assert
    expect(res.status).toBe(400)
    expect(res.body.data).toEqual([
      {
        message: 'buildingCode query parameter is required',
        path: ['buildingCode'],
      },
    ])
  })
})
