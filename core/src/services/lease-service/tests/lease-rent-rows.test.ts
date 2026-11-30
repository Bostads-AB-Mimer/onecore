jest.mock('@onecore/utilities', () => {
  const actual = jest.requireActual('@onecore/utilities')
  return {
    ...actual,
    // createExcelExport lazy-loads exceljs via a dynamic import, which
    // requires --experimental-vm-modules under Jest's CJS transform.
    createExcelExport: jest.fn(),
    logger: {
      info: () => {
        return
      },
      error: () => {
        return
      },
      warn: () => {
        return
      },
      debug: () => {
        return
      },
    },
    generateRouteMetadata: jest.fn(),
    makeSuccessResponseBody: <T>(content: T, metadata: object) => ({
      content,
      ...metadata,
    }),
  }
})

import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'
import { leasing, LeaseStatus } from '@onecore/types'
import * as utilities from '@onecore/utilities'

import { routes } from '../index'
import * as leasingAdapter from '../../../adapters/leasing-adapter'
import { contactsAdapter } from '../../../adapters/contacts-adapter'
import * as factory from '../../../../test/factories'

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(bodyParser())
app.use(router.routes())

beforeEach(() => {
  jest.resetAllMocks()
  jest.restoreAllMocks()
})

const anna = factory.domainContact.build({
  contactCode: 'P0182914',
  personal: {
    nationalId: '199001011234',
    birthDate: '1990-01-01',
    firstName: 'Anna',
    lastName: 'Andersson',
    fullName: 'Andersson, Anna',
  },
})

const mockContacts = (contacts = [anna]) =>
  jest
    .spyOn(contactsAdapter, 'getByContactCodeBatch')
    .mockResolvedValue({ ok: true, data: contacts })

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

const rentRowsResponse: leasing.v1.LeaseRentRowsResponse = {
  content: [row],
  _meta: {
    totalRecords: 1,
    page: 1,
    limit: 100,
    count: 1,
    syncedAt: '2026-11-09T07:22:00.000Z',
    refreshing: true,
    progress: { done: 3, total: 10 },
  },
}

describe('GET /leases/rent-rows', () => {
  it('passes the parsed query to leasing and returns its answer', async () => {
    const spy = jest
      .spyOn(leasingAdapter, 'getLeaseRentRows')
      .mockResolvedValue({ ok: true, data: rentRowsResponse })
    const contactsSpy = mockContacts()

    const res = await request(app.callback()).get(
      '/leases/rent-rows?q=P0182914&status=current&status=upcoming&category=residence&category=parking&sort=amount&dir=desc&page=1&limit=100'
    )

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([
      {
        ...row,
        contactNames: ['Andersson, Anna'],
        nationalIds: ['199001011234'],
      },
    ])
    expect(contactsSpy).toHaveBeenCalledWith(['P0182914'], undefined)
    expect(res.body._meta.contactsUnavailable).toBe(false)
    expect(res.body._meta.syncedAt).toBe('2026-11-09T07:22:00.000Z')
    expect(res.body._meta.refreshing).toBe(true)
    expect(res.body._meta.progress).toEqual({ done: 3, total: 10 })
    expect(spy).toHaveBeenCalledWith({
      q: 'P0182914',
      status: ['current', 'upcoming'],
      category: ['residence', 'parking'],
      sort: 'amount',
      dir: 'desc',
      page: 1,
      limit: 100,
    })
  })

  it('returns 400 for an unknown category without calling leasing', async () => {
    const spy = jest.spyOn(leasingAdapter, 'getLeaseRentRows')

    const res = await request(app.callback()).get(
      '/leases/rent-rows?category=garage'
    )

    expect(res.status).toBe(400)
    expect(spy).not.toHaveBeenCalled()
  })

  it('leaves out a protected identity and hides personnummer on unsigned leases', async () => {
    const unsigned = {
      ...row,
      rowId: 'row-2',
      leaseStatus: LeaseStatus.PendingSignature,
    }
    const hidden = { ...row, rowId: 'row-3', contactCodes: ['P999999'] }
    jest.spyOn(leasingAdapter, 'getLeaseRentRows').mockResolvedValue({
      ok: true,
      data: { ...rentRowsResponse, content: [unsigned, hidden] },
    })
    mockContacts([
      anna,
      factory.domainContact.build({
        contactCode: 'P999999',
        protectedIdentity: true,
      }),
    ])

    const res = await request(app.callback()).get('/leases/rent-rows')

    expect(res.body.content[0].contactNames).toEqual(['Andersson, Anna'])
    expect(res.body.content[0].nationalIds).toEqual([])
    expect(res.body.content[1].contactNames).toEqual([])
    expect(res.body.content[1].nationalIds).toEqual([])
  })

  it('answers with blank contacts and contactsUnavailable when contacts fails', async () => {
    jest
      .spyOn(leasingAdapter, 'getLeaseRentRows')
      .mockResolvedValue({ ok: true, data: rentRowsResponse })
    jest
      .spyOn(contactsAdapter, 'getByContactCodeBatch')
      .mockResolvedValue({ ok: false, err: 'unknown' })

    const res = await request(app.callback()).get('/leases/rent-rows')

    expect(res.status).toBe(200)
    expect(res.body.content[0].contactNames).toEqual([])
    expect(res.body.content[0].nationalIds).toEqual([])
    expect(res.body._meta.contactsUnavailable).toBe(true)
  })

  it('searches a personnummer as the contact code it belongs to', async () => {
    jest
      .spyOn(contactsAdapter, 'getByNationalId')
      .mockResolvedValue({ ok: true, data: anna })
    mockContacts()
    const spy = jest
      .spyOn(leasingAdapter, 'getLeaseRentRows')
      .mockResolvedValue({ ok: true, data: rentRowsResponse })

    const res = await request(app.callback()).get(
      '/leases/rent-rows?q=19900101-1234'
    )

    expect(res.status).toBe(200)
    expect(spy).toHaveBeenCalledWith({ q: 'P0182914' })
  })

  it('answers no rows for a personnummer no contact has', async () => {
    jest
      .spyOn(contactsAdapter, 'getByNationalId')
      .mockResolvedValue({ ok: false, err: 'not-found' })
    const spy = jest
      .spyOn(leasingAdapter, 'getLeaseRentRows')
      .mockResolvedValue({ ok: true, data: rentRowsResponse })

    const res = await request(app.callback()).get(
      '/leases/rent-rows?q=199001011234'
    )

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([])
    expect(res.body._meta.totalRecords).toBe(0)
    expect(res.body._meta.syncedAt).toBe('2026-11-09T07:22:00.000Z')
    // The personnummer never reaches leasing
    expect(spy).toHaveBeenCalledWith({ page: 1, limit: 1 })
  })

  it('answers 502 without listing rows when the personnummer lookup fails', async () => {
    jest
      .spyOn(contactsAdapter, 'getByNationalId')
      .mockResolvedValue({ ok: false, err: 'unknown', statusCode: 500 })
    const spy = jest.spyOn(leasingAdapter, 'getLeaseRentRows')

    const res = await request(app.callback()).get(
      '/leases/rent-rows?q=199001011234'
    )

    expect(res.status).toBe(502)
    expect(res.body.error).toBe('contacts-unavailable')
    expect(spy).not.toHaveBeenCalled()
  })

  it('returns 400 for an unknown status without calling leasing', async () => {
    const spy = jest.spyOn(leasingAdapter, 'getLeaseRentRows')

    const res = await request(app.callback()).get(
      '/leases/rent-rows?status=nope'
    )

    expect(res.status).toBe(400)
    expect(spy).not.toHaveBeenCalled()
  })

  it('returns 503 with Retry-After while leasing warms up', async () => {
    jest
      .spyOn(leasingAdapter, 'getLeaseRentRows')
      .mockResolvedValue({ ok: false, err: 'warming-up' })

    const res = await request(app.callback()).get('/leases/rent-rows')

    expect(res.status).toBe(503)
    expect(res.headers['retry-after']).toBe('30')
  })

  it('returns 500 when leasing fails', async () => {
    jest
      .spyOn(leasingAdapter, 'getLeaseRentRows')
      .mockResolvedValue({ ok: false, err: 'unknown' })

    const res = await request(app.callback()).get('/leases/rent-rows')
    expect(res.status).toBe(500)
  })
})

describe('GET /leases/rent-rows/export', () => {
  it('fetches every matching row (no page) and returns an Excel file', async () => {
    const spy = jest
      .spyOn(leasingAdapter, 'getLeaseRentRows')
      .mockResolvedValue({ ok: true, data: rentRowsResponse })
    mockContacts()
    jest
      .mocked(utilities.createExcelExport)
      .mockResolvedValue(Buffer.from('xlsx'))

    const res = await request(app.callback()).get(
      '/leases/rent-rows/export?filter=homeInsurance&page=3'
    )

    expect(res.status).toBe(200)
    expect(spy).toHaveBeenCalledWith({ filter: 'homeInsurance' })
    expect(utilities.createExcelExport).toHaveBeenCalledWith(
      expect.objectContaining({
        sheetName: 'Avtalsrader',
        data: [
          {
            ...row,
            contactNames: ['Andersson, Anna'],
            nationalIds: ['199001011234'],
          },
        ],
      })
    )
  })
})

describe('GET /leases/rent-rows/export columns', () => {
  it('builds the agreed columns and one column per article field', async () => {
    const second = {
      ...row,
      rowId: 'row-2',
      contactCodes: ['P1', 'P2'],
      contactNames: ['A', 'B'],
      nationalIds: ['1', '2'],
      vat: 0.25,
      articleFields: { code: 'X', size: 5 },
    }
    const third = {
      ...row,
      contactNames: [],
      nationalIds: [],
      articleFields: { color: 'red', code: 'Y' },
    }
    const first = { ...row, contactNames: [], nationalIds: [] }
    mockContacts([])
    jest.spyOn(leasingAdapter, 'getLeaseRentRows').mockResolvedValue({
      ok: true,
      data: { ...rentRowsResponse, content: [row, second, third] },
    })
    jest
      .mocked(utilities.createExcelExport)
      .mockResolvedValue(Buffer.from('xlsx'))

    const res = await request(app.callback()).get('/leases/rent-rows/export')
    expect(res.status).toBe(200)

    const args = jest.mocked(utilities.createExcelExport).mock.calls[0][0]
    expect(args.columns.map((c) => c.header)).toEqual([
      'Kontraktsnummer',
      'Artikel',
      'Avitext',
      'Belopp',
      'Moms',
      'Fr.o.m.',
      'T.o.m.',
      'Kontaktnummer',
      'Namn',
      'Personnummer',
      'Kontraktsstatus',
      'Typ',
      'Adress',
      'Skapad',
      'Uppdaterad',
      'Hyresrad-id',
      'artikel.code',
      'artikel.size',
      'artikel.color',
    ])
    const mapped = args.rowMapper(second)
    expect(mapped).toMatchObject({
      contactCodes: 'P1, P2',
      contactNames: 'A, B',
      nationalIds: '1, 2',
      // The VAT rate as a percentage
      vat: 25,
      rentalObjectCategory: 'Bostad',
      address: 'Storgatan 4',
    })
    const keys = args.columns.map((c) => c.key)
    expect(keys.map((k) => mapped[k as string])).toContain('X')
    // A row lacking the key gets an empty cell
    expect(args.rowMapper(first)['article.color' as string]).toBeUndefined()
    const colorKey = args.columns[args.columns.length - 1].key as string
    expect(args.rowMapper(first)[colorKey]).toBe('')
    expect(args.rowMapper(third)[colorKey]).toBe('red')
  })
})

describe('GET /leases/rent-rows/lookup', () => {
  const lookupResponse: leasing.v1.LeaseRentRowLookupResponse = {
    kind: 'contact',
    query: 'P0182914',
    leaseCount: 1,
    content: [row],
  }

  it('passes the trimmed query on and adds the names from contacts', async () => {
    const spy = jest
      .spyOn(leasingAdapter, 'lookupLeaseRentRows')
      .mockResolvedValue({ ok: true, data: lookupResponse })
    mockContacts()

    const res = await request(app.callback()).get(
      '/leases/rent-rows/lookup?q=%20P0182914%20'
    )

    expect(res.status).toBe(200)
    expect(spy).toHaveBeenCalledWith('P0182914')
    expect(res.body.kind).toBe('contact')
    expect(res.body.contactName).toBe('Andersson, Anna')
    expect(res.body.contactsUnavailable).toBe(false)
    expect(res.body.content[0].contactNames).toEqual(['Andersson, Anna'])
  })

  it('returns 400 for an empty query without calling leasing', async () => {
    const spy = jest.spyOn(leasingAdapter, 'lookupLeaseRentRows')
    const res = await request(app.callback()).get('/leases/rent-rows/lookup?q=')
    expect(res.status).toBe(400)
    expect(spy).not.toHaveBeenCalled()
  })

  it.each([
    ['not-found', 404],
    ['upstream-failed', 502],
    ['unknown', 500],
  ] as const)('maps %s to %i', async (err, status) => {
    jest
      .spyOn(leasingAdapter, 'lookupLeaseRentRows')
      .mockResolvedValue({ ok: false, err })
    const res = await request(app.callback()).get(
      '/leases/rent-rows/lookup?q=X'
    )
    expect(res.status).toBe(status)
    expect(res.body.error).toBe(err)
  })
})

describe('POST /leases/rent-rows/refresh', () => {
  it('answers 202 with leasing body', async () => {
    jest.spyOn(leasingAdapter, 'refreshLeaseRentRows').mockResolvedValue({
      ok: true,
      data: { started: true, refreshing: true },
    })
    const res = await request(app.callback()).post('/leases/rent-rows/refresh')
    expect(res.status).toBe(202)
    expect(res.body).toMatchObject({ started: true, refreshing: true })
  })

  it('returns 500 when leasing fails', async () => {
    jest
      .spyOn(leasingAdapter, 'refreshLeaseRentRows')
      .mockResolvedValue({ ok: false, err: 'unknown' })
    const res = await request(app.callback()).post('/leases/rent-rows/refresh')
    expect(res.status).toBe(500)
  })
})

describe('POST /leases/:leaseId/rent-rows/home-insurance-end-date', () => {
  const url = '/leases/L-1/rent-rows/home-insurance-end-date'

  it('changes the end date and returns the rows read back', async () => {
    const spy = jest
      .spyOn(leasingAdapter, 'setHomeInsuranceEndDate')
      .mockResolvedValue({
        ok: true,
        data: { changed: true, rentRows: [{ ...row, to: '2026-12-31' }] },
      })

    const res = await request(app.callback())
      .post(url)
      .send({ rowId: 'row-1', endDate: '2026-12-31', expectedTo: null })

    expect(res.status).toBe(200)
    expect(spy).toHaveBeenCalledWith('L-1', {
      rowId: 'row-1',
      endDate: '2026-12-31',
      expectedTo: null,
    })
    expect(res.body.content.rentRows[0].to).toBe('2026-12-31')
  })

  it('returns 400 for a badly formatted date', async () => {
    const spy = jest.spyOn(leasingAdapter, 'setHomeInsuranceEndDate')

    const res = await request(app.callback())
      .post(url)
      .send({ rowId: 'row-1', endDate: '31/12/2026', expectedTo: null })

    expect(res.status).toBe(400)
    expect(spy).not.toHaveBeenCalled()
  })

  it('returns 400 when expectedTo is missing', async () => {
    const spy = jest.spyOn(leasingAdapter, 'setHomeInsuranceEndDate')

    const res = await request(app.callback())
      .post(url)
      .send({ rowId: 'row-1', endDate: '2026-12-31' })

    expect(res.status).toBe(400)
    expect(spy).not.toHaveBeenCalled()
  })

  it.each([
    ['not-home-insurance', 422],
    ['end-before-start', 422],
    ['unchanged', 422],
    ['row-not-found', 404],
    ['lease-not-found', 404],
    ['changed-elsewhere', 409],
    ['update-failed', 500],
  ] as const)('maps %s to %i', async (err, status) => {
    jest
      .spyOn(leasingAdapter, 'setHomeInsuranceEndDate')
      .mockResolvedValue({ ok: false, err })

    const res = await request(app.callback())
      .post(url)
      .send({ rowId: 'row-1', endDate: '2026-12-31', expectedTo: null })

    expect(res.status).toBe(status)
    expect(res.body.error).toBe(err)
  })
})
