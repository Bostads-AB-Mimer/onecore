import nock from 'nock'
import { LeaseStatus, leasing } from '@onecore/types'

import config from '../../../common/config'
import * as leasingAdapter from '../../leasing-adapter'

const serviceUrl = config.tenantsLeasesService.url

const row: leasing.v1.LeaseRentRowListItem = {
  leaseId: '000-000-00-0102/01',
  leaseStatus: LeaseStatus.Current,
  contactCodes: ['P0182914'],
  rentalObjectCategory: 'residence',
  address: 'Storgatan 4',
  rowId: 'row-1',
  articleId: 'article-1',
  articleCode: 'HEMFÖR',
  label: 'Mimers hemförsäkring',
  amount: 92,
  vat: 0,
  from: '2026-11-05',
  to: null,
  isHomeInsurance: true,
  articleCreatedAt: null,
  articleUpdatedAt: null,
  articleFields: {},
}

const listResponse: leasing.v1.LeaseRentRowsResponse = {
  content: [row],
  _meta: {
    totalRecords: 1,
    page: 1,
    limit: 100,
    count: 1,
    syncedAt: '2026-11-09T07:22:00.000Z',
    refreshing: false,
    progress: null,
  },
}

afterEach(() => nock.cleanAll())

describe(leasingAdapter.getLeaseRentRows, () => {
  it('repeats array params, as leasing parses them, and returns the rows', async () => {
    let path = ''
    nock(serviceUrl)
      .get((uri) => {
        path = uri
        return uri.startsWith('/leases/rent-rows?')
      })
      .reply(200, listResponse)

    const result = await leasingAdapter.getLeaseRentRows({
      status: ['current', 'upcoming'],
      category: ['residence'],
      page: 2,
    })

    expect(result).toEqual({ ok: true, data: listResponse })
    const query = new URLSearchParams(path.split('?')[1])
    expect(query.getAll('status')).toEqual(['current', 'upcoming'])
    expect(query.getAll('category')).toEqual(['residence'])
    expect(query.get('page')).toBe('2')
  })

  it('returns warming-up on 503', async () => {
    nock(serviceUrl)
      .get('/leases/rent-rows')
      .reply(503, { error: 'Lease cache is warming up — retry shortly' })

    expect(await leasingAdapter.getLeaseRentRows({})).toEqual({
      ok: false,
      err: 'warming-up',
    })
  })

  it('returns bad-request on 400', async () => {
    nock(serviceUrl)
      .get('/leases/rent-rows')
      .query(true)
      .reply(400, { error: 'Invalid query parameters' })

    expect(
      await leasingAdapter.getLeaseRentRows({ sort: 'amount', dir: 'asc' })
    ).toEqual({ ok: false, err: 'bad-request' })
  })

  it('returns unknown on any other status', async () => {
    nock(serviceUrl).get('/leases/rent-rows').reply(500, { error: 'boom' })

    expect(await leasingAdapter.getLeaseRentRows({})).toEqual({
      ok: false,
      err: 'unknown',
    })
  })

  it('returns unknown when the body does not match the schema', async () => {
    nock(serviceUrl)
      .get('/leases/rent-rows')
      .reply(200, { content: [{ leaseId: 1 }] })

    expect(await leasingAdapter.getLeaseRentRows({})).toEqual({
      ok: false,
      err: 'unknown',
    })
  })
})

describe(leasingAdapter.lookupLeaseRentRows, () => {
  const lookupResponse: leasing.v1.LeaseRentRowLookupResponse = {
    kind: 'contact',
    query: 'P0182914',
    leaseCount: 1,
    content: [row],
  }

  it('returns the lookup on 200', async () => {
    nock(serviceUrl)
      .get('/leases/rent-rows/lookup')
      .query({ q: 'P0182914' })
      .reply(200, lookupResponse)

    expect(await leasingAdapter.lookupLeaseRentRows('P0182914')).toEqual({
      ok: true,
      data: lookupResponse,
    })
  })

  it.each([
    [404, 'not-found'],
    [502, 'upstream-failed'],
  ])("passes leasing's %i %s through", async (status, error) => {
    nock(serviceUrl)
      .get('/leases/rent-rows/lookup')
      .query(true)
      .reply(status, { error })

    expect(await leasingAdapter.lookupLeaseRentRows('X1')).toEqual({
      ok: false,
      err: error,
    })
  })

  it('returns unknown for an error code leasing does not define', async () => {
    nock(serviceUrl)
      .get('/leases/rent-rows/lookup')
      .query(true)
      .reply(400, { error: 'Invalid query parameters' })

    expect(await leasingAdapter.lookupLeaseRentRows('X1')).toEqual({
      ok: false,
      err: 'unknown',
    })
  })
})

describe(leasingAdapter.refreshLeaseRentRows, () => {
  it('returns the refresh state on 202', async () => {
    nock(serviceUrl)
      .post('/leases/rent-rows/refresh')
      .reply(202, { started: true, refreshing: true })

    expect(await leasingAdapter.refreshLeaseRentRows()).toEqual({
      ok: true,
      data: { started: true, refreshing: true },
    })
  })

  it('returns unknown on any other status', async () => {
    nock(serviceUrl).post('/leases/rent-rows/refresh').reply(500)

    expect(await leasingAdapter.refreshLeaseRentRows()).toEqual({
      ok: false,
      err: 'unknown',
    })
  })
})
