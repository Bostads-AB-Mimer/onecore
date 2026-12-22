import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'

import { routes } from '../../routes/lease-sync'
import * as tenfastAdapter from '../../adapters/tenfast/tenfast-adapter'
import * as cmlogLeaseAdapter from '../../adapters/xpand/cmlog-lease-adapter'
import * as tenantLeaseAdapter from '../../adapters/xpand/tenant-lease-adapter'
import * as leaseDocumentAdapter from '../../adapters/xpand/lease-document-adapter'
import * as factory from '../factories'

jest.mock('../../adapters/xpand/xpandDb', () => ({
  xpandDb: {},
}))

jest.mock('../../adapters/xpand/tenant-lease-adapter', () => ({
  getLeases: jest.fn(),
}))

jest.mock('../../adapters/xpand/lease-document-adapter', () => ({
  getSignedContractPdf: jest.fn().mockResolvedValue({ ok: true, data: null }),
  getTerminationDocumentPdf: jest
    .fn()
    .mockResolvedValue({ ok: true, data: null }),
}))

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(bodyParser())
app.use(router.routes())

const getLeases = jest.spyOn(tenantLeaseAdapter, 'getLeases')
const getLeaseChanges = jest.spyOn(cmlogLeaseAdapter, 'getLeaseChanges')
const importLease = jest.spyOn(tenfastAdapter, 'importLease')
const terminateLease = jest.spyOn(tenfastAdapter, 'terminateLease')
const voidLease = jest.spyOn(tenfastAdapter, 'voidLease')
const getLeaseByExternalId = jest.spyOn(tenfastAdapter, 'getLeaseByExternalId')
const hasTerminationFile = jest.spyOn(tenfastAdapter, 'hasTerminationFile')
const uploadTerminationFile = jest.spyOn(
  tenfastAdapter,
  'uploadTerminationFile'
)
const getTerminationDocumentPdf = jest.spyOn(
  leaseDocumentAdapter,
  'getTerminationDocumentPdf'
)
const getSignedContractPdf = jest.spyOn(
  leaseDocumentAdapter,
  'getSignedContractPdf'
)
const uploadLeaseFile = jest.spyOn(tenfastAdapter, 'uploadLeaseFile')

beforeEach(() => {
  jest.clearAllMocks()
  getLeaseByExternalId.mockResolvedValue({ ok: false, err: 'not-found' })
})

describe('GET /leases/sync', () => {
  it('returns 200 with changes when valid since param', async () => {
    const change = factory.leaseChange.build()

    getLeaseChanges.mockResolvedValueOnce([change])

    const res = await request(app.callback()).get(
      '/leases/sync?since=2024-01-01T00:00:00.000Z'
    )

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([
      { ...change, timestamp: change.timestamp.toISOString() },
    ])
  })

  it('returns 200 with changes when no since param (fallback)', async () => {
    const change = factory.leaseChange.build()

    getLeaseChanges.mockResolvedValueOnce([change])

    const res = await request(app.callback()).get('/leases/sync')

    expect(res.status).toBe(200)
    expect(res.body.content[0].timestamp).toBe(change.timestamp.toISOString())
    expect(getLeaseChanges).toHaveBeenCalledWith(null, undefined)
  })

  it('passes the contract type on and echoes it when given', async () => {
    // Arrange
    getLeaseChanges.mockResolvedValueOnce([])

    // Act
    const res = await request(app.callback())
      .get('/leases/sync')
      .query({ contractType: 'Kooperativ hyresrätt' })

    // Assert
    expect(res.status).toBe(200)
    expect(res.body.contractType).toBe('Kooperativ hyresrätt')
    expect(getLeaseChanges).toHaveBeenCalledWith(null, 'Kooperativ hyresrätt')
  })

  it('returns 400 for a contract type that is not synced', async () => {
    // Act
    const res = await request(app.callback())
      .get('/leases/sync')
      .query({ contractType: 'Campuskontrakt' })

    // Assert
    expect(res.status).toBe(400)
    expect(getLeaseChanges).not.toHaveBeenCalled()
  })

  it('returns 400 when invalid since param', async () => {
    const res = await request(app.callback()).get(
      '/leases/sync?since=not-a-date'
    )

    expect(res.status).toBe(400)
    expect(res.body.error).toBe(
      'Invalid since parameter, expected ISO 8601 date'
    )
  })
})

describe('POST /leases/sync', () => {
  it('returns 400 when leaseId is missing', async () => {
    const res = await request(app.callback())
      .post('/leases/sync')
      .send({ contactCode: 'P12345', action: 'create' })

    expect(res.status).toBe(400)
  })

  it('returns 400 when action is missing', async () => {
    const res = await request(app.callback()).post('/leases/sync').send({
      leaseId: '123-456/01',
      contactCode: 'P12345',
    })

    expect(res.status).toBe(400)
  })

  it('returns 400 when action is not in the enum', async () => {
    const res = await request(app.callback()).post('/leases/sync').send({
      leaseId: '123-456/01',
      contactCode: 'P12345',
      action: 'patch',
    })

    expect(res.status).toBe(400)
  })

  describe('action: create', () => {
    it('returns 400 when contactCode is missing for create', async () => {
      const res = await request(app.callback())
        .post('/leases/sync')
        .send({ leaseId: '123-456/01', action: 'create' })
      expect(res.status).toBe(400)
      expect(res.body.error).toBe('contactCode is required for action "create"')
    })

    it('returns 201 with action "created" on successful create', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          leaseStartDate: new Date('2026-01-01'),
        }),
      ])
      importLease.mockResolvedValueOnce({
        ok: true,
        data: { _id: 'tenfast-id', hasContractFile: false },
      })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'create',
      })

      expect(res.status).toBe(201)
      expect(res.body.content).toEqual({
        action: 'created',
        leaseId: '123-456/01',
        document: 'missing',
      })
      expect(uploadLeaseFile).not.toHaveBeenCalled()
    })

    it('attaches the signed contract from xpand and answers document "attached"', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          leaseStartDate: new Date('2026-01-01'),
        }),
      ])
      importLease.mockResolvedValueOnce({
        ok: true,
        data: { _id: 'tenfast-id', hasContractFile: false },
      })
      getSignedContractPdf.mockResolvedValueOnce({
        ok: true,
        data: { filename: 'kontrakt.pdf', content: Buffer.from('pdf') },
      })
      uploadLeaseFile.mockResolvedValueOnce({ ok: true, data: undefined })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'create',
      })

      expect(res.status).toBe(201)
      expect(res.body.content.document).toBe('attached')
      expect(getLeaseByExternalId).not.toHaveBeenCalled()
      expect(uploadLeaseFile).toHaveBeenCalledWith(
        'tenfast-id',
        Buffer.from('pdf'),
        'kontrakt.pdf'
      )
    })

    it('does not upload the signed contract again when the Tenfast lease already has one', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          leaseStartDate: new Date('2026-01-01'),
        }),
      ])
      importLease.mockResolvedValueOnce({
        ok: true,
        data: { _id: 'tenfast-id', hasContractFile: true },
      })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'create',
      })

      expect(res.status).toBe(201)
      expect(res.body.content.document).toBe('already-attached')
      expect(getSignedContractPdf).not.toHaveBeenCalled()
      expect(uploadLeaseFile).not.toHaveBeenCalled()
    })

    it('answers 201 with document "failed" when the contract PDF upload fails', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          leaseStartDate: new Date('2026-01-01'),
        }),
      ])
      importLease.mockResolvedValueOnce({
        ok: true,
        data: { _id: 'tenfast-id', hasContractFile: false },
      })
      getSignedContractPdf.mockResolvedValueOnce({
        ok: true,
        data: { filename: 'kontrakt.pdf', content: Buffer.from('pdf') },
      })
      uploadLeaseFile.mockResolvedValueOnce({ ok: false, err: 'upload-failed' })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'create',
      })

      expect(res.status).toBe(201)
      expect(res.body.content).toMatchObject({
        action: 'created',
        document: 'failed',
        documentError: 'contract-pdf-upload-failed',
      })
    })

    it('answers 201 with document "failed" when the xpand contract lookup fails', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          leaseStartDate: new Date('2026-01-01'),
        }),
      ])
      importLease.mockResolvedValueOnce({
        ok: true,
        data: { _id: 'tenfast-id', hasContractFile: false },
      })
      getSignedContractPdf.mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'create',
      })

      expect(res.status).toBe(201)
      expect(res.body.content).toMatchObject({
        document: 'failed',
        documentError: 'contract-pdf-lookup-failed',
      })
      expect(uploadLeaseFile).not.toHaveBeenCalled()
    })

    it('returns 404 when xpand lease not found on create', async () => {
      getLeases.mockResolvedValueOnce([])

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'create',
      })

      expect(res.status).toBe(404)
      expect(res.body.error).toBe('Lease not found in xpand')
    })

    it('returns 400 when xpand lease has no leaseStartDate', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          leaseStartDate: undefined as unknown as Date,
        }),
      ])

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'create',
      })

      expect(res.status).toBe(400)
      expect(res.body.error).toBe('xpand lease has no leaseStartDate')
    })

    it('returns 500 when importLease fails', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          leaseStartDate: new Date('2026-01-01'),
        }),
      ])
      importLease.mockResolvedValueOnce({
        ok: false,
        err: 'unknown',
      })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'create',
      })

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('unknown')
    })

    it("returns 409 with Tenfast's reason when Tenfast rejects the lease", async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          leaseStartDate: new Date('2026-01-01'),
        }),
      ])
      importLease.mockResolvedValueOnce({
        ok: false,
        err: 'lease-rejected',
        status: 409,
        tenfastError: 'AVTAL_OVERLAP',
      })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'create',
      })

      expect(res.status).toBe(409)
      expect(res.body.error).toBe('lease-rejected')
      expect(res.body.detail).toBe('Tenfast 409 AVTAL_OVERLAP')
    })

    it('returns 409 with the detail when the lease number is taken', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          leaseStartDate: new Date('2026-01-01'),
        }),
      ])
      importLease.mockResolvedValueOnce({
        ok: false,
        err: 'lease-number-taken',
        detail: '123-456/01 is held by a voided lease in Tenfast',
      })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'create',
      })

      expect(res.status).toBe(409)
      expect(res.body.error).toBe('lease-number-taken')
      expect(res.body.detail).toBe(
        '123-456/01 is held by a voided lease in Tenfast'
      )
    })

    it('returns 409 with the detail when the start date differs in Tenfast', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          leaseStartDate: new Date('2026-01-01'),
        }),
      ])
      importLease.mockResolvedValueOnce({
        ok: false,
        err: 'lease-start-date-mismatch',
        detail:
          '123-456/01 in Tenfast is active from 2025-03-01, Xpand starts 2026-01-01',
      })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'create',
      })

      expect(res.status).toBe(409)
      expect(res.body.error).toBe('lease-start-date-mismatch')
      expect(res.body.detail).toBe(
        '123-456/01 in Tenfast is active from 2025-03-01, Xpand starts 2026-01-01'
      )
    })
  })

  describe('action: terminate', () => {
    it('does not require contact for terminate', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          lastDebitDate: new Date('2026-04-30'),
        }),
      ])
      terminateLease.mockResolvedValueOnce({
        ok: true,
        data: {
          action: 'terminated',
          leaseId: '123-456/01',
          tenfastLeaseId: 'tenfast-id',
        },
      })
      hasTerminationFile.mockResolvedValueOnce({ ok: true, data: true })

      const res = await request(app.callback())
        .post('/leases/sync')
        .send({ leaseId: '123-456/01', action: 'terminate' })

      expect(res.status).toBe(200)
    })

    it('returns 200 with action "terminated" on success', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          lastDebitDate: new Date('2026-04-30'),
        }),
      ])
      terminateLease.mockResolvedValueOnce({
        ok: true,
        data: {
          action: 'terminated',
          leaseId: '123-456/01',
          tenfastLeaseId: 'tenfast-id',
        },
      })
      hasTerminationFile.mockResolvedValueOnce({ ok: true, data: true })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'terminate',
      })

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual({
        action: 'terminated',
        leaseId: '123-456/01',
        document: 'already-attached',
      })
    })

    it('answers document "missing" when xpand has no uppsägning PDF', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          lastDebitDate: new Date('2026-04-30'),
        }),
      ])
      terminateLease.mockResolvedValueOnce({
        ok: true,
        data: {
          action: 'terminated',
          leaseId: '123-456/01',
          tenfastLeaseId: 'tenfast-id',
        },
      })
      hasTerminationFile.mockResolvedValueOnce({ ok: true, data: false })
      getTerminationDocumentPdf.mockResolvedValueOnce({ ok: true, data: null })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        action: 'terminate',
      })

      expect(res.status).toBe(200)
      expect(res.body.content.document).toBe('missing')
      expect(uploadTerminationFile).not.toHaveBeenCalled()
    })

    it('returns 500 when the uppsägning PDF upload fails, so core queues the row', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          lastDebitDate: new Date('2026-04-30'),
        }),
      ])
      terminateLease.mockResolvedValueOnce({
        ok: true,
        data: {
          action: 'terminated',
          leaseId: '123-456/01',
          tenfastLeaseId: 'tenfast-id',
        },
      })
      hasTerminationFile.mockResolvedValueOnce({ ok: true, data: false })
      getTerminationDocumentPdf.mockResolvedValueOnce({
        ok: true,
        data: { filename: 'Uppsägning.pdf', content: Buffer.from('pdf') },
      })
      uploadTerminationFile.mockResolvedValueOnce({
        ok: false,
        err: 'upload-failed',
      })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        action: 'terminate',
      })

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('termination-pdf-upload-failed')
    })

    it('returns 500 when the Tenfast termination file check fails', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          lastDebitDate: new Date('2026-04-30'),
        }),
      ])
      terminateLease.mockResolvedValueOnce({
        ok: true,
        data: {
          action: 'terminated',
          leaseId: '123-456/01',
          tenfastLeaseId: 'tenfast-id',
        },
      })
      hasTerminationFile.mockResolvedValueOnce({
        ok: false,
        err: 'lookup-failed',
      })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        action: 'terminate',
      })

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('termination-pdf-check-failed')
      expect(getTerminationDocumentPdf).not.toHaveBeenCalled()
    })

    it('returns 404 when xpand lease not found', async () => {
      getLeases.mockResolvedValueOnce([])

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'terminate',
      })

      expect(res.status).toBe(404)
      expect(res.body.error).toBe('Lease not found in xpand')
    })

    it('returns 400 when xpand lease has no lastDebitDate', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          lastDebitDate: undefined,
        }),
      ])

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'terminate',
      })

      expect(res.status).toBe(400)
      expect(res.body.error).toBe('xpand lease has no lastDebitDate')
    })

    it('returns 200 action "skipped" when tenfast lease not found', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          lastDebitDate: new Date('2026-04-30'),
        }),
      ])
      terminateLease.mockResolvedValueOnce({
        ok: false,
        err: 'lease-not-found',
      })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'terminate',
      })

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual({
        action: 'skipped',
        leaseId: '123-456/01',
      })
    })

    it('returns 200 action "skipped" when adapter returns already-terminated success', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          lastDebitDate: new Date('2026-04-30'),
        }),
      ])
      terminateLease.mockResolvedValueOnce({
        ok: true,
        data: {
          action: 'skipped',
          leaseId: '123-456/01',
          tenfastLeaseId: 'tenfast-id',
          skipReason: 'already-terminated',
        },
      })
      hasTerminationFile.mockResolvedValueOnce({ ok: true, data: true })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'terminate',
      })

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual({
        action: 'skipped',
        leaseId: '123-456/01',
        document: 'already-attached',
      })
      expect(hasTerminationFile).toHaveBeenCalled()
    })

    it('uploads uppsägning PDF when terminate returns skipped but file is missing', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          lastDebitDate: new Date('2026-04-30'),
        }),
      ])
      terminateLease.mockResolvedValueOnce({
        ok: true,
        data: {
          action: 'skipped',
          leaseId: '123-456/01',
          tenfastLeaseId: 'tenfast-id',
          skipReason: 'already-terminated',
        },
      })
      hasTerminationFile.mockResolvedValueOnce({ ok: true, data: false })
      getTerminationDocumentPdf.mockResolvedValueOnce({
        ok: true,
        data: {
          filename: 'Uppsägning av bostad.pdf',
          content: Buffer.from('pdf'),
        },
      })
      uploadTerminationFile.mockResolvedValueOnce({ ok: true, data: undefined })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        action: 'terminate',
      })

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual({
        action: 'skipped',
        leaseId: '123-456/01',
        document: 'attached',
      })
      expect(uploadTerminationFile).toHaveBeenCalledWith(
        'tenfast-id',
        Buffer.from('pdf'),
        'Uppsägning av bostad.pdf'
      )
    })

    it('fails when Tenfast says no termination is required but ends the lease on another date', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          lastDebitDate: new Date('2026-12-31'),
        }),
      ])
      terminateLease.mockResolvedValueOnce({
        ok: false,
        err: 'end-date-mismatch',
        tenfastEndDate: '2026-04-30',
        endDate: '2026-12-31',
      })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        action: 'terminate',
      })

      expect(res.status).toBe(409)
      expect(res.body.error).toBe('end-date-mismatch')
      expect(res.body.detail).toBe('Tenfast 2026-04-30, Xpand 2026-12-31')
      expect(hasTerminationFile).not.toHaveBeenCalled()
    })

    it('skips the uppsägning document when Tenfast says no termination is required', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          lastDebitDate: new Date('2026-04-30'),
        }),
      ])
      terminateLease.mockResolvedValueOnce({
        ok: true,
        data: {
          action: 'skipped',
          leaseId: '123-456/01',
          tenfastLeaseId: 'tenfast-id',
          skipReason: 'not-required',
        },
      })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        action: 'terminate',
      })

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual({
        action: 'skipped',
        leaseId: '123-456/01',
      })
      expect(hasTerminationFile).not.toHaveBeenCalled()
      expect(getTerminationDocumentPdf).not.toHaveBeenCalled()
    })

    it('uploads uppsägning PDF after successful terminate', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          lastDebitDate: new Date('2026-04-30'),
        }),
      ])
      terminateLease.mockResolvedValueOnce({
        ok: true,
        data: {
          action: 'terminated',
          leaseId: '123-456/01',
          tenfastLeaseId: 'tenfast-id',
        },
      })
      hasTerminationFile.mockResolvedValueOnce({ ok: true, data: false })
      getTerminationDocumentPdf.mockResolvedValueOnce({
        ok: true,
        data: {
          filename: 'Uppsägning av bostad.pdf',
          content: Buffer.from('pdf'),
        },
      })
      uploadTerminationFile.mockResolvedValueOnce({ ok: true, data: undefined })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        action: 'terminate',
      })

      expect(res.status).toBe(200)
      expect(res.body.content.document).toBe('attached')
      expect(uploadTerminationFile).toHaveBeenCalledWith(
        'tenfast-id',
        Buffer.from('pdf'),
        'Uppsägning av bostad.pdf'
      )
    })

    it('skips uppsägning upload when Tenfast already has a termination file', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          lastDebitDate: new Date('2026-04-30'),
        }),
      ])
      terminateLease.mockResolvedValueOnce({
        ok: true,
        data: {
          action: 'terminated',
          leaseId: '123-456/01',
          tenfastLeaseId: 'tenfast-id',
        },
      })
      hasTerminationFile.mockResolvedValueOnce({ ok: true, data: true })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        action: 'terminate',
      })

      expect(res.status).toBe(200)
      expect(getTerminationDocumentPdf).not.toHaveBeenCalled()
      expect(uploadTerminationFile).not.toHaveBeenCalled()
    })

    it('returns 500 when terminate fails with non-idempotent error', async () => {
      getLeases.mockResolvedValueOnce([
        factory.lease.build({
          leaseId: '123-456/01',
          lastDebitDate: new Date('2026-04-30'),
        }),
      ])
      terminateLease.mockResolvedValueOnce({
        ok: false,
        err: 'terminate-failed',
      })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'terminate',
      })

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('terminate-failed')
    })
  })

  describe('action: void', () => {
    it('does not require contact for void', async () => {
      voidLease.mockResolvedValueOnce({
        ok: true,
        data: { action: 'voided', leaseId: '123-456/01' },
      })

      const res = await request(app.callback())
        .post('/leases/sync')
        .send({ leaseId: '123-456/01', action: 'void' })

      expect(res.status).toBe(200)
    })

    it('returns 200 with action "voided" on success', async () => {
      voidLease.mockResolvedValueOnce({
        ok: true,
        data: { action: 'voided', leaseId: '123-456/01' },
      })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'void',
      })

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual({
        action: 'voided',
        leaseId: '123-456/01',
      })
    })

    it('returns 200 action "skipped" when tenfast lease not found', async () => {
      voidLease.mockResolvedValueOnce({ ok: false, err: 'lease-not-found' })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'void',
      })

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual({
        action: 'skipped',
        leaseId: '123-456/01',
      })
    })

    it('returns 500 when void fails', async () => {
      voidLease.mockResolvedValueOnce({ ok: false, err: 'void-failed' })

      const res = await request(app.callback()).post('/leases/sync').send({
        leaseId: '123-456/01',
        contactCode: 'P12345',
        action: 'void',
      })

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('void-failed')
    })
  })
})
