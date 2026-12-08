import axios from 'axios'
jest.mock('@onecore/utilities', () => {
  return {
    logger: { info: () => {}, warn: () => {}, error: () => {} },
    loggedAxios: axios,
    axiosTypes: axios,
    // service-auth.ts compares response headers against these.
    SERVICE_AUTH_HEADER:
      jest.requireActual('@onecore/utilities').SERVICE_AUTH_HEADER,
    SERVICE_AUTH_REJECTED:
      jest.requireActual('@onecore/utilities').SERVICE_AUTH_REJECTED,
    isServiceAuthExemptPath:
      jest.requireActual('@onecore/utilities').isServiceAuthExemptPath,
    generateRouteMetadata: jest.fn(() => ({})),
  }
})

// Token must be configured so the auth check is enforced in tests.
jest.mock('../../../common/config', () => ({
  __esModule: true,
  default: {
    infobip: { webhookToken: 'sms-token' },
    communicationService: { url: 'http://localhost:5040' },
  },
}))

import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'

import { routes } from '../infobip-sms-webhook'
// Spy on the source module (see note in index.test.ts re: the barrel's getter).
import * as deliveryReports from '../../../adapters/communication-adapter/delivery-reports'
import config from '../../../common/config'

// Same object reference the route reads — mutate it to toggle config per-test.
const mockConfig = config as unknown as { infobip: { webhookToken: string } }

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(bodyParser())
app.use(router.routes())

const report = {
  results: [{ messageId: 'abc-123', status: { groupName: 'DELIVERED' } }],
}

describe('POST /webhooks/infobip-sms (SMS token auth)', () => {
  beforeEach(() => {
    jest.restoreAllMocks()
  })

  it('forwards with a valid token and returns 200', async () => {
    const forwardSpy = jest
      .spyOn(deliveryReports, 'forwardDeliveryReport')
      .mockResolvedValue({ ok: true, data: undefined })

    const res = await request(app.callback())
      .post('/webhooks/infobip-sms?token=sms-token')
      .send(report)

    expect(res.status).toBe(200)
    expect(forwardSpy).toHaveBeenCalledWith(report)
  })

  it('rejects a missing token with 401 (no forward)', async () => {
    const forwardSpy = jest.spyOn(deliveryReports, 'forwardDeliveryReport')

    const res = await request(app.callback())
      .post('/webhooks/infobip-sms')
      .send(report)

    expect(res.status).toBe(401)
    expect(forwardSpy).not.toHaveBeenCalled()
  })

  it('rejects a wrong token with 401 (no forward)', async () => {
    const forwardSpy = jest.spyOn(deliveryReports, 'forwardDeliveryReport')

    const res = await request(app.callback())
      .post('/webhooks/infobip-sms?token=wrong-token')
      .send(report)

    expect(res.status).toBe(401)
    expect(forwardSpy).not.toHaveBeenCalled()
  })

  it('maps an adapter failure to its status code', async () => {
    jest
      .spyOn(deliveryReports, 'forwardDeliveryReport')
      .mockResolvedValue({ ok: false, err: 'error', statusCode: 502 })

    const res = await request(app.callback())
      .post('/webhooks/infobip-sms?token=sms-token')
      .send(report)

    expect(res.status).toBe(502)
  })
})

describe('POST /webhooks/infobip-sms (token unconfigured, fails closed)', () => {
  beforeEach(() => {
    jest.restoreAllMocks()
    mockConfig.infobip.webhookToken = ''
  })

  afterEach(() => {
    mockConfig.infobip.webhookToken = 'sms-token'
  })

  it('rejects with 401 even when the request carries a token (no forward)', async () => {
    const forwardSpy = jest.spyOn(deliveryReports, 'forwardDeliveryReport')

    const res = await request(app.callback())
      .post('/webhooks/infobip-sms?token=anything')
      .send(report)

    expect(res.status).toBe(401)
    expect(forwardSpy).not.toHaveBeenCalled()
  })

  it('rejects with 401 when no token is provided (no forward)', async () => {
    const forwardSpy = jest.spyOn(deliveryReports, 'forwardDeliveryReport')

    const res = await request(app.callback())
      .post('/webhooks/infobip-sms')
      .send(report)

    expect(res.status).toBe(401)
    expect(forwardSpy).not.toHaveBeenCalled()
  })
})
