import nock from 'nock'

import * as adapter from '@src/services/common/adapters/xledger-adapter'
import config from '@src/common/config'
import { schemas } from '@onecore/types'
import { logger } from '@onecore/utilities'

afterEach(() => {
  nock.abortPendingRequests()
  nock.cleanAll()
  adapter.resetXledgerCreditBreaker()
  adapter.clearXledgerCustomerDbIdCache()
})

const { origin, pathname } = new URL(config.xledger.url)

// Fakes only Date; nock and axios still need real timers.
const fakeDateOnly = () =>
  jest.useFakeTimers({
    doNotFake: [
      'nextTick',
      'setImmediate',
      'clearImmediate',
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'queueMicrotask',
    ],
  })

const rateLimitBody = {
  errors: [
    { code: 'BAD_REQUEST.BURST_RATE_LIMIT_REACHED', message: 'Rate limited' },
  ],
}
const matchIdBody = {
  data: { arTransactions: { edges: [{ node: { matchId: 1 } }] } },
}

describe('makeXledgerRequest rate limiting', () => {
  const defaultPolicy = { ...adapter.xledgerRequestPolicy }

  beforeEach(() => {
    adapter.setXledgerRequestPolicy({ baseDelayMs: 1, maxDelayMs: 5 })
  })

  afterEach(() => {
    adapter.setXledgerRequestPolicy(defaultPolicy)
  })

  it('retries after a burst rate limit and succeeds', async () => {
    nock(origin).post(pathname).reply(200, rateLimitBody)
    nock(origin).post(pathname).reply(200, rateLimitBody)
    nock(origin).post(pathname).reply(200, matchIdBody)

    await expect(adapter.getInvoiceMatchId('1')).resolves.toEqual(1)
    expect(nock.isDone()).toBe(true)
  })

  it('gives up after maxAttempts instead of retrying forever', async () => {
    adapter.setXledgerRequestPolicy({ maxAttempts: 3 })
    const scope = nock(origin).post(pathname).times(3).reply(200, rateLimitBody)
    const extra = nock(origin).post(pathname).reply(200, matchIdBody)

    await expect(adapter.getInvoiceMatchId('1')).rejects.toThrow(
      /rate limit.*3 attempts/i
    )
    expect(scope.isDone()).toBe(true)
    expect(extra.isDone()).toBe(false)
  })

  it('waits with exponential backoff and jitter between attempts', () => {
    adapter.setXledgerRequestPolicy({ baseDelayMs: 1000, maxDelayMs: 10_000 })

    expect(adapter.retryDelayMs(1, () => 0)).toBe(500)
    expect(adapter.retryDelayMs(2, () => 0)).toBe(1000)
    expect(adapter.retryDelayMs(3, () => 0)).toBe(2000)
    expect(adapter.retryDelayMs(1, () => 0.5)).toBe(1000)
    expect(adapter.retryDelayMs(1, () => 0.999)).toBeLessThan(1500)
    expect(adapter.retryDelayMs(10, () => 0.999)).toBeLessThan(15_000)
    expect(adapter.retryDelayMs(10, () => 0.5)).toBe(10_000)
  })

  it('releases its slot while sleeping between retries', async () => {
    adapter.setXledgerRequestPolicy({
      maxConcurrency: 1,
      baseDelayMs: 100,
      maxDelayMs: 100,
    })
    nock(origin).post(pathname).reply(200, rateLimitBody)
    nock(origin).post(pathname).times(2).reply(200, matchIdBody)

    const rateLimited = adapter.getInvoiceMatchId('1')
    const started = Date.now()
    const normal = adapter.getInvoiceMatchId('2')

    await expect(normal).resolves.toEqual(1)
    expect(Date.now() - started).toBeLessThan(50)
    await expect(rateLimited).resolves.toEqual(1)
  })

  it('never has more than maxConcurrency requests in flight', async () => {
    adapter.setXledgerRequestPolicy({ maxConcurrency: 2 })
    let inFlight = 0
    let peak = 0

    nock(origin)
      .post(pathname)
      .times(6)
      .reply(async () => {
        inFlight++
        peak = Math.max(peak, inFlight)
        await new Promise((r) => setTimeout(r, 10))
        inFlight--
        return [200, matchIdBody]
      })

    await Promise.all(
      Array.from({ length: 6 }, () => adapter.getInvoiceMatchId('1'))
    )

    expect(peak).toBe(2)
  })

  it('times out and does not retry a slow request', async () => {
    adapter.setXledgerRequestPolicy({ timeoutMs: 20 })
    const slow = nock(origin).post(pathname).delay(200).reply(200, matchIdBody)
    const extra = nock(origin).post(pathname).reply(200, matchIdBody)

    await expect(adapter.getInvoiceMatchId('1')).rejects.toThrow(/timeout/i)
    expect(slow.isDone()).toBe(true)
    expect(extra.isDone()).toBe(false)
  })
})

describe('makeXledgerRequest when Xledger is unavailable', () => {
  const defaultPolicy = { ...adapter.xledgerRequestPolicy }

  beforeEach(() => {
    adapter.setXledgerRequestPolicy({
      baseDelayMs: 1,
      maxDelayMs: 5,
      unavailableMaxAttempts: 3,
    })
  })

  afterEach(() => {
    adapter.setXledgerRequestPolicy(defaultPolicy)
  })

  it('retries after a 503 and succeeds', async () => {
    nock(origin).post(pathname).reply(503)
    nock(origin).post(pathname).reply(200, matchIdBody)

    await expect(adapter.getInvoiceMatchId('1')).resolves.toEqual(1)
    expect(nock.isDone()).toBe(true)
  })

  it('gives up after unavailableMaxAttempts with XledgerUnavailableError', async () => {
    const scope = nock(origin).post(pathname).times(3).reply(503)
    const extra = nock(origin).post(pathname).reply(200, matchIdBody)

    const result = adapter.getInvoiceMatchId('1')

    await expect(result).rejects.toBeInstanceOf(adapter.XledgerUnavailableError)
    await expect(result).rejects.toMatchObject({ status: 503 })
    expect(scope.isDone()).toBe(true)
    expect(extra.isDone()).toBe(false)
  })

  it('retries a read after a 502', async () => {
    nock(origin).post(pathname).reply(502)
    nock(origin).post(pathname).reply(200, matchIdBody)

    await expect(adapter.getInvoiceMatchId('1')).resolves.toEqual(1)
  })

  it('does not retry a 504, since it may mean a slow query', async () => {
    nock(origin).post(pathname).reply(504)
    const extra = nock(origin).post(pathname).reply(200, matchIdBody)

    const result = adapter.getInvoiceMatchId('1')

    await expect(result).rejects.not.toBeInstanceOf(
      adapter.XledgerUnavailableError
    )
    await expect(result).rejects.toThrow(/status code 504/)
    expect(extra.isDone()).toBe(false)
  })

  it.each(['ECONNREFUSED', 'ECONNRESET'])(
    'retries a read after %s',
    async (code) => {
      nock(origin).post(pathname).replyWithError({ code })
      nock(origin).post(pathname).reply(200, matchIdBody)

      await expect(adapter.getInvoiceMatchId('1')).resolves.toEqual(1)
    }
  )

  it('rethrows other errors unchanged', async () => {
    nock(origin).post(pathname).reply(400)
    const extra = nock(origin).post(pathname).reply(200, matchIdBody)

    const result = adapter.getInvoiceMatchId('1')

    await expect(result).rejects.not.toBeInstanceOf(
      adapter.XledgerUnavailableError
    )
    await expect(result).rejects.toThrow(/status code 400/)
    expect(extra.isDone()).toBe(false)
  })
})

describe('makeXledgerRequest when Xledger API credits are exhausted', () => {
  const now = new Date('2026-12-16T09:00:00Z')
  const insufficientCreditsBody = (message: string) => ({
    errors: [{ code: 'BAD_REQUEST.INSUFFICIENT_CREDITS', message }],
  })
  const creditsMessage =
    'Insufficient credits. Your credits will reset at 2026-12-16T09:37:16Z. See https://www.xledger.net/f/api-tokens/plan for more information.'

  const defaultPolicy = { ...adapter.xledgerRequestPolicy }

  beforeEach(() => {
    fakeDateOnly()
    jest.setSystemTime(now)
  })

  afterEach(() => {
    jest.useRealTimers()
    jest.restoreAllMocks()
    adapter.setXledgerRequestPolicy(defaultPolicy)
  })

  it('throws XledgerInsufficientCreditsError and skips Xledger for at most a minute', async () => {
    // Arrange
    nock(origin)
      .post(pathname)
      .reply(200, insufficientCreditsBody(creditsMessage))
    const extra = nock(origin).post(pathname).reply(200, matchIdBody)

    // Act
    const first = adapter.getInvoiceMatchId('1')
    await expect(first).rejects.toBeInstanceOf(
      adapter.XledgerInsufficientCreditsError
    )
    jest.setSystemTime(new Date('2026-12-16T09:00:59Z'))
    const second = adapter.getInvoiceMatchId('2')

    // Assert
    await expect(first).rejects.toMatchObject({
      resetAt: new Date('2026-12-16T09:01:00Z'),
    })
    await expect(second).rejects.toMatchObject({
      name: 'XledgerInsufficientCreditsError',
      resetAt: new Date('2026-12-16T09:01:00Z'),
    })
    expect(extra.isDone()).toBe(false)
  })

  it('calls Xledger again after a minute even when the reset time is later', async () => {
    // Arrange
    nock(origin)
      .post(pathname)
      .reply(
        200,
        insufficientCreditsBody(
          'Insufficient credits. Your credits will reset at 2026-12-16T09:40:00Z.'
        )
      )
    const probe = nock(origin).post(pathname).reply(200, matchIdBody)
    await expect(adapter.getInvoiceMatchId('1')).rejects.toBeInstanceOf(
      adapter.XledgerInsufficientCreditsError
    )

    // Act
    jest.setSystemTime(new Date('2026-12-16T09:01:01Z'))
    const result = adapter.getInvoiceMatchId('1')

    // Assert
    await expect(result).resolves.toEqual(1)
    expect(probe.isDone()).toBe(true)
  })

  it('calls Xledger again once the reset time has passed', async () => {
    // Arrange
    nock(origin)
      .post(pathname)
      .reply(200, insufficientCreditsBody(creditsMessage))
    nock(origin).post(pathname).reply(200, matchIdBody)
    await expect(adapter.getInvoiceMatchId('1')).rejects.toBeInstanceOf(
      adapter.XledgerInsufficientCreditsError
    )

    // Act
    jest.setSystemTime(new Date('2026-12-16T09:37:16Z'))
    const result = adapter.getInvoiceMatchId('1')

    // Assert
    await expect(result).resolves.toEqual(1)
    expect(nock.isDone()).toBe(true)
  })

  // Trips the breaker at 09:00:00, so it holds until 09:01:00.
  const tripBreaker = async () => {
    nock(origin)
      .post(pathname)
      .reply(200, insufficientCreditsBody(creditsMessage))
    await expect(adapter.getInvoiceMatchId('1')).rejects.toBeInstanceOf(
      adapter.XledgerInsufficientCreditsError
    )
  }

  it('sends one probe after the hold and fails the other requests fast until it answers', async () => {
    // Arrange
    adapter.setXledgerRequestPolicy({ maxConcurrency: 2 })
    await tripBreaker()
    const probe = nock(origin).post(pathname).delay(20).reply(200, matchIdBody)
    const extra = nock(origin).post(pathname).reply(200, matchIdBody)
    jest.setSystemTime(new Date('2026-12-16T09:01:00Z'))

    // Act
    const [probed, waiting] = await Promise.allSettled([
      adapter.getInvoiceMatchId('1'),
      adapter.getInvoiceMatchId('2'),
    ])

    // Assert
    expect(probed).toEqual({ status: 'fulfilled', value: 1 })
    expect(waiting).toMatchObject({
      status: 'rejected',
      reason: { name: 'XledgerInsufficientCreditsError' },
    })
    expect(probe.isDone()).toBe(true)
    expect(extra.isDone()).toBe(false)
  })

  it('sends a new probe after the next hold when a probe finds the credits still exhausted', async () => {
    // Arrange
    await tripBreaker()
    nock(origin)
      .post(pathname)
      .reply(200, insufficientCreditsBody(creditsMessage))
    const nextProbe = nock(origin).post(pathname).reply(200, matchIdBody)
    jest.setSystemTime(new Date('2026-12-16T09:01:00Z'))
    await expect(adapter.getInvoiceMatchId('1')).rejects.toMatchObject({
      resetAt: new Date('2026-12-16T09:02:00Z'),
    })

    // Act
    jest.setSystemTime(new Date('2026-12-16T09:02:00Z'))
    const result = adapter.getInvoiceMatchId('2')

    // Assert
    await expect(result).resolves.toEqual(1)
    expect(nextProbe.isDone()).toBe(true)
  })

  it('does not report the credits as back when the probe hits a burst limit, and probes again on the retry', async () => {
    // Arrange
    adapter.setXledgerRequestPolicy({ baseDelayMs: 1, maxDelayMs: 5 })
    // logger is mocked for the whole run, so drop calls from earlier tests.
    const infoLog = jest.spyOn(logger, 'info')
    await tripBreaker()
    nock(origin).post(pathname).reply(200, rateLimitBody)
    nock(origin)
      .post(pathname)
      .reply(200, insufficientCreditsBody(creditsMessage))
    jest.setSystemTime(new Date('2026-12-16T09:01:00Z'))
    infoLog.mockClear()

    // Act
    const result = adapter.getInvoiceMatchId('1')

    // Assert
    await expect(result).rejects.toBeInstanceOf(
      adapter.XledgerInsufficientCreditsError
    )
    expect(nock.isDone()).toBe(true)
    expect(
      infoLog.mock.calls.filter(
        ([, message]) => message === 'Xledger API credits available again'
      )
    ).toHaveLength(0)
  })

  it('logs once that the credits are available again when the probe succeeds', async () => {
    // Arrange
    // logger is mocked for the whole run, so drop calls from earlier tests.
    const infoLog = jest.spyOn(logger, 'info')
    await tripBreaker()
    nock(origin).post(pathname).times(2).reply(200, matchIdBody)
    jest.setSystemTime(new Date('2026-12-16T09:01:00Z'))
    infoLog.mockClear()

    // Act
    await adapter.getInvoiceMatchId('1')
    await adapter.getInvoiceMatchId('2')

    // Assert
    expect(
      infoLog.mock.calls.filter(
        ([, message]) => message === 'Xledger API credits available again'
      )
    ).toHaveLength(1)
  })

  it('holds for a minute when the reset time cannot be read', async () => {
    // Arrange
    jest.setSystemTime(new Date('2026-12-16T09:12:34Z'))
    nock(origin)
      .post(pathname)
      .reply(200, insufficientCreditsBody('Insufficient credits.'))

    // Act
    const result = adapter.getInvoiceMatchId('1')

    // Assert
    await expect(result).rejects.toMatchObject({
      resetAt: new Date('2026-12-16T09:13:34Z'),
    })
  })

  it('holds for a minute when the reset time has already passed', async () => {
    // Arrange
    jest.setSystemTime(new Date('2026-12-16T09:40:00Z'))
    nock(origin)
      .post(pathname)
      .reply(200, insufficientCreditsBody(creditsMessage))

    // Act
    const result = adapter.getInvoiceMatchId('1')

    // Assert
    await expect(result).rejects.toMatchObject({
      resetAt: new Date('2026-12-16T09:41:00Z'),
    })
  })

  it('holds for a minute when the reset time is more than an hour ahead', async () => {
    // Arrange
    nock(origin)
      .post(pathname)
      .reply(
        200,
        insufficientCreditsBody(
          'Insufficient credits. Your credits will reset at 2026-12-16T10:00:30Z.'
        )
      )

    // Act
    const result = adapter.getInvoiceMatchId('1')

    // Assert
    await expect(result).rejects.toMatchObject({
      resetAt: new Date('2026-12-16T09:01:00Z'),
    })
  })

  it('keeps the later reset time and logs once when requests in flight trip it together', async () => {
    // Arrange
    adapter.setXledgerRequestPolicy({ maxConcurrency: 2 })
    // logger is mocked for the whole run, so drop calls from earlier tests.
    const errorLog = jest.spyOn(logger, 'error')
    errorLog.mockClear()
    nock(origin)
      .post(pathname)
      .reply(200, insufficientCreditsBody(creditsMessage))
    nock(origin)
      .post(pathname)
      .delay(20)
      .reply(
        200,
        insufficientCreditsBody(
          'Insufficient credits. Your credits will reset at 2026-12-16T09:00:30Z.'
        )
      )

    // Act
    await Promise.allSettled([
      adapter.getInvoiceMatchId('1'),
      adapter.getInvoiceMatchId('2'),
    ])
    const next = adapter.getInvoiceMatchId('3')

    // Assert
    await expect(next).rejects.toMatchObject({
      resetAt: new Date('2026-12-16T09:01:00Z'),
    })
    expect(
      errorLog.mock.calls.filter(
        ([, message]) =>
          typeof message === 'string' &&
          message.startsWith('Xledger API credits exhausted')
      )
    ).toHaveLength(1)
  })

  it('also skips writes while the credits are exhausted', async () => {
    // Arrange
    nock(origin)
      .post(pathname)
      .reply(200, insufficientCreditsBody(creditsMessage))
    const mutation = nock(origin).post(pathname).reply(200, {})
    await expect(adapter.getInvoiceMatchId('1')).rejects.toBeInstanceOf(
      adapter.XledgerInsufficientCreditsError
    )

    // Act
    const result = await adapter.submitMiscellaneousInvoice({
      reference: '12345',
      invoiceDate: new Date('2026-12-16'),
      contactCode: 'P123456',
      tenantName: 'Test Tenant',
      leaseId: '123-456-78-9012/01',
      costCentre: 'KC01',
      propertyCode: '123',
      invoiceRows: [],
    })

    // Assert
    expect(result).toEqual({ ok: false, err: 'unknown' })
    expect(mutation.isDone()).toBe(false)
  })

  it('does not trip on other error codes, even with the same message', async () => {
    // Arrange
    nock(origin)
      .post(pathname)
      .reply(200, {
        errors: [
          { code: 'BAD_REQUEST.SOMETHING_ELSE', message: creditsMessage },
        ],
      })
    const next = nock(origin).post(pathname).reply(200, matchIdBody)

    // Act
    const first = adapter.getInvoiceMatchId('1')

    // Assert
    await expect(first).rejects.not.toBeInstanceOf(
      adapter.XledgerInsufficientCreditsError
    )
    await expect(adapter.getInvoiceMatchId('1')).resolves.toEqual(1)
    expect(next.isDone()).toBe(true)
  })
})

describe('customer dbId lookup cache', () => {
  const customerBody = {
    data: { customers: { edges: [{ node: { dbId: 1234 } }] } },
  }
  const noInvoicesBody = { data: { arTransactions: { edges: [] } } }

  afterEach(() => {
    jest.useRealTimers()
  })

  it('looks up a found customer only once', async () => {
    // Arrange
    const customerLookup = nock(origin)
      .post(pathname, (body: { query: string }) =>
        body.query.includes('customers (first: 1')
      )
      .times(2)
      .reply(200, customerBody)
    nock(origin).post(pathname).times(2).reply(200, noInvoicesBody)

    // Act
    await adapter.getInvoicesByContactCode('P12345')
    const result = await adapter.getInvoicesByContactCode('P12345')

    // Assert
    expect(result).toEqual([])
    expect(customerLookup.pendingMocks()).toHaveLength(1)
  })

  it('keeps a found customer for 24 hours and then looks it up again', async () => {
    // Arrange
    fakeDateOnly()
    jest.setSystemTime(new Date('2026-12-16T09:00:00Z'))
    const customerLookup = nock(origin)
      .post(pathname, (body: { query: string }) =>
        body.query.includes('customers (first: 1')
      )
      .times(2)
      .reply(200, customerBody)
    nock(origin).post(pathname).times(3).reply(200, noInvoicesBody)
    await adapter.getInvoicesByContactCode('P12345')

    // Act
    jest.setSystemTime(new Date('2026-12-17T08:59:59.999Z'))
    await adapter.getInvoicesByContactCode('P12345')
    const lookupsLeftBeforeExpiry = customerLookup.pendingMocks().length
    jest.setSystemTime(new Date('2026-12-17T09:00:00.001Z'))
    await adapter.getInvoicesByContactCode('P12345')

    // Assert
    expect(lookupsLeftBeforeExpiry).toBe(1)
    expect(customerLookup.isDone()).toBe(true)
  })

  it('looks up a missing customer again on the next call', async () => {
    // Arrange
    nock(origin)
      .post(pathname)
      .reply(200, { data: { customers: { edges: [] } } })
    const secondLookup = nock(origin).post(pathname).reply(200, customerBody)
    nock(origin).post(pathname).reply(200, noInvoicesBody)

    // Act
    const first = await adapter.getInvoicesByContactCode('P12345')
    const second = await adapter.getInvoicesByContactCode('P12345')

    // Assert
    expect(first).toBeNull()
    expect(second).toEqual([])
    expect(secondLookup.isDone()).toBe(true)
  })
})

type CustomerCodesBody = {
  variables: { filter: { code_in: string[] }; after?: string }
}

describe('getExistingCustomerCodes', () => {
  const defaultPolicy = { ...adapter.xledgerRequestPolicy }

  beforeEach(() => {
    adapter.setXledgerRequestPolicy({ baseDelayMs: 1, maxDelayMs: 5 })
  })

  afterEach(() => {
    adapter.setXledgerRequestPolicy(defaultPolicy)
  })

  const customersReply = (codes: string[], hasNextPage = false) => ({
    data: {
      customers: {
        edges: codes.map((code) => ({ cursor: `c-${code}`, node: { code } })),
        pageInfo: { hasNextPage },
      },
    },
  })

  it('sends codes in chunks of 100 and returns the codes Xledger knows', async () => {
    const requests: string[][] = []
    nock(origin)
      .post(pathname, (body: CustomerCodesBody) => {
        requests.push(body.variables.filter.code_in)
        return true
      })
      .times(2)
      .reply(200, (_uri, body) => {
        const known = (body as CustomerCodesBody).variables.filter.code_in
        return customersReply(known.filter((c) => c === 'P1' || c === 'P150'))
      })
    const codes = Array.from({ length: 150 }, (_, i) => `P${i + 1}`)

    const result = await adapter.getExistingCustomerCodes(codes)

    expect(requests.map((r) => r.length)).toEqual([100, 50])
    expect(requests.flat()).toEqual(codes)
    expect([...result].sort()).toEqual(['P1', 'P150'])
  })

  it('follows the cursor when Xledger has more pages', async () => {
    const afters: (string | undefined)[] = []
    nock(origin)
      .post(pathname, (body: CustomerCodesBody) => {
        afters.push(body.variables.after)
        return true
      })
      .reply(200, customersReply(['P1'], true))
    nock(origin)
      .post(pathname, (body: CustomerCodesBody) => {
        afters.push(body.variables.after)
        return true
      })
      .reply(200, customersReply(['P2'], false))

    const result = await adapter.getExistingCustomerCodes(['P1', 'P2'])

    expect(afters).toEqual([undefined, 'c-P1'])
    expect(result).toEqual(['P1', 'P2'])
  })

  it('returns [] without calling Xledger when given no codes', async () => {
    const scope = nock(origin).post(pathname).reply(200, customersReply([]))

    await expect(adapter.getExistingCustomerCodes([])).resolves.toEqual([])
    expect(scope.isDone()).toBe(false)
  })

  it('rejects when Xledger answers with an error that is not a rate limit', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        errors: [{ code: 'BAD_REQUEST.SOMETHING_ELSE', message: 'Nope' }],
      })

    await expect(adapter.getExistingCustomerCodes(['P1'])).rejects.toThrow()
  })

  it.each([
    'BAD_REQUEST.BURST_LIMIT_REACHED',
    'BAD_REQUEST.CONCURRENCY_LIMIT_REACHED',
  ])('retries once after %s', async (code) => {
    nock(origin)
      .post(pathname)
      .reply(200, { errors: [{ code, message: 'Rate limited' }] })
    nock(origin)
      .post(pathname)
      .reply(200, customersReply(['P1']))

    await expect(adapter.getExistingCustomerCodes(['P1'])).resolves.toEqual([
      'P1',
    ])
    expect(nock.isDone()).toBe(true)
  })
})

describe(adapter.getInvoicesByContactCode, () => {
  it('returns null when customer does not exist', async () => {
    nock(origin).post(pathname).reply(200, {
      data: null,
    })

    const result = await adapter.getInvoicesByContactCode('P12345')
    expect(result).toBeNull()
  })

  it('returns null when Xledger finds no customer with the code', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          customers: {
            edges: [],
          },
        },
      })

    const result = await adapter.getInvoicesByContactCode('P12345')
    expect(result).toBeNull()
  })

  it('returns [] when customer exists but has no invoices', async () => {
    // First POST: customers query → return a dbId
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          customers: {
            edges: [{ node: { dbId: 1234 } }],
          },
        },
      })

    // Second POST: arTransactions query → no invoices
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: [],
          },
        },
      })

    const result = await adapter.getInvoicesByContactCode('P12345')
    expect(result).toEqual([])
  })

  it('returns [] when Xledger returns null edges', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          customers: {
            edges: [{ node: { dbId: 1234 } }],
          },
        },
      })

    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: null,
          },
        },
      })

    const result = await adapter.getInvoicesByContactCode('P12345')
    expect(result).toEqual([])
  })

  it('returns invoices when customer exists and has invoices', async () => {
    // First POST: customers query → return a dbId
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          customers: {
            edges: [{ node: { dbId: 1234 } }],
          },
        },
      })

    // Second POST: arTransactions query → no invoices
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: [
              {
                node: {
                  invoiceNumber: '12345',
                  invoiceDate: '2025-01-01',
                  invoiceRemaining: 100,
                  subledger: {
                    code: 'code',
                    description: 'Test Tenant',
                  },
                  period: {
                    fromDate: '2025-01-01',
                    toDate: '2025-01-01',
                  },
                  dueDate: '2025-01-01',
                  text: null,
                  headerTransactionSourceDbId: 600,
                  amount: 100,
                },
              },
            ],
          },
        },
      })

    const result = await adapter.getInvoicesByContactCode('P12345')
    expect(result).toHaveLength(1)
    expect(() =>
      schemas.v1.InvoiceSchema.array().parse(
        result?.map((parsed) => parsed.invoice)
      )
    ).not.toThrow()
  })

  it('marks invoice as credit when payment reference is set', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          customers: {
            edges: [{ node: { dbId: 1234 } }],
          },
        },
      })

    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: [
              {
                node: {
                  invoiceNumber: '12345',
                  invoiceDate: '2025-01-01',
                  invoiceRemaining: 100,
                  subledger: {
                    code: 'code',
                  },
                  period: {
                    fromDate: '2025-01-01',
                    toDate: '2025-01-01',
                  },
                  dueDate: '2025-01-01',
                  text: null,
                  headerTransactionSourceDbId: 600,
                  amount: 100,
                  paymentReference: '123456',
                },
              },
            ],
          },
        },
      })

    const result = await adapter.getInvoicesByContactCode('P12345')
    expect(result).toEqual([
      expect.objectContaining({
        invoice: expect.objectContaining({
          credit: { originalInvoiceId: '123456' },
        }),
      }),
    ])
  })

  it('marks invoice as credit when invoice number ends with K', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          customers: {
            edges: [{ node: { dbId: 1234 } }],
          },
        },
      })

    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: [
              {
                node: {
                  invoiceNumber: '12345K',
                  invoiceDate: '2025-01-01',
                  invoiceRemaining: 100,
                  subledger: {
                    code: 'code',
                  },
                  period: {
                    fromDate: '2025-01-01',
                    toDate: '2025-01-01',
                  },
                  dueDate: '2025-01-01',
                  text: null,
                  headerTransactionSourceDbId: 600,
                  amount: 100,
                },
              },
            ],
          },
        },
      })

    const result = await adapter.getInvoicesByContactCode('P12345')
    expect(result).toEqual([
      expect.objectContaining({
        invoice: expect.objectContaining({
          credit: { originalInvoiceId: '12345' },
        }),
      }),
    ])
  })
})

type CapturedGraphQlBody = {
  query: string
  variables: {
    first: number
    filter: {
      invoiceNumber_in: string[]
      headerTransactionSourceDbId_in: number[]
    }
  }
}

describe(adapter.getInvoicesByInvoiceNumbers, () => {
  it('returns [] without calling Xledger when given no invoice numbers', async () => {
    // Act
    // No nock interceptor registered — an HTTP call would throw.
    const result = await adapter.getInvoicesByInvoiceNumbers([])

    // Assert
    expect(result).toEqual([])
  })

  // One invoice number can match several transaction rows, so `first` must
  // exceed the number of invoice numbers or Xledger silently truncates the
  // result. It must also stay small: Xledger charges API credits by the rows
  // requested, so it is sized per chunk with a floor of 10.
  it.each([
    { count: 1, expectedFirst: 10 },
    { count: 20, expectedFirst: 60 },
    { count: 50, expectedFirst: 150 },
  ])(
    'requests $expectedFirst rows for $count invoice numbers in a chunk',
    async ({ count, expectedFirst }) => {
      // Arrange
      const bodies: CapturedGraphQlBody[] = []
      nock(origin)
        .post(pathname, (body: CapturedGraphQlBody) => {
          bodies.push(body)
          return true
        })
        .reply(200, { data: { arTransactions: { edges: [] } } })
      const invoiceNumbers = Array.from({ length: count }, (_, i) => String(i))

      // Act
      await adapter.getInvoicesByInvoiceNumbers(invoiceNumbers)

      // Assert
      expect(bodies).toHaveLength(1)
      expect(bodies[0].variables.first).toBe(expectedFirst)
    }
  )

  it('sizes the last, smaller chunk by its own length', async () => {
    // Arrange
    const bodies: CapturedGraphQlBody[] = []
    nock(origin)
      .post(pathname, (body: CapturedGraphQlBody) => {
        bodies.push(body)
        return true
      })
      .times(2)
      .reply(200, { data: { arTransactions: { edges: [] } } })
    const invoiceNumbers = Array.from({ length: 60 }, (_, i) => String(i))

    // Act
    await adapter.getInvoicesByInvoiceNumbers(invoiceNumbers)

    // Assert
    expect(bodies.map((body) => body.variables.first)).toEqual([150, 30])
  })

  it('warns when a lookup fills the page for its chunk', async () => {
    // Arrange
    const warnSpy = jest
      .spyOn(logger, 'warn')
      .mockImplementation(() => undefined)
    const edge = {
      node: {
        invoiceNumber: '1',
        invoiceDate: '2025-01-01',
        invoiceRemaining: 100,
        subledger: { code: 'P12345' },
        period: { fromDate: '2025-01-01', toDate: '2025-01-01' },
        dueDate: '2025-01-01',
        text: null,
        headerTransactionSourceDbId: 600,
        amount: 100,
      },
    }
    // A single number gets a page of 10 rows.
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: { arTransactions: { edges: Array(10).fill(edge) } },
      })

    try {
      // Act
      await adapter.getInvoicesByInvoiceNumbers(['1'])

      // Assert
      expect(warnSpy).toHaveBeenCalledWith(
        { invoiceNumbers: 1, returnedRows: 10 },
        'Xledger invoice-number lookup hit the page size, results may be truncated'
      )
    } finally {
      // Restore even when the assertion fails, so later tests log normally.
      warnSpy.mockRestore()
    }
  })

  it('passes invoice numbers as GraphQL variables, not into the query document', async () => {
    // Arrange
    const bodies: CapturedGraphQlBody[] = []
    nock(origin)
      .post(pathname, (body: CapturedGraphQlBody) => {
        bodies.push(body)
        return true
      })
      .reply(200, { data: { arTransactions: { edges: [] } } })
    // The second value would break the query if it were interpolated.
    const invoiceNumbers = ['552012345678', '1" ) { x }', '12345K']

    // Act
    const result = await adapter.getInvoicesByInvoiceNumbers(invoiceNumbers)

    // Assert
    expect(result).toEqual([])
    expect(bodies[0].variables.filter.invoiceNumber_in).toEqual(invoiceNumbers)
    expect(bodies[0].query).not.toContain('552012345678')
    // Without the source filter the same invoice number also matches payment
    // and credit transaction rows.
    expect(bodies[0].variables.filter.headerTransactionSourceDbId_in).toEqual(
      expect.arrayContaining([600, 797, 3536])
    )
  })

  it('splits many invoice numbers into several requests', async () => {
    // Arrange
    const requests: string[][] = []
    nock(origin)
      .post(pathname, (body: CapturedGraphQlBody) => {
        requests.push(body.variables.filter.invoiceNumber_in)
        return true
      })
      .times(3)
      .reply(200, { data: { arTransactions: { edges: [] } } })
    const invoiceNumbers = Array.from({ length: 120 }, (_, i) => String(i))

    // Act
    await adapter.getInvoicesByInvoiceNumbers(invoiceNumbers)

    // Assert
    expect(requests.flat()).toEqual(invoiceNumbers)
    expect(requests.every((chunk) => chunk.length <= 50)).toBe(true)
  })
})

describe('Xledger invoice fields requested', () => {
  // Xledger charges API credits per field and sub-selection requested. The
  // per-page invoice lookups leave out the fields transformToInvoice never
  // reads; the bulk queries still request the full set.
  const unreadFields = [
    /\binvoiceAmount\b/,
    /\bmatchId\b/,
    /\bslTransactionType\b/,
    /\bdescription\b/,
    /\bglDimension\b/,
  ]
  const readFields = [
    'invoiceNumber',
    'invoiceRemaining',
    'dueDate',
    'amount',
    'invoiceDate',
    'text',
    'headerTransactionSourceDbId',
    'paymentReference',
    'subledger',
    'period',
    'account',
    'invoiceFile',
  ]
  const emptyInvoicesReply = { data: { arTransactions: { edges: [] } } }

  const captureQueries = (replies: object[]) => {
    const queries: string[] = []
    replies.forEach((reply) =>
      nock(origin)
        .post(pathname, (body: { query: string }) => {
          queries.push(body.query)
          return true
        })
        .reply(200, reply)
    )
    return queries
  }

  it('leaves out unread fields in the invoice lookup by contact code', async () => {
    // Arrange
    const queries = captureQueries([
      { data: { customers: { edges: [{ node: { dbId: 1234 } }] } } },
      emptyInvoicesReply,
    ])

    // Act
    await adapter.getInvoicesByContactCode('P12345')

    // Assert
    const invoiceQuery = queries[1]
    unreadFields.forEach((field) => expect(invoiceQuery).not.toMatch(field))
    readFields.forEach((field) => expect(invoiceQuery).toContain(field))
  })

  it('leaves out unread fields in the invoice lookup by invoice number', async () => {
    // Arrange
    const queries = captureQueries([emptyInvoicesReply])

    // Act
    await adapter.getInvoicesByInvoiceNumbers(['552012345678'])

    // Assert
    unreadFields.forEach((field) => expect(queries[0]).not.toMatch(field))
    readFields.forEach((field) => expect(queries[0]).toContain(field))
  })

  it('still requests the full invoice fields in getInvoices', async () => {
    // Arrange
    const queries = captureQueries([emptyInvoicesReply])

    // Act
    await adapter.getInvoices()

    // Assert
    unreadFields.forEach((field) => expect(queries[0]).toMatch(field))
  })
})

describe('Xledger query cost logging', () => {
  const rateLimit = {
    cost: 42,
    remaining: 14_000,
    resetAt: '2026-12-16T13:00:00Z',
  }
  const customerReply = (extra: object = {}) => ({
    data: { customers: { edges: [{ node: { dbId: 1234 } }] }, ...extra },
  })
  const invoiceEdge = {
    node: {
      invoiceNumber: '12345',
      invoiceDate: '2025-01-01',
      invoiceRemaining: 100,
      subledger: { code: 'P12345', description: 'Test Tenant' },
      period: { fromDate: '2025-01-01', toDate: '2025-01-01' },
      dueDate: '2025-01-01',
      text: null,
      headerTransactionSourceDbId: 600,
      amount: 100,
    },
  }
  const invoicesReply = (extra: object = {}) => ({
    data: { arTransactions: { edges: [invoiceEdge] }, ...extra },
  })

  let infoSpy: jest.SpyInstance
  let debugSpy: jest.SpyInstance

  beforeEach(() => {
    infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => undefined)
    debugSpy = jest.spyOn(logger, 'debug').mockImplementation(() => undefined)
  })

  afterEach(() => {
    infoSpy.mockRestore()
    debugSpy.mockRestore()
  })

  const costLogs = () =>
    infoSpy.mock.calls.filter(([, message]) => message === 'Xledger query cost')
  const shapeLogs = () =>
    debugSpy.mock.calls.filter(
      ([, message]) =>
        message === 'Xledger query cost: unexpected rateLimit shape'
    )

  it('asks Xledger for the rateLimit of every query in an invoice lookup by contact code', async () => {
    // Arrange
    const queries: string[] = []
    nock(origin)
      .post(pathname, (body: { query: string }) => {
        queries.push(body.query)
        return true
      })
      .reply(200, customerReply())
    nock(origin)
      .post(pathname, (body: { query: string }) => {
        queries.push(body.query)
        return true
      })
      .reply(200, invoicesReply())

    // Act
    await adapter.getInvoicesByContactCode('P12345')

    // Assert
    expect(queries).toHaveLength(2)
    queries.forEach((query) =>
      expect(query).toMatch(/rateLimit\s*{\s*cost\s+remaining\s+resetAt\s*}/)
    )
  })

  it('asks Xledger for the rateLimit in an invoice lookup by invoice number', async () => {
    // Arrange
    const queries: string[] = []
    nock(origin)
      .post(pathname, (body: { query: string }) => {
        queries.push(body.query)
        return true
      })
      .reply(200, invoicesReply())

    // Act
    await adapter.getInvoicesByInvoiceNumbers(['12345'])

    // Assert
    expect(queries[0]).toMatch(/rateLimit\s*{\s*cost\s+remaining\s+resetAt\s*}/)
  })

  it('logs the cost of each query once, with the function that sent it', async () => {
    // Arrange
    nock(origin).post(pathname).reply(200, customerReply({ rateLimit }))
    nock(origin)
      .post(pathname)
      .reply(200, invoicesReply({ rateLimit: { ...rateLimit, cost: 7 } }))

    // Act
    await adapter.getInvoicesByContactCode('P12345')

    // Assert
    expect(costLogs()).toEqual([
      [{ caller: 'getCustomerDbId', ...rateLimit }, 'Xledger query cost'],
      [
        { caller: 'getInvoicesByContactCode', ...rateLimit, cost: 7 },
        'Xledger query cost',
      ],
    ])
  })

  it('logs the cost of an invoice lookup by invoice number', async () => {
    // Arrange
    nock(origin).post(pathname).reply(200, invoicesReply({ rateLimit }))

    // Act
    await adapter.getInvoicesByInvoiceNumbers(['12345'])

    // Assert
    expect(costLogs()).toEqual([
      [
        { caller: 'getInvoicesByInvoiceNumbers', ...rateLimit },
        'Xledger query cost',
      ],
    ])
  })

  it('logs string and null values as Xledger returns them', async () => {
    // Arrange
    const stringRateLimit = { cost: '42', remaining: '14000', resetAt: null }
    nock(origin)
      .post(pathname)
      .reply(200, invoicesReply({ rateLimit: stringRateLimit }))

    // Act
    await adapter.getInvoicesByInvoiceNumbers(['12345'])

    // Assert
    expect(costLogs()).toEqual([
      [
        { caller: 'getInvoicesByInvoiceNumbers', ...stringRateLimit },
        'Xledger query cost',
      ],
    ])
    expect(shapeLogs()).toEqual([])
  })

  const expectInvoiceReturned = (result: unknown) =>
    expect(result).toEqual([
      expect.objectContaining({
        invoice: expect.objectContaining({ invoiceId: '12345' }),
      }),
    ])

  it.each([
    ['missing', {}],
    ['null', { rateLimit: null }],
  ])(
    'still returns the invoices and logs nothing when rateLimit is %s',
    async (_, extra) => {
      // Arrange
      nock(origin).post(pathname).reply(200, customerReply(extra))
      nock(origin).post(pathname).reply(200, invoicesReply(extra))

      // Act
      const result = await adapter.getInvoicesByContactCode('P12345')

      // Assert
      expectInvoiceReturned(result)
      expect(costLogs()).toEqual([])
      expect(shapeLogs()).toEqual([])
    }
  )

  it('still returns the invoices and logs a malformed rateLimit raw at debug', async () => {
    // Arrange
    const malformed = { cost: { credits: 42 } }
    nock(origin).post(pathname).reply(200, customerReply())
    nock(origin)
      .post(pathname)
      .reply(200, invoicesReply({ rateLimit: malformed }))

    // Act
    const result = await adapter.getInvoicesByContactCode('P12345')

    // Assert
    expectInvoiceReturned(result)
    expect(costLogs()).toEqual([])
    expect(shapeLogs()).toEqual([
      [
        { caller: 'getInvoicesByContactCode', rateLimit: malformed },
        'Xledger query cost: unexpected rateLimit shape',
      ],
    ])
  })
})

describe(adapter.getInvoicePaymentEvents, () => {
  it('returns null when customer does not exist', async () => {
    nock(origin).post(pathname).reply(200, {
      data: null,
    })

    const result = await adapter.getInvoicePaymentEvents('1')
    expect(result).toEqual([])
  })

  it('drops the original invoice posting and OS rows, keeps credits and payments', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: [
              {
                // Original invoice posting — must be dropped
                node: {
                  invoiceNumber: '12345',
                  amount: 100,
                  text: null,
                  paymentDate: null,
                  slTransactionType: { name: 'INVOICE' },
                  transactionHeader: {
                    postedDate: '2025-01-01',
                    transactionSource: { code: 'AR' },
                  },
                  matchId: 1,
                },
              },
              {
                // OS row — always dropped
                node: {
                  invoiceNumber: '12345',
                  amount: 100,
                  text: null,
                  paymentDate: '2025-01-01',
                  slTransactionType: null,
                  transactionHeader: {
                    postedDate: '2025-01-01',
                    transactionSource: { code: 'OS' },
                  },
                  matchId: 1,
                },
              },
              {
                // Credit memo — kept
                node: {
                  invoiceNumber: '12345K',
                  amount: -100,
                  text: null,
                  paymentDate: null,
                  slTransactionType: { name: 'CREDIT_MEMO' },
                  transactionHeader: {
                    postedDate: '2025-01-02',
                    transactionSource: { code: 'AR' },
                  },
                  matchId: 1,
                },
              },
              {
                // Bank payment — kept
                node: {
                  invoiceNumber: null,
                  amount: -100,
                  text: null,
                  paymentDate: '2025-01-03',
                  slTransactionType: { name: 'ELECTRONIC_PAYMENT' },
                  transactionHeader: {
                    postedDate: '2025-01-03',
                    transactionSource: { code: 'OCR' },
                  },
                  matchId: 1,
                },
              },
            ],
          },
        },
      })

    const result = await adapter.getInvoicePaymentEvents('1')

    expect(result).toEqual([
      expect.objectContaining({
        transactionSourceCode: 'OCR',
        invoiceId: null,
      }),
      expect.objectContaining({
        transactionSourceCode: 'AR',
        invoiceId: '12345K',
      }),
    ])
  })
})

describe(adapter.getPaymentsSince, () => {
  const makeArTransactionEdge = (overrides?: {
    sourceCode?: string
    postedDate?: string
    cursor?: string
    invoiceNumber?: string | null
    extIdentifier?: string | null
    amount?: string
  }) => {
    const sourceCode = overrides?.sourceCode ?? 'OCR'
    return {
      cursor: overrides?.cursor ?? 'cursor-1',
      node: {
        matchId: 42,
        invoiceNumber:
          overrides?.invoiceNumber !== undefined
            ? overrides.invoiceNumber
            : '55123456',
        extIdentifier:
          overrides?.extIdentifier !== undefined
            ? overrides.extIdentifier
            : '55123456',
        amount: overrides?.amount ?? '-1000.00',
        text: 'Hyra',
        paymentDate: '2026-04-01',
        lastPaymentDate: '2026-04-01',
        invoiceAmount: '1000.00',
        invoiceRemaining: '0.00',
        transactionHeader: {
          transactionNumber: 1001,
          postedDate: overrides?.postedDate ?? '2026-04-02',
          transactionSource: {
            dbId: 5205,
            code: sourceCode,
            description: 'OCR',
          },
        },
      },
    }
  }

  it('returns empty events and null cursor when no transactions exist', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: [],
            pageInfo: { hasNextPage: false },
          },
        },
      })

    const result = await adapter.getPaymentsSince('some-cursor')
    expect(result).toEqual({ events: [], lastCursor: null })
  })

  it('returns payment events and lastCursor', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: [makeArTransactionEdge({ cursor: 'cursor-42' })],
            pageInfo: { hasNextPage: false },
          },
        },
      })

    const result = await adapter.getPaymentsSince('some-cursor')

    expect(result.lastCursor).toBe('cursor-42')
    expect(result.events).toHaveLength(1)
    expect(result.events[0]).toMatchObject({
      invoiceId: '55123456',
      matchId: 42,
      amount: -1000,
      paymentDate: new Date('2026-04-02'),
      transactionSourceCode: 'OCR',
      cursor: 'cursor-42',
    })
    expect(() =>
      schemas.v1.PaymentSyncEventSchema.array().parse(result.events)
    ).not.toThrow()
  })

  it('uses extIdentifier as invoiceId for OCR payments', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: [
              makeArTransactionEdge({
                sourceCode: 'OCR',
                invoiceNumber: 'WRONG',
                extIdentifier: 'CORRECT-EXT',
              }),
            ],
            pageInfo: { hasNextPage: false },
          },
        },
      })

    const result = await adapter.getPaymentsSince('some-cursor')

    expect(result.events[0].invoiceId).toBe('CORRECT-EXT')
  })

  it('uses invoiceNumber as invoiceId for BAA payments', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: [
              makeArTransactionEdge({
                sourceCode: 'BAA',
                invoiceNumber: 'BAA-INV',
                extIdentifier: 'BAA-EXT',
              }),
            ],
            pageInfo: { hasNextPage: false },
          },
        },
      })

    const result = await adapter.getPaymentsSince('some-cursor')

    expect(result.events[0].invoiceId).toBe('BAA-INV')
  })

  it('skips BA payments with no invoice reference', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: [
              makeArTransactionEdge({
                sourceCode: 'BA',
                invoiceNumber: null,
                extIdentifier: null,
              }),
              makeArTransactionEdge({ sourceCode: 'OCR' }),
            ],
            pageInfo: { hasNextPage: false },
          },
        },
      })

    const result = await adapter.getPaymentsSince('some-cursor')

    expect(result.events).toHaveLength(1)
    expect(result.events[0].transactionSourceCode).toBe('OCR')
  })

  it('paginates through multiple pages using cursor', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: [makeArTransactionEdge({ cursor: 'page1-cursor' })],
            pageInfo: { hasNextPage: true },
          },
        },
      })

    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: [makeArTransactionEdge({ cursor: 'page2-cursor' })],
            pageInfo: { hasNextPage: false },
          },
        },
      })

    const result = await adapter.getPaymentsSince('some-cursor')

    expect(result.events.map((e) => e.cursor)).toEqual([
      'page1-cursor',
      'page2-cursor',
    ])
    expect(result.lastCursor).toBe('page2-cursor')
  })

  it('falls back to paymentDate when postedDate is absent', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: [makeArTransactionEdge({ postedDate: '' })],
            pageInfo: { hasNextPage: false },
          },
        },
      })

    const result = await adapter.getPaymentsSince('some-cursor')

    expect(result.events[0].paymentDate).toEqual(new Date('2026-04-01'))
  })

  it('sends cursor as after variable', async () => {
    let capturedBody: any

    nock(origin)
      .post(pathname, (body) => {
        capturedBody = body
        return true
      })
      .reply(200, {
        data: {
          arTransactions: {
            edges: [],
            pageInfo: { hasNextPage: false },
          },
        },
      })

    await adapter.getPaymentsSince('saved-cursor')

    expect(capturedBody.variables.after).toBe('saved-cursor')
  })
})

describe(adapter.getLatestPaymentCursor, () => {
  it('returns the cursor of the latest payment transaction', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: [{ cursor: 'latest-cursor-123' }],
          },
        },
      })

    const result = await adapter.getLatestPaymentCursor()
    expect(result).toBe('latest-cursor-123')
  })

  it('returns null when there are no payment transactions', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: [],
          },
        },
      })

    const result = await adapter.getLatestPaymentCursor()
    expect(result).toBeNull()
  })
})

const minimalInvoiceNode = (text: string | null = null) => ({
  invoiceNumber: '55123456',
  invoiceRemaining: '0',
  invoiceAmount: '1000',
  dueDate: '2026-01-01',
  amount: '1000',
  invoiceDate: '2026-01-01',
  text,
  matchId: 42,
  headerTransactionSourceDbId: 797,
  paymentReference: null,
  subledger: { code: 'P12345', description: '' },
  period: { fromDate: '2026-01-01', toDate: '2026-01-31' },
  account: null,
  slTransactionType: null,
  invoiceFile: null,
  glDimension: null,
})

describe(adapter.updateInvoiceDeferralDate, () => {
  const invoiceNumber = '55123456'
  const newDueDate = new Date('2026-06-30')
  const dueDateString = '2026-06-30'

  const mockDbIdResponse = {
    data: {
      arTransactions: {
        edges: [{ node: { dbId: 298929893 } }],
      },
    },
  }

  const mockInvoiceResponse = (text: string | null) => ({
    data: {
      arTransactions: {
        edges: [{ node: minimalInvoiceNode(text) }],
      },
    },
  })

  const mutationReply = {
    data: {
      updateArTransactions: { edges: [{ node: { dbId: 298929893 } }] },
    },
  }

  it('does not retry the mutation when Xledger is unavailable, since it may have been applied', async () => {
    nock(origin).post(pathname).reply(200, mockDbIdResponse)
    nock(origin).post(pathname).reply(200, mockInvoiceResponse(null))
    const mutation = nock(origin).post(pathname).reply(503)
    const retry = nock(origin).post(pathname).reply(200, mutationReply)

    const result = adapter.updateInvoiceDeferralDate(invoiceNumber, newDueDate)

    await expect(result).rejects.not.toBeInstanceOf(
      adapter.XledgerUnavailableError
    )
    await expect(result).rejects.toThrow(/status code 503/)
    expect(mutation.isDone()).toBe(true)
    expect(retry.isDone()).toBe(false)
  })

  it('sends "Anstånd till YYYY-MM-DD" as text variable when invoice has no existing text', async () => {
    let mutationBody: any
    nock(origin).post(pathname).reply(200, mockDbIdResponse)
    nock(origin).post(pathname).reply(200, mockInvoiceResponse(null))
    nock(origin)
      .post(pathname, (body) => {
        mutationBody = body
        return true
      })
      .reply(200, mutationReply)

    await adapter.updateInvoiceDeferralDate(invoiceNumber, newDueDate)

    expect(mutationBody.variables.text).toBe(`Anstånd till ${dueDateString}`)
  })

  it('appends deferral with comma when invoice already has other text', async () => {
    let mutationBody: any
    nock(origin).post(pathname).reply(200, mockDbIdResponse)
    nock(origin)
      .post(pathname)
      .reply(200, mockInvoiceResponse('Hyra för januari'))
    nock(origin)
      .post(pathname, (body) => {
        mutationBody = body
        return true
      })
      .reply(200, mutationReply)

    await adapter.updateInvoiceDeferralDate(invoiceNumber, newDueDate)

    expect(mutationBody.variables.text).toBe(
      `Hyra för januari, Anstånd till ${dueDateString}`
    )
  })

  it('replaces existing Anstånd segment instead of appending a second one', async () => {
    let mutationBody: any
    nock(origin).post(pathname).reply(200, mockDbIdResponse)
    nock(origin)
      .post(pathname)
      .reply(200, mockInvoiceResponse('Anstånd till 2026-01-31'))
    nock(origin)
      .post(pathname, (body) => {
        mutationBody = body
        return true
      })
      .reply(200, mutationReply)

    await adapter.updateInvoiceDeferralDate(invoiceNumber, newDueDate)

    expect(mutationBody.variables.text).toBe(`Anstånd till ${dueDateString}`)
  })

  it('sends dueDate as a variable in the mutation', async () => {
    let mutationBody: any
    nock(origin).post(pathname).reply(200, mockDbIdResponse)
    nock(origin).post(pathname).reply(200, mockInvoiceResponse(null))
    nock(origin)
      .post(pathname, (body) => {
        mutationBody = body
        return true
      })
      .reply(200, mutationReply)

    await adapter.updateInvoiceDeferralDate(invoiceNumber, newDueDate)

    expect(mutationBody.variables.dueDate).toBe(dueDateString)
  })

  it('throws when invoice is not found in Xledger', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, { data: { arTransactions: { edges: [] } } })
    nock(origin)
      .post(pathname)
      .reply(200, { data: { arTransactions: { edges: [] } } })

    await expect(
      adapter.updateInvoiceDeferralDate(invoiceNumber, newDueDate)
    ).rejects.toThrow(invoiceNumber)
  })
})

describe(adapter.getInvoiceMatchId, () => {
  it('returns null when matchId is not found', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: [],
          },
        },
      })

    const result = await adapter.getInvoiceMatchId('12345')
    expect(result).toEqual(null)
  })

  it('returns null when matchId is 0', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: [
              {
                node: { matchId: 0 },
              },
            ],
          },
        },
      })

    const result = await adapter.getInvoiceMatchId('12345')
    expect(result).toEqual(null)
  })

  it('returns matchId', async () => {
    const matchId = 12345

    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          arTransactions: {
            edges: [
              {
                node: { matchId },
              },
            ],
          },
        },
      })

    const result = await adapter.getInvoiceMatchId('invoice-number')

    expect(result).toEqual(matchId)
  })
})

describe(adapter.submitMiscellaneousInvoice, () => {
  const invoice = {
    reference: '12345',
    invoiceDate: new Date('2026-08-13'),
    contactCode: 'P123456',
    tenantName: 'Test Tenant',
    leaseId: '123-456-78-9012/01',
    costCentre: 'KC01',
    propertyCode: '123',
    invoiceRows: [
      {
        price: 100,
        amount: 1,
        article: { id: '369800', name: 'Övriga intäkter', standardPrice: 100 },
      },
    ],
  }

  it('returns the created items on success', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          addInvoiceBaseItems: {
            edges: [{ node: { dbId: 1 } }],
          },
        },
      })

    const result = await adapter.submitMiscellaneousInvoice(invoice)

    expect(result).toEqual({ ok: true, data: [{ node: { dbId: 1 } }] })
  })

  it('returns xledger-customer-not-found when the subledger is missing', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        errors: [
          {
            message:
              "subledger.code: No value matching owner 42365431, code 'P123456'.",
          },
        ],
      })

    const result = await adapter.submitMiscellaneousInvoice(invoice)

    expect(result).toEqual({ ok: false, err: 'xledger-customer-not-found' })
  })

  it('returns xledger-customer-not-found when the subledger error arrives with a non-200 status', async () => {
    nock(origin)
      .post(pathname)
      .reply(400, {
        errors: [
          {
            message:
              "subledger.code: No value matching owner 42365431, code 'P123456'.",
          },
        ],
      })

    const result = await adapter.submitMiscellaneousInvoice(invoice)

    expect(result).toEqual({ ok: false, err: 'xledger-customer-not-found' })
  })

  it('returns unknown on other Xledger errors', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        errors: [{ message: 'Something else went wrong' }],
      })

    const result = await adapter.submitMiscellaneousInvoice(invoice)

    expect(result).toEqual({ ok: false, err: 'unknown' })
  })
})

describe(adapter.getPeriodInformationFromDateStrings, () => {
  it('returns empty values for a single-month period invoiced in the same month', () => {
    const result = adapter.getPeriodInformationFromDateStrings(
      '2026-03-01',
      '2026-03-01',
      '2026-03-31'
    )

    expect(result).toEqual({ periodStart: '', periods: '' })
  })

  it('uses fromDate as invoice date when invoiceDate is null', () => {
    const result = adapter.getPeriodInformationFromDateStrings(
      null,
      '2026-03-01',
      '2026-03-31'
    )

    expect(result).toEqual({ periodStart: '', periods: '' })
  })

  it('returns number of periods for a multi-month period starting in the invoice month', () => {
    const result = adapter.getPeriodInformationFromDateStrings(
      '2026-01-15',
      '2026-01-01',
      '2026-03-31'
    )

    expect(result).toEqual({ periodStart: '', periods: '3' })
  })

  it('returns offset to period start when the period starts after the invoice month', () => {
    const result = adapter.getPeriodInformationFromDateStrings(
      '2026-03-20',
      '2026-04-01',
      '2026-04-30'
    )

    expect(result).toEqual({ periodStart: '1', periods: '1' })
  })

  it('returns offset and number of periods for a multi-month period starting after the invoice month', () => {
    const result = adapter.getPeriodInformationFromDateStrings(
      '2026-03-20',
      '2026-05-01',
      '2026-07-31'
    )

    expect(result).toEqual({ periodStart: '2', periods: '3' })
  })

  it('returns a negative offset when the period starts before the invoice month', () => {
    const result = adapter.getPeriodInformationFromDateStrings(
      '2026-05-10',
      '2026-04-01',
      '2026-04-30'
    )

    expect(result).toEqual({ periodStart: '-1', periods: '1' })
  })

  it('counts the offset across New Year when the period starts in the next year', () => {
    const result = adapter.getPeriodInformationFromDateStrings(
      '2025-12-20',
      '2026-01-01',
      '2026-01-31'
    )

    expect(result).toEqual({ periodStart: '1', periods: '1' })
  })

  it('counts the periods across New Year when the period spans it', () => {
    const result = adapter.getPeriodInformationFromDateStrings(
      '2025-12-01',
      '2025-12-01',
      '2026-02-28'
    )

    expect(result).toEqual({ periodStart: '', periods: '3' })
  })

  it('counts both offset and periods across New Year', () => {
    const result = adapter.getPeriodInformationFromDateStrings(
      '2026-11-20',
      '2027-01-01',
      '2027-03-31'
    )

    expect(result).toEqual({ periodStart: '2', periods: '3' })
  })
})

describe(adapter.getMiscellaneousInvoices, () => {
  it('returns transformed invoices and pageInfo on success', async () => {
    nock(origin)
      .post(pathname)
      .reply(200, {
        data: {
          salesOrders: {
            edges: [
              {
                cursor: 'cursor-1',
                node: {
                  invoiceDate: '2023-02-15T00:00:00.000Z',
                  invoiceNumber: '552303315030452',
                  ourRef: { name: 'Jane Doe' },
                  subledger: { code: 'P123456' },
                  invoiceAmount: 500,
                  headerInfo:
                    '705-025-03-0205/01: Skadedjursbekämpning: Råttor',
                  invoiceFile: { url: 'https://xledger.example.com/files/1' },
                  invoiceBaseItems: {
                    edges: [
                      {
                        node: {
                          text: 'Skadedjursbekämpning',
                          amount: 500,
                          quantity: 1,
                          unitPrice: 500,
                          glObject1: { code: '12345' },
                        },
                      },
                    ],
                  },
                },
              },
            ],
            pageInfo: { hasNextPage: true },
          },
        },
      })

    const result = await adapter.getMiscellaneousInvoices({})

    expect(result).toEqual({
      ok: true,
      data: {
        content: [
          {
            invoiceId: '552303315030452',
            amount: 500,
            invoiceBaseItems: [
              {
                text: 'Skadedjursbekämpning',
                amount: 500,
                quantity: 1,
                unitPrice: 500,
                costCentre: '12345',
              },
            ],
            invoiceDate: new Date('2023-02-15T00:00:00.000Z'),
            reference: 'P123456',
            ourReference: 'Jane Doe',
            description: '705-025-03-0205/01: Skadedjursbekämpning: Råttor',
            invoiceFileUrl: 'https://xledger.example.com/files/1',
          },
        ],
        pageInfo: { hasNextPage: true, endCursor: 'cursor-1' },
      },
    })
  })

  it('returns unknown when Xledger returns no edges', async () => {
    nock(origin).post(pathname).reply(200, { data: {} })

    const result = await adapter.getMiscellaneousInvoices({})

    expect(result).toEqual({ ok: false, err: 'unknown' })
  })

  it('returns unknown on request failure', async () => {
    nock(origin).post(pathname).reply(500)

    const result = await adapter.getMiscellaneousInvoices({})

    expect(result).toEqual({ ok: false, err: 'unknown' })
  })
})

describe(adapter.getInvoiceFile, () => {
  const fileUrl = 'https://files.xledger.example.com/invoice/12345.pdf'
  const invoiceNode = (invoiceFile: { url: string } | null) => ({
    data: {
      arTransactions: {
        edges: [
          {
            node: {
              invoiceNumber: '12345',
              invoiceDate: '2025-01-01',
              invoiceRemaining: 100,
              subledger: { code: 'P12345', description: 'Test Tenant' },
              period: { fromDate: '2025-01-01', toDate: '2025-01-01' },
              dueDate: '2025-01-31',
              text: null,
              headerTransactionSourceDbId: 600,
              amount: 100,
              invoiceFile,
            },
          },
        ],
      },
    },
  })

  it('downloads the file Xledger links to', async () => {
    // Arrange
    nock(origin)
      .post(pathname)
      .reply(200, invoiceNode({ url: fileUrl }))
    nock('https://files.xledger.example.com')
      .get('/invoice/12345.pdf')
      .reply(200, Buffer.from('%PDF-1.4 mock'))

    // Act
    const result = await adapter.getInvoiceFile('12345')

    // Assert
    expect(result).toEqual({ ok: true, data: Buffer.from('%PDF-1.4 mock') })
  })

  it('returns invoice-not-found when Xledger has no such invoice', async () => {
    // Arrange
    nock(origin)
      .post(pathname)
      .reply(200, { data: { arTransactions: { edges: [] } } })

    // Act
    const result = await adapter.getInvoiceFile('12345')

    // Assert
    expect(result).toEqual({ ok: false, err: 'invoice-not-found' })
  })

  it('returns file-not-found when the invoice has no file', async () => {
    // Arrange
    nock(origin).post(pathname).reply(200, invoiceNode(null))

    // Act
    const result = await adapter.getInvoiceFile('12345')

    // Assert
    expect(result).toEqual({ ok: false, err: 'file-not-found' })
  })

  it('returns unknown when the file download fails', async () => {
    // Arrange
    nock(origin)
      .post(pathname)
      .reply(200, invoiceNode({ url: fileUrl }))
    nock('https://files.xledger.example.com')
      .get('/invoice/12345.pdf')
      .reply(403)

    // Act
    const result = await adapter.getInvoiceFile('12345')

    // Assert
    expect(result).toEqual({ ok: false, err: 'unknown' })
  })
})
