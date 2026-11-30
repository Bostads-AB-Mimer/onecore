import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'
import nock from 'nock'
import { LeaseStatus, leasing } from '@onecore/types'

import { routes } from '../../index'
import * as tenfastAdapter from '../../adapters/tenfast/tenfast-adapter'
import * as tenfastLeaseSearchAdapter from '../../adapters/tenfast/tenfast-lease-search-adapter'
import type { CachedLease } from '../../../../common/lease-cache'
import type { YearMonthDayString } from '../../adapters/tenfast/schemas'
import * as factory from '../factories'
import * as lookupService from '../../services/lease-rent-row-lookup'
import * as homeInsuranceArticle from '../../services/home-insurance-article'
import { archivedLeaseCache } from '../../../../common/archived-lease-cache'
import config from '../../../../common/config'
import * as leaseCache from '../../../../common/lease-cache'

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(bodyParser())
app.use(router.routes())

nock(config.tenfast.baseUrl).get(`/v1/auth`).reply(200)

const HOME_INSURANCE_ID = config.tenfast.leaseRentRows.homeInsurance.articleId
// Test dates are written as literal yyyy-mm-dd strings
const ymd = (s: string) => s as YearMonthDayString

const cachedLease = (
  leaseId: string,
  status: LeaseStatus,
  rowIds: string[]
): CachedLease =>
  ({
    leaseId,
    status,
    contacts: [
      { name: 'Test', contactCode: 'P000001', email: null, phone: null },
    ],
    tenantNationalIds: [],
    rentRows: rowIds.map((id) => ({
      id,
      articleId: id.startsWith('ins') ? HOME_INSURANCE_ID : 'other',
      label: id,
      amount: 1,
      vat: 0,
      from: ymd('2026-01-01'),
    })),
    // Only the fields the rent row code reads; the rest of the search result is irrelevant here
  }) as unknown as CachedLease

beforeEach(() => {
  jest.restoreAllMocks()
  jest
    .spyOn(tenfastAdapter, 'getArticles')
    .mockResolvedValue([{ _id: HOME_INSURANCE_ID, code: 'HEMFÖR', vat: 0 }])
})

describe('GET /leases/rent-rows', () => {
  beforeEach(() => {
    jest
      .spyOn(tenfastLeaseSearchAdapter, 'readFreshLeaseCache')
      .mockResolvedValue([
        cachedLease('B-1', LeaseStatus.Current, ['ins-b', 'fee-b']),
        cachedLease('A-1', LeaseStatus.Ended, ['fee-a']),
      ])
    jest.spyOn(archivedLeaseCache, 'read').mockResolvedValue([])
  })

  it('returns all rows with article codes when no page is given', async () => {
    // Act
    const res = await request(app.callback()).get('/leases/rent-rows')

    // Assert
    expect(res.status).toBe(200)
    expect(
      res.body.content.map((r: leasing.v1.LeaseRentRowListItem) => r.rowId)
    ).toEqual(['fee-a', 'ins-b', 'fee-b'])
    expect(res.body.content[1]).toMatchObject({
      articleCode: 'HEMFÖR',
      isHomeInsurance: true,
    })
    expect(res.body._meta).toMatchObject({ totalRecords: 3, count: 3 })
  })

  it('filters on status and paginates', async () => {
    // Act
    const res = await request(app.callback()).get(
      '/leases/rent-rows?status=current&page=2&limit=1'
    )

    // Assert
    expect(res.status).toBe(200)
    expect(
      res.body.content.map((r: leasing.v1.LeaseRentRowListItem) => r.rowId)
    ).toEqual(['fee-b'])
    expect(res.body._meta).toMatchObject({
      totalRecords: 2,
      page: 2,
      limit: 1,
      count: 1,
    })
  })

  it('sorts on the given column before paginating', async () => {
    // Act: row ids descending are ins-b, fee-b, fee-a; page 1 holds two
    const res = await request(app.callback()).get(
      '/leases/rent-rows?sort=rowId&dir=desc&page=1&limit=2'
    )

    // Assert
    expect(res.status).toBe(200)
    expect(
      res.body.content.map((r: leasing.v1.LeaseRentRowListItem) => r.rowId)
    ).toEqual(['ins-b', 'fee-b'])
    expect(res.body._meta).toMatchObject({ totalRecords: 3, count: 2 })
  })

  it('returns 400 on an unknown sort column', async () => {
    // Act
    const res = await request(app.callback()).get(
      '/leases/rent-rows?sort=contactName'
    )

    // Assert
    expect(res.status).toBe(400)
  })

  it('still returns rows when articles cannot be fetched', async () => {
    // Arrange
    jest
      .spyOn(tenfastAdapter, 'getArticles')
      .mockRejectedValue(new Error('down'))

    // Act
    const res = await request(app.callback()).get('/leases/rent-rows')

    // Assert
    expect(res.status).toBe(200)
    expect(res.body.content[0].articleCode).toBeNull()
  })

  it('marks no row as home insurance when there is no home insurance article', async () => {
    // Arrange
    jest
      .spyOn(homeInsuranceArticle, 'resolveHomeInsuranceArticleId')
      .mockResolvedValue(null)

    // Act
    const res = await request(app.callback()).get('/leases/rent-rows')

    // Assert
    expect(res.status).toBe(200)
    expect(res.body.content).toHaveLength(3)
    expect(
      res.body.content.some(
        (r: leasing.v1.LeaseRentRowListItem) => r.isHomeInsurance
      )
    ).toBe(false)
  })

  it('returns 400 on an invalid status', async () => {
    // Act
    const res = await request(app.callback()).get(
      '/leases/rent-rows?status=nope'
    )

    // Assert
    expect(res.status).toBe(400)
  })

  it('returns 503 while the cache is warming up', async () => {
    // Arrange
    jest
      .spyOn(tenfastLeaseSearchAdapter, 'readFreshLeaseCache')
      .mockResolvedValue(undefined)

    // Act
    const res = await request(app.callback()).get('/leases/rent-rows')

    // Assert
    expect(res.status).toBe(503)
    expect(res.headers['retry-after']).toBe('30')
  })

  it('returns 503 while the archived leases have not been fetched', async () => {
    // Arrange
    jest.spyOn(archivedLeaseCache, 'read').mockResolvedValue(undefined)

    // Act
    const res = await request(app.callback()).get('/leases/rent-rows')

    // Assert
    expect(res.status).toBe(503)
    expect(res.headers['retry-after']).toBe('30')
  })

  it('includes archived leases that have not ended and drops ended ones', async () => {
    // Arrange
    const tomorrow = new Date(Date.now() + 36 * 3600_000)
    const lastWeek = new Date(Date.now() - 7 * 24 * 3600_000)
    jest.spyOn(archivedLeaseCache, 'read').mockResolvedValue([
      {
        ...cachedLease('C-1', LeaseStatus.Ended, ['fee-c']),
        endDate: tomorrow,
      },
      {
        ...cachedLease('D-1', LeaseStatus.Ended, ['fee-d']),
        endDate: lastWeek,
      },
    ])

    // Act
    const res = await request(app.callback()).get('/leases/rent-rows')

    // Assert
    expect(res.status).toBe(200)
    expect(
      res.body.content.map((r: leasing.v1.LeaseRentRowListItem) => r.rowId)
    ).toEqual(['fee-a', 'ins-b', 'fee-b', 'fee-c'])
  })
})

describe('POST /leases/rent-rows/refresh', () => {
  it('starts a refresh and answers 202 with the state', async () => {
    // Arrange
    const refreshSpy = jest
      .spyOn(leaseCache, 'requestFullRefresh')
      .mockReturnValue({ started: true })
    jest.spyOn(leaseCache, 'getCacheInfo').mockReturnValue({
      status: 'syncing',
      count: 0,
      lastSyncedAt: null,
      refreshing: true,
      progress: { done: 1, total: 2 },
    })

    // Act
    const res = await request(app.callback()).post('/leases/rent-rows/refresh')

    // Assert
    expect(res.status).toBe(202)
    expect(refreshSpy).toHaveBeenCalled()
    expect(res.body).toMatchObject({ started: true, refreshing: true })
  })
})

describe('POST /leases/:leaseId/rent-rows/home-insurance-end-date', () => {
  const insuranceRow = factory.tenfastInvoiceRow.build({
    _id: 'row-ins',
    article: HOME_INSURANCE_ID,
    from: ymd('2026-01-01'),
    to: null,
  })
  const feeRow = factory.tenfastInvoiceRow.build({
    _id: 'row-fee',
    article: 'other',
  })
  const lease = factory.tenfastLease.build({
    externalId: 'L-1',
    hyror: [insuranceRow, feeRow],
  })

  const post = (body: object) =>
    request(app.callback())
      .post('/leases/L-1/rent-rows/home-insurance-end-date')
      .send(body)

  it('replaces the home insurance row and returns the rows read back', async () => {
    // Arrange
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValue({ ok: true, data: lease })
    const updateSpy = jest
      .spyOn(tenfastAdapter, 'updateLeaseInvoiceRows')
      .mockResolvedValue({ ok: true, data: null })
    const cacheSpy = jest
      .spyOn(tenfastLeaseSearchAdapter, 'updateCachedLease')
      .mockReturnValue(cachedLease('L-1', LeaseStatus.Current, ['ins-new']))

    // Act
    const res = await post({
      rowId: 'row-ins',
      endDate: '2026-12-31',
      expectedTo: null,
    })

    // Assert
    expect(res.status).toBe(200)
    expect(updateSpy).toHaveBeenCalledWith({
      leaseId: 'L-1',
      rowsToDelete: ['row-ins'],
      rowsToAdd: [
        {
          amount: insuranceRow.amount,
          vat: insuranceRow.vat,
          article: HOME_INSURANCE_ID,
          label: insuranceRow.label,
          from: '2026-01-01',
          to: '2026-12-31',
        },
      ],
    })
    expect(cacheSpy).toHaveBeenCalled()
    expect(res.body.content.changed).toBe(true)
    expect(
      res.body.content.rentRows.map(
        (r: leasing.v1.LeaseRentRowListItem) => r.rowId
      )
    ).toEqual(['ins-new'])
  })

  it('refuses other articles without calling Tenfast', async () => {
    // Arrange
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValue({ ok: true, data: lease })
    const updateSpy = jest.spyOn(tenfastAdapter, 'updateLeaseInvoiceRows')

    // Act
    const res = await post({
      rowId: 'row-fee',
      endDate: '2026-12-31',
      expectedTo: null,
    })

    // Assert
    expect(res.status).toBe(422)
    expect(res.body.error).toBe('not-home-insurance')
    expect(updateSpy).not.toHaveBeenCalled()
  })

  it('answers not-home-insurance when there is no home insurance article', async () => {
    // Arrange
    jest
      .spyOn(homeInsuranceArticle, 'resolveHomeInsuranceArticleId')
      .mockResolvedValue(null)
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValue({ ok: true, data: lease })
    const updateSpy = jest.spyOn(tenfastAdapter, 'updateLeaseInvoiceRows')

    // Act
    const res = await post({
      rowId: 'row-ins',
      endDate: '2026-12-31',
      expectedTo: null,
    })

    // Assert
    expect(res.status).toBe(422)
    expect(res.body.error).toBe('not-home-insurance')
    expect(updateSpy).not.toHaveBeenCalled()
  })

  it('returns 404 for an unknown lease', async () => {
    // Arrange
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValue({ ok: false, err: 'not-found' })

    // Act
    const res = await post({
      rowId: 'row-ins',
      endDate: '2026-12-31',
      expectedTo: null,
    })

    // Assert
    expect(res.status).toBe(404)
  })

  it('returns 400 for a badly formatted date', async () => {
    // Act
    const res = await post({
      rowId: 'row-ins',
      endDate: '31/12/2026',
      expectedTo: null,
    })

    // Assert
    expect(res.status).toBe(400)
  })

  it('returns 500 when Tenfast refuses the change', async () => {
    // Arrange
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValue({ ok: true, data: lease })
    jest
      .spyOn(tenfastAdapter, 'updateLeaseInvoiceRows')
      .mockResolvedValue({ ok: false, err: 'upstream-failed' })

    // Act
    const res = await post({
      rowId: 'row-ins',
      endDate: '2026-12-31',
      expectedTo: null,
    })

    // Assert
    expect(res.status).toBe(500)
  })

  it('returns 409 without calling Tenfast when the T.o.m. has changed', async () => {
    // Arrange
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValue({ ok: true, data: lease })
    const updateSpy = jest.spyOn(tenfastAdapter, 'updateLeaseInvoiceRows')
    const cacheSpy = jest
      .spyOn(tenfastLeaseSearchAdapter, 'updateCachedLease')
      .mockReturnValue(cachedLease('L-1', LeaseStatus.Current, ['row-ins']))

    // Act: the user saw 2026-08-31, Tenfast has no end date
    const res = await post({
      rowId: 'row-ins',
      endDate: '2026-12-31',
      expectedTo: '2026-08-31',
    })

    // Assert
    expect(res.status).toBe(409)
    expect(res.body.error).toBe('changed-elsewhere')
    expect(updateSpy).not.toHaveBeenCalled()
    expect(cacheSpy).toHaveBeenCalledWith(lease)
  })

  it('returns 409 when the row was replaced while saving', async () => {
    // Arrange: the row is there before the write and gone after it
    const replaced = factory.tenfastLease.build({
      externalId: 'L-1',
      hyror: [{ ...insuranceRow, _id: 'row-ins-new' }, feeRow],
    })
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValueOnce({ ok: true, data: lease })
      .mockResolvedValueOnce({ ok: true, data: replaced })
    jest
      .spyOn(tenfastAdapter, 'updateLeaseInvoiceRows')
      .mockResolvedValue({ ok: false, err: 'bad-request' })
    const cacheSpy = jest
      .spyOn(tenfastLeaseSearchAdapter, 'updateCachedLease')
      .mockReturnValue(cachedLease('L-1', LeaseStatus.Current, ['row-ins-new']))

    // Act
    const res = await post({
      rowId: 'row-ins',
      endDate: '2026-12-31',
      expectedTo: null,
    })

    // Assert
    expect(cacheSpy).toHaveBeenCalledWith(replaced)
    expect(res.status).toBe(409)
    expect(res.body.error).toBe('changed-elsewhere')
  })

  it('returns 500 when Tenfast refuses but the row is still there', async () => {
    // Arrange
    jest
      .spyOn(tenfastAdapter, 'getLeaseByExternalId')
      .mockResolvedValue({ ok: true, data: lease })
    jest
      .spyOn(tenfastAdapter, 'updateLeaseInvoiceRows')
      .mockResolvedValue({ ok: false, err: 'bad-request' })
    jest
      .spyOn(tenfastLeaseSearchAdapter, 'updateCachedLease')
      .mockReturnValue(cachedLease('L-1', LeaseStatus.Current, ['row-ins']))

    // Act
    const res = await post({
      rowId: 'row-ins',
      endDate: '2026-12-31',
      expectedTo: null,
    })

    // Assert
    expect(res.status).toBe(500)
    expect(res.body.error).toBe('update-failed')
  })
})

describe('GET /leases/rent-rows/lookup', () => {
  const data: leasing.v1.LeaseRentRowLookupResponse = {
    kind: 'contact',
    query: 'P123456',
    leaseCount: 0,
    content: [],
  }

  it('returns the lookup result', async () => {
    // Arrange
    const spy = jest
      .spyOn(lookupService, 'lookupRentRows')
      .mockResolvedValue({ ok: true, data })

    // Act
    const res = await request(app.callback()).get(
      '/leases/rent-rows/lookup?q=p123456'
    )

    // Assert
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject(data)
    expect(spy).toHaveBeenCalledWith('p123456')
  })

  it('returns 400 for an empty q', async () => {
    // Act
    const res = await request(app.callback()).get(
      '/leases/rent-rows/lookup?q=%20'
    )

    // Assert
    expect(res.status).toBe(400)
  })

  it('returns 404 not-found', async () => {
    // Arrange
    jest
      .spyOn(lookupService, 'lookupRentRows')
      .mockResolvedValue({ ok: false, err: 'not-found' })

    // Act
    const res = await request(app.callback()).get(
      '/leases/rent-rows/lookup?q=X1'
    )

    // Assert
    expect(res.status).toBe(404)
    expect(res.body.error).toBe('not-found')
  })

  it('returns 502 upstream-failed', async () => {
    // Arrange
    jest
      .spyOn(lookupService, 'lookupRentRows')
      .mockResolvedValue({ ok: false, err: 'upstream-failed' })

    // Act
    const res = await request(app.callback()).get(
      '/leases/rent-rows/lookup?q=X1'
    )

    // Assert
    expect(res.status).toBe(502)
    expect(res.body.error).toBe('upstream-failed')
  })
})
