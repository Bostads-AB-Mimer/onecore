import { LeaseStatus } from '@onecore/types'

import * as factory from './factories'
import { lookupRentRows } from '../services/lease-rent-row-lookup'
import type {
  TenfastInvoiceRow,
  YearMonthDayString,
} from '../adapters/tenfast/schemas'

// Test dates are written as literal yyyy-mm-dd strings
const ymd = (s: string) => s as YearMonthDayString

const row = (id: string): TenfastInvoiceRow => ({
  _id: id,
  amount: 100,
  vat: 0,
  article: null,
  label: `row ${id}`,
  from: ymd('2026-01-01'),
})

const makeDeps = (
  overrides: Partial<Parameters<typeof lookupRentRows>[1]>
) => ({
  getLeaseByLeaseId: jest
    .fn()
    .mockResolvedValue({ ok: false, err: 'not-found' }),
  getTenantByContactCode: jest.fn().mockResolvedValue({ ok: true, data: null }),
  getLeasesByTenantId: jest.fn().mockResolvedValue({ ok: true, data: [] }),
  getArticles: jest.fn().mockResolvedValue([]),
  resolveHomeInsuranceArticleId: jest.fn().mockResolvedValue(null),
  ...overrides,
})

describe(lookupRentRows, () => {
  it('finds a lease by lease id', async () => {
    const lease = factory.tenfastLease.build({
      externalId: '101-001-08-0201/05',
      hyror: [row('r1'), row('r2')],
    })
    const deps = makeDeps({
      getLeaseByLeaseId: jest.fn().mockResolvedValue({ ok: true, data: lease }),
    })

    const res = await lookupRentRows('101-001-08-0201/05', deps)

    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.data.kind).toBe('lease')
    expect(res.data.leaseCount).toBe(1)
    expect(res.data.contactName).toBeNull()
    expect(res.data.content.map((r) => r.leaseId)).toEqual([
      '101-001-08-0201/05',
      '101-001-08-0201/05',
    ])
    expect(deps.getTenantByContactCode).not.toHaveBeenCalled()
  })

  it("falls back to contact code and returns all the tenant's leases", async () => {
    const tenant = factory.tenfastTenant.build({
      _id: 'tenant-1',
      name: { first: 'Anna', last: 'Svensson' },
      isCompany: false,
    })
    const leases = [
      factory.tenfastLease.build({ externalId: 'A-1', hyror: [row('a')] }),
      factory.tenfastLease.build({
        externalId: 'B-1',
        stage: 'archived',
        hyror: [row('b')],
      }),
    ]
    const getLeasesByTenantId = jest
      .fn()
      .mockResolvedValue({ ok: true, data: leases })
    const deps = makeDeps({
      getTenantByContactCode: jest
        .fn()
        .mockResolvedValue({ ok: true, data: tenant }),
      getLeasesByTenantId,
    })

    const res = await lookupRentRows('P123456', deps)

    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.data.kind).toBe('contact')
    expect(res.data.contactName).toBe('Anna Svensson')
    expect(res.data.leaseCount).toBe(2)
    expect(res.data.content.map((r) => r.leaseId)).toEqual(['A-1', 'B-1'])
    // Archived leases must be included, so every status is asked for
    const filters = getLeasesByTenantId.mock.calls[0][1]
    expect(filters.status).toEqual(
      expect.arrayContaining([
        'current',
        'upcoming',
        'about-to-end',
        'ended',
        'preliminary-terminated',
        'pending-signature',
        'not-sent',
      ])
    )
  })

  it('trims and upper-cases the query', async () => {
    const deps = makeDeps({})

    await lookupRentRows(' p123456 ', deps)

    expect(deps.getLeaseByLeaseId).toHaveBeenCalledWith('P123456')
    expect(deps.getTenantByContactCode).toHaveBeenCalledWith('P123456')
  })

  it('returns not-found when neither exists', async () => {
    const res = await lookupRentRows('X1', makeDeps({}))

    expect(res).toEqual({ ok: false, err: 'not-found' })
  })

  it('returns upstream-failed when Tenfast fails', async () => {
    const leaseFails = await lookupRentRows(
      'X1',
      makeDeps({
        getLeaseByLeaseId: jest
          .fn()
          .mockResolvedValue({ ok: false, err: 'unknown' }),
      })
    )
    const tenantFails = await lookupRentRows(
      'X1',
      makeDeps({
        getTenantByContactCode: jest
          .fn()
          .mockResolvedValue({ ok: false, err: 'could-not-retrieve-tenant' }),
      })
    )
    const leasesFail = await lookupRentRows(
      'X1',
      makeDeps({
        getTenantByContactCode: jest.fn().mockResolvedValue({
          ok: true,
          data: factory.tenfastTenant.build(),
        }),
        getLeasesByTenantId: jest
          .fn()
          .mockResolvedValue({ ok: false, err: 'unknown' }),
      })
    )

    expect(leaseFails).toEqual({ ok: false, err: 'upstream-failed' })
    expect(tenantFails).toEqual({ ok: false, err: 'upstream-failed' })
    expect(leasesFail).toEqual({ ok: false, err: 'upstream-failed' })
  })

  it('national ids are empty on a pending-signature lease in the result', async () => {
    const lease = factory.tenfastLease.build({
      externalId: 'P-1',
      stage: 'signingInProgress',
      hyror: [row('r1')],
      hyresgaster: [
        factory.tenfastTenant.build({ idbeteckning: '198001011234' }),
      ],
    })
    const deps = makeDeps({
      getLeaseByLeaseId: jest.fn().mockResolvedValue({ ok: true, data: lease }),
    })

    const res = await lookupRentRows('P-1', deps)

    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.data.content[0].leaseStatus).toBe(LeaseStatus.PendingSignature)
    expect(res.data.content[0].nationalIds).toEqual([])
  })

  it.each([
    '198001011234',
    '19800101-1234',
    '8001011234',
    '800101-1234',
    '800101+1234',
    ' 19800101-1234 ',
  ])(
    'answers not-found for personnummer-shaped %p without calling Tenfast',
    async (q) => {
      const deps = makeDeps({})

      const res = await lookupRentRows(q, deps)

      expect(res).toEqual({ ok: false, err: 'not-found' })
      expect(deps.getLeaseByLeaseId).not.toHaveBeenCalled()
      expect(deps.getTenantByContactCode).not.toHaveBeenCalled()
      expect(deps.getLeasesByTenantId).not.toHaveBeenCalled()
      expect(deps.getArticles).not.toHaveBeenCalled()
    }
  )

  it.each(['P123456', '101-001-08-0201/05', '12345678901', '800101-12345'])(
    'still looks up %p in Tenfast',
    async (q) => {
      const deps = makeDeps({})

      await lookupRentRows(q, deps)

      expect(deps.getLeaseByLeaseId).toHaveBeenCalled()
    }
  )
})
