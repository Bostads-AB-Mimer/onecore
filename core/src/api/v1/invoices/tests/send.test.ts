import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-body'
import { makeOkapiRouter } from 'koa-okapi-router'

import { requireRole } from '../../../../middlewares/keycloak-auth'
import { requiredRolesFor } from '../../../../middlewares/route-roles'
import { routes } from '../index'
import { invoiceEmailIdempotencyStore, toApiError } from '../send-invoice-email'
import * as sendInvoiceEmailModule from '../../../../services/economy-service/send-invoice-email'
import { Config } from '@/common/config'

jest.mock('../../../../services/economy-service/send-invoice-email', () => ({
  ...jest.requireActual(
    '../../../../services/economy-service/send-invoice-email'
  ),
  sendRentNoticeEmail: jest.fn(),
}))

const sendMock = sendInvoiceEmailModule.sendRentNoticeEmail as jest.Mock

const INVOICE_ID = '55123456'
const SEND_PATH = `/v1/invoices/${INVOICE_ID}/send`
const IDEMPOTENCY_KEY = 'tenfast-invoice-evt-1'

type TestUser = {
  name: string
  preferred_username: string
  realm_access: { roles: string[] }
}

const TENFAST_USER: TestUser = {
  name: 'Tenfast Integration',
  preferred_username: 'tenfast-service',
  realm_access: {
    roles: ['tenant-notifications:lease-termination', 'invoices:send-email'],
  },
}

let mockUser: TestUser | undefined = TENFAST_USER

const app = new Koa()
app.use(bodyParser())
app.use((ctx, next) => {
  ctx.state.user = mockUser
  return next()
})
app.use((ctx, next) =>
  requireRole(requiredRolesFor(ctx.path, ctx.method))(ctx, next)
)
const koaRouter = new KoaRouter()
const apiRouter = makeOkapiRouter(koaRouter, {
  openapi: { info: { title: 'test' } },
})
routes(apiRouter, {} as Config)
app.use(koaRouter.routes())

const post = (
  body: Record<string, unknown> = {},
  key: string | null = IDEMPOTENCY_KEY,
  path = SEND_PATH
) => {
  const req = request(app.callback()).post(path)
  return (key === null ? req : req.set('Idempotency-Key', key)).send(body)
}

describe('POST /v1/invoices/:invoiceId/send', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    invoiceEmailIdempotencyStore.clear()
    mockUser = TENFAST_USER
    sendMock.mockResolvedValue({ ok: true })
  })

  it('emails the invoice to the given tenant', async () => {
    const res = await post({ contactCode: 'P123456' })

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual({ sent: true })
    expect(sendMock).toHaveBeenCalledWith(INVOICE_ID, 'P123456')
  })

  it('emails the first tenant when no contactCode is given', async () => {
    const res = await post()

    expect(res.status).toBe(200)
    expect(sendMock).toHaveBeenCalledWith(INVOICE_ID, undefined)
  })

  it('ignores invoiceType: an integration only sends rent notices', async () => {
    await post({ invoiceType: 'Other' })

    expect(sendMock).toHaveBeenCalledWith(INVOICE_ID, undefined)
  })

  it('returns 400 when Idempotency-Key is missing', async () => {
    const res = await post({}, null)

    expect(res.status).toBe(400)
    expect(res.body.error).toBe('missing-idempotency-key')
    expect(sendMock).not.toHaveBeenCalled()
  })

  it.each([
    ['a path traversal', '..%2F..%2Fx'],
    ['an encoded slash after digits', '55123456%2Fpdf'],
    ['letters', '55123456a'],
    ['a query-like suffix', '55123456%3Fx=1'],
  ])('returns 400 for an invoiceId with %s', async (_name, invoiceId) => {
    const res = await post(
      {},
      IDEMPOTENCY_KEY,
      `/v1/invoices/${invoiceId}/send`
    )

    expect(res.status).toBe(400)
    expect(res.body.error).toBe('invalid-request')
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('returns 400 for an invalid body', async () => {
    const res = await post({ contactCode: '  ' })

    expect(res.status).toBe(400)
    expect(res.body.error).toBe('invalid-request')
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('does not send again when the same Idempotency-Key is retried', async () => {
    await post({ contactCode: 'P123456' })
    const res = await post({ contactCode: 'P123456' })

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual({ sent: true })
    expect(sendMock).toHaveBeenCalledTimes(1)
  })

  it('treats a contactCode that differs only in case as the same request', async () => {
    await post({ contactCode: 'P123456' })
    const res = await post({ contactCode: 'p123456' })

    expect(res.status).toBe(200)
    expect(sendMock).toHaveBeenCalledTimes(1)
  })

  it('returns 409 when the key is reused for another recipient', async () => {
    await post({ contactCode: 'P123456' })
    const res = await post({ contactCode: 'P654321' })

    expect(res.status).toBe(409)
    expect(res.body.error).toBe('idempotency-conflict')
    expect(sendMock).toHaveBeenCalledTimes(1)
  })

  it('returns 409 when the key is reused for another invoice', async () => {
    await post()
    const res = await post({}, IDEMPOTENCY_KEY, '/v1/invoices/55999999/send')

    expect(res.status).toBe(409)
    expect(res.body.error).toBe('idempotency-conflict')
  })

  it('returns 409 request-in-progress while the first request runs', async () => {
    let finish: (value: { ok: true }) => void = () => {}
    let markStarted: () => void = () => {}
    const started = new Promise<void>((resolve) => {
      markStarted = resolve
    })
    sendMock.mockImplementationOnce(() => {
      markStarted()
      return new Promise((resolve) => {
        finish = resolve
      })
    })

    // supertest sends only once awaited; .then() fires the first request now.
    const first = post().then((res) => res)
    // The send starts only after the first request has claimed the key.
    await started
    const second = await post()
    finish({ ok: true })

    expect(second.status).toBe(409)
    expect(second.body.error).toBe('request-in-progress')
    expect((await first).status).toBe(200)
  })

  it('lets the same key be retried after a failed lookup', async () => {
    sendMock.mockResolvedValueOnce({ ok: false, err: 'contact-unknown' })

    const failed = await post()
    const retried = await post()

    expect(failed.status).toBe(502)
    expect(failed.body.error).toBe('lookup-failed')
    expect(retried.status).toBe(200)
    expect(sendMock).toHaveBeenCalledTimes(2)
  })

  it('keeps the key after send-failed: a retry does not send again', async () => {
    sendMock.mockResolvedValueOnce({ ok: false, err: 'send-failed' })

    const failed = await post()
    const retried = await post()

    expect(failed.status).toBe(502)
    expect(failed.body.error).toBe('send-failed')
    expect(retried.status).toBe(409)
    expect(retried.body.error).toBe('outcome-unknown')
    expect(sendMock).toHaveBeenCalledTimes(1)
  })

  it('sends again after send-failed when given a new key', async () => {
    sendMock.mockResolvedValueOnce({ ok: false, err: 'send-failed' })

    await post()
    const resent = await post({}, 'tenfast-invoice-evt-2')

    expect(resent.status).toBe(200)
    expect(sendMock).toHaveBeenCalledTimes(2)
  })

  it('answers 502 lookup-failed and releases the key when a lookup throws', async () => {
    sendMock.mockRejectedValueOnce(new Error('boom'))

    const failed = await post()

    expect(failed.status).toBe(502)
    expect(failed.body.error).toBe('lookup-failed')
    expect((await post()).status).toBe(200)
  })

  it.each([
    ['invoice-not-found', 404, 'invoice-not-found'],
    ['pdf-not-found', 404, 'pdf-not-found'],
    ['contact-not-on-lease', 422, 'no-recipient'],
    ['protected-identity', 422, 'no-recipient'],
    ['no-email', 422, 'no-email'],
    ['missing-expiration-date', 422, 'missing-due-date'],
    ['invoice-unknown', 502, 'lookup-failed'],
    ['contact-unknown', 502, 'lookup-failed'],
  ])('maps %s to %i %s', async (failure, status, error) => {
    sendMock.mockResolvedValueOnce({ ok: false, err: failure })

    const res = await post()

    expect(res.status).toBe(status)
    expect(res.body.error).toBe(error)
  })

  it('allows api-access without the invoice role', async () => {
    mockUser = { ...TENFAST_USER, realm_access: { roles: ['api-access'] } }

    expect((await post()).status).toBe(200)
  })

  it('returns 403 without api-access or the invoice role', async () => {
    mockUser = {
      ...TENFAST_USER,
      realm_access: { roles: ['tenant-notifications:lease-termination'] },
    }

    const res = await post()

    expect(res.status).toBe(403)
    expect(sendMock).not.toHaveBeenCalled()
  })
})

describe('toApiError', () => {
  it('maps upstream failures to 502', () => {
    expect(toApiError('send-failed')).toEqual({
      status: 502,
      error: 'send-failed',
    })
    expect(toApiError('pdf-unknown')).toEqual({
      status: 502,
      error: 'lookup-failed',
    })
  })
})
