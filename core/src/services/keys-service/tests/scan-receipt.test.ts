import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

import config from '../../../common/config'
import * as serviceToken from '../../auth-service/service-token'
import { routes } from '../scan-receipt'

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(router.routes())

const scanUrl = `${config.keysService.url}/scan-receipt`
const mockServer = setupServer()

beforeAll(() => mockServer.listen())
afterEach(() => {
  mockServer.resetHandlers()
  jest.restoreAllMocks()
})
afterAll(() => mockServer.close())

describe('PUT /scan-receipt/:filename', () => {
  it('attaches the service token, and turns a service-auth 401 into 502', async () => {
    jest.spyOn(serviceToken, 'getServiceToken').mockResolvedValue('svc-token')
    const handleRejection = jest.spyOn(
      serviceToken,
      'handleServiceAuthRejection'
    )
    let authorization: string | null = null
    mockServer.use(
      http.post(scanUrl, ({ request }) => {
        authorization = request.headers.get('Authorization')
        return HttpResponse.json(
          { error: 'unauthorized', reason: 'invalid-token' },
          { status: 401, headers: { 'x-onecore-service-auth': 'rejected' } }
        )
      })
    )

    const res = await request(app.callback())
      .put('/scan-receipt/scan.pdf')
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('not really a pdf'))

    expect(res.status).toBe(502)
    expect(authorization).toBe('Bearer svc-token')
    expect(handleRejection).toHaveBeenCalledWith(
      'svc-token',
      expect.objectContaining({ status: 401 })
    )
  })
})
