jest.mock('@onecore/utilities', () => {
  const actual = jest.requireActual('@onecore/utilities')
  return {
    ...actual,
    // createExcelExport lazy-loads exceljs via a dynamic import, which
    // requires --experimental-vm-modules under Jest's CJS transform.
    // Route tests only need to assert on status/params, not real xlsx bytes.
    // Configured per-test since beforeEach(jest.resetAllMocks) clears this.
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
import { AxiosError, AxiosHeaders } from 'axios'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'
import {
  Contact,
  Lease,
  leasing,
  schemas,
  LeaseStatus,
  LeaseType,
} from '@onecore/types'

import { routes } from '../index'
import * as tenantLeaseAdapter from '../../../adapters/leasing-adapter'
import * as leasesAdapter from '../../../adapters/leasing-adapter/leases'
import * as propertyBaseAdapter from '../../../adapters/property-base-adapter'
import * as propertyManagementAdapter from '../../../adapters/property-management-adapter'
import { contactsAdapter } from '../../../adapters/contacts-adapter'
import * as factory from '../../../../test/factories'
import { Lease as LeaseSchema } from '../schemas/lease'
import * as utilities from '@onecore/utilities'
import { PaginatedResponse } from '@onecore/utilities'

const buildPaginatedResponse = <T>(
  content: T[] = []
): PaginatedResponse<T> => ({
  content,
  _meta: {
    totalRecords: content.length,
    page: 1,
    limit: 500,
    count: content.length,
  },
  _links: [],
})

const buildLeaseSearchResult = (
  overrides: Partial<leasing.v1.LeaseSearchResult> = {}
): leasing.v1.LeaseSearchResult => ({
  leaseId: '705-001-01-0101/1',
  objectTypeCode: 'Bostad',
  leaseType: LeaseType.HousingContract,
  contacts: [
    { contactCode: 'P158770', name: 'Test Testsson', email: null, phone: null },
  ],
  address: 'Testgatan 1',
  postalCode: '72216',
  city: 'Västerås',
  startDate: new Date('2024-01-01'),
  endDate: null,
  lastDebitDate: null,
  signedAt: null,
  createdAt: null,
  status: LeaseStatus.Current,
  rentalObjectCode: '705-001-01-0101',
  ...overrides,
})

type TestUser = { realm_access: { roles: string[] } }

// A staff token, as property-tree sends.
const STAFF: TestUser = { realm_access: { roles: ['api-access'] } }
// An integration token that route-roles lets into /leases/search only.
const INTEGRATION: TestUser = { realm_access: { roles: ['leases:read'] } }

let mockUser: TestUser = STAFF

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(bodyParser())
app.use((ctx, next) => {
  ctx.state.user = mockUser
  return next()
})
app.use(router.routes())

beforeEach(jest.resetAllMocks)
beforeEach(() => {
  mockUser = STAFF
})
describe('leases routes', () => {
  const leaseMock: Lease = factory.lease.build()

  describe('GET /leases/by-rental-object-code/:rentalObjectCode', () => {
    it('responds with 400 for invalid query parameters', async () => {
      const res = await request(app.callback()).get(
        '/leases/by-rental-object-code/123?status=invalid'
      )

      expect(res.status).toBe(400)
      expect(res.body).toMatchObject({
        reason: 'Invalid query parameters',
        error: expect.any(Object),
      })
    })

    it('responds with 500 if adapter fails', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getLeasesByRentalObjectCode')
        .mockRejectedValue(new Error('Adapter error'))

      const res = await request(app.callback()).get(
        '/leases/by-rental-object-code/123'
      )

      expect(res.status).toBe(500)
    })

    it('responds with a list of leases for valid query parameters', async () => {
      const getLeasesByRentalObjectCodeSpy = jest
        .spyOn(tenantLeaseAdapter, 'getLeasesByRentalObjectCode')
        .mockResolvedValue(factory.lease.buildList(1))

      const res = await request(app.callback()).get(
        '/leases/by-rental-object-code/123?status=current'
      )

      expect(res.status).toBe(200)
      expect(getLeasesByRentalObjectCodeSpy).toHaveBeenCalledWith(
        '123',
        expect.objectContaining({
          status: ['current'],
        })
      )

      expect(() => LeaseSchema.array().parse(res.body.content)).not.toThrow()
    })

    it('responds with 500 when leasing returns leases that do not match the schema', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getLeasesByRentalObjectCode')
        .mockResolvedValue([factory.lease.build({ leaseId: 123 as never })])

      const res = await request(app.callback()).get(
        '/leases/by-rental-object-code/123'
      )

      expect(res.status).toBe(500)
      expect(res.body).toMatchObject({ error: 'Invalid lease data' })
    })

    it('responds with every lease when a holder is an organisation without an organisation number', async () => {
      const person = factory.contactsServiceContact.build()
      const organisation =
        factory.contactsServiceOrganisationWithoutNumber('I000001')
      jest
        .spyOn(contactsAdapter, 'getByContactCodeBatch')
        .mockResolvedValue({ ok: true, data: [person, organisation] })
      jest
        .spyOn(tenantLeaseAdapter, 'getLeasesByRentalObjectCode')
        .mockResolvedValue([
          factory.lease.build({ tenantContactIds: [person.contactCode] }),
          factory.lease.build({ tenantContactIds: [organisation.contactCode] }),
        ])

      const res = await request(app.callback()).get(
        '/leases/by-rental-object-code/123?includeContacts=true'
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toHaveLength(2)
      expect(res.body.content[1].tenants).toMatchObject([
        { contactCode: 'I000001', nationalRegistrationNumber: '' },
      ])
    })
  })

  describe('GET /leases/by-contact-code/:contactCode', () => {
    it('responds with 400 for invalid query parameters', async () => {
      const res = await request(app.callback()).get(
        '/leases/by-contact-code/123?includeContacts=invalid'
      )

      expect(res.status).toBe(400)
      expect(res.body).toMatchObject({
        reason: 'Invalid query parameters',
        error: expect.any(Object),
      })
    })

    it('responds with 400 for invalid query parameters', async () => {
      const res = await request(app.callback()).get(
        '/leases/by-contact-code/123?status=invalid'
      )

      expect(res.status).toBe(400)
      expect(res.body).toMatchObject({
        reason: 'Invalid query parameters',
        error: expect.any(Object),
      })
    })

    it('responds with 500 if adapter fails', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getLeasesByContactCode')
        .mockRejectedValue(new Error('Adapter error'))

      const res = await request(app.callback()).get(
        '/leases/by-contact-code/123'
      )

      expect(res.status).toBe(500)
    })

    it('responds with a list of leases for valid query parameters', async () => {
      const tenant = factory.contactsServiceContact.build()
      jest
        .spyOn(contactsAdapter, 'getByContactCodeBatch')
        .mockResolvedValue({ ok: true, data: [tenant] })

      const getLeasesByContactCodeSpy = jest
        .spyOn(tenantLeaseAdapter, 'getLeasesByContactCode')
        .mockResolvedValue([
          { ...leaseMock, tenantContactIds: [tenant.contactCode] },
        ])

      const res = await request(app.callback()).get(
        '/leases/by-contact-code/123?status=current,upcoming,about-to-end&includeContacts=true'
      )

      expect(res.status).toBe(200)
      expect(getLeasesByContactCodeSpy).toHaveBeenCalledWith(
        '123',
        expect.objectContaining({
          status: ['current', 'upcoming', 'about-to-end'],
          includeContacts: true,
        })
      )

      expect(() => LeaseSchema.array().parse(res.body.content)).not.toThrow()
    })

    it('responds with 500 when leasing returns leases that do not match the schema', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getLeasesByContactCode')
        .mockResolvedValue([factory.lease.build({ leaseId: 123 as never })])

      const res = await request(app.callback()).get(
        '/leases/by-contact-code/123'
      )

      expect(res.status).toBe(500)
      expect(res.body).toMatchObject({ error: 'Invalid lease data' })
    })

    it('passes includeSubletLeases on to leasing', async () => {
      const { contactCode } = factory.contact.build()
      const getLeasesByContactCodeSpy = jest
        .spyOn(tenantLeaseAdapter, 'getLeasesByContactCode')
        .mockResolvedValue([])

      const res = await request(app.callback()).get(
        `/leases/by-contact-code/${contactCode}?includeSubletLeases=true`
      )

      expect(res.status).toBe(200)
      expect(getLeasesByContactCodeSpy).toHaveBeenCalledWith(
        contactCode,
        expect.objectContaining({ includeSubletLeases: true })
      )
    })

    describe('with a sublet tenant', () => {
      const firstHand = factory.contactsServiceContact.build()
      const sublet = factory.contactsServiceContact.build()
      const subletLease = factory.lease.build({
        tenantContactIds: [firstHand.contactCode],
        subletContactId: sublet.contactCode,
      })
      const url = `/leases/by-contact-code/${sublet.contactCode}?includeContacts=true`

      beforeEach(() => {
        jest
          .spyOn(tenantLeaseAdapter, 'getLeasesByContactCode')
          .mockResolvedValue([subletLease])
      })

      it('adds the sublet contact tagged as subletTenant', async () => {
        const getContactsSpy = jest
          .spyOn(contactsAdapter, 'getByContactCodeBatch')
          .mockResolvedValue({ ok: true, data: [firstHand, sublet] })

        const res = await request(app.callback()).get(url)

        expect(res.status).toBe(200)
        expect(getContactsSpy).toHaveBeenCalledTimes(1)
        expect(getContactsSpy).toHaveBeenCalledWith(
          [firstHand.contactCode, sublet.contactCode],
          { includePhone: true, includeEmail: true, includeAddress: true }
        )
        expect(res.body.content[0].tenants).toEqual([
          expect.objectContaining({
            contactCode: firstHand.contactCode,
            isTenant: true,
          }),
          expect.objectContaining({
            contactCode: sublet.contactCode,
            leaseContactType: 'subletTenant',
            isTenant: false,
          }),
        ])
      })

      it('returns the lease without the sublet contact when that contact does not exist', async () => {
        jest
          .spyOn(contactsAdapter, 'getByContactCodeBatch')
          .mockResolvedValue({ ok: true, data: [firstHand] })

        const res = await request(app.callback()).get(url)

        expect(res.status).toBe(200)
        expect(res.body.content[0].tenants).toEqual([
          expect.objectContaining({ contactCode: firstHand.contactCode }),
        ])
        expect(res.body.content[0].subletContactId).toBe(sublet.contactCode)
      })

      it('fails when the contact lookup fails', async () => {
        jest
          .spyOn(contactsAdapter, 'getByContactCodeBatch')
          .mockResolvedValue({ ok: false, err: 'unknown', statusCode: 500 })

        const res = await request(app.callback()).get(url)

        expect(res.status).toBe(500)
        expect(res.body.error).toBe('unknown')
      })

      it('still fails when a first-hand tenant cannot be found', async () => {
        jest
          .spyOn(contactsAdapter, 'getByContactCodeBatch')
          .mockResolvedValue({ ok: true, data: [sublet] })

        const res = await request(app.callback()).get(url)

        expect(res.status).toBe(500)
        expect(res.body.error).toBe('no-contact')
      })
    })

    describe('with a tenant with protected identity', () => {
      const redacted = factory.contactsServiceContact.build({
        protectedIdentity: true,
        personal: {
          nationalId: 'redacted',
          birthDate: 'redacted',
          firstName: 'redacted',
          lastName: 'redacted',
          fullName: 'redacted',
        },
        communication: {
          phoneNumbers: [],
          emailAddresses: [],
          specialAttention: false,
        },
        addresses: [],
      })
      const unredacted = factory.contactsServiceContact.build({
        contactCode: redacted.contactCode,
        protectedIdentity: true,
      })
      const lease = factory.lease.build({
        tenantContactIds: [redacted.contactCode],
      })
      const url = `/leases/by-contact-code/${redacted.contactCode}?includeContacts=true`

      beforeEach(() => {
        jest
          .spyOn(tenantLeaseAdapter, 'getLeasesByContactCode')
          .mockResolvedValue([lease])
      })

      it('shows the tenant when Tenfast has a lease for them', async () => {
        jest
          .spyOn(leasesAdapter, 'getLeasesByContactCode')
          .mockResolvedValue([lease])
        const getContactsSpy = jest
          .spyOn(contactsAdapter, 'getByContactCodeBatch')
          .mockResolvedValueOnce({ ok: true, data: [redacted] })
          .mockResolvedValueOnce({ ok: true, data: [unredacted] })

        const res = await request(app.callback()).get(url)

        expect(res.status).toBe(200)
        expect(getContactsSpy).toHaveBeenLastCalledWith(
          [redacted.contactCode],
          expect.objectContaining({ verifiedTenants: true })
        )
        expect(res.body.content[0].tenants).toEqual([
          expect.objectContaining({
            contactCode: redacted.contactCode,
            fullName: unredacted.personal.fullName,
            protectedIdentity: true,
            protectedIdentityDetails: 'shown',
          }),
        ])
      })

      it('responds 200 with the tenant redacted when they are not a tenant in Tenfast', async () => {
        jest
          .spyOn(leasesAdapter, 'getLeasesByContactCode')
          .mockResolvedValue([])
        jest
          .spyOn(contactsAdapter, 'getByContactCodeBatch')
          .mockResolvedValue({ ok: true, data: [redacted] })

        const res = await request(app.callback()).get(url)

        expect(res.status).toBe(200)
        expect(res.body.content[0].tenants).toEqual([
          expect.objectContaining({
            contactCode: redacted.contactCode,
            firstName: null,
            lastName: null,
            fullName: null,
            nationalRegistrationNumber: '',
            birthDate: null,
            protectedIdentity: true,
            protectedIdentityDetails: 'withheld',
          }),
        ])
      })
    })
  })

  describe('GET /leases/by-pnr/:pnr', () => {
    it('responds with a list of leases', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getContactForPnr')
        .mockResolvedValue(factory.contact.build())
      const getLeasesSpy = jest
        .spyOn(tenantLeaseAdapter, 'getLeasesByContactCode')
        .mockResolvedValue([leaseMock])

      const res = await request(app.callback()).get(
        '/leases/by-pnr/101010-1010'
      )
      expect(res.status).toBe(200)
      expect(getLeasesSpy).toHaveBeenCalled()
      expect(() => LeaseSchema.array().parse(res.body.content)).not.toThrow()
    })

    it('responds with an empty list when the pnr matches no contact', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getContactForPnr')
        .mockResolvedValue(null as unknown as Contact)
      const getLeasesSpy = jest.spyOn(
        tenantLeaseAdapter,
        'getLeasesByContactCode'
      )

      const res = await request(app.callback()).get(
        '/leases/by-pnr/101010-1010'
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([])
      expect(getLeasesSpy).not.toHaveBeenCalled()
    })

    it('responds with 500 when leasing returns leases that do not match the schema', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getContactForPnr')
        .mockResolvedValue(factory.contact.build())
      jest
        .spyOn(tenantLeaseAdapter, 'getLeasesByContactCode')
        .mockResolvedValue([factory.lease.build({ leaseId: 123 as never })])

      const res = await request(app.callback()).get(
        '/leases/by-pnr/101010-1010'
      )

      expect(res.status).toBe(500)
      expect(res.body).toMatchObject({ error: 'Invalid lease data' })
    })
  })

  describe('GET /leases/:id', () => {
    it('responds with lease', async () => {
      const getLeaseSpy = jest
        .spyOn(tenantLeaseAdapter, 'getLease')
        .mockResolvedValue(leaseMock)

      const res = await request(app.callback()).get('/leases/1337')
      expect(res.status).toBe(200)
      expect(getLeaseSpy).toHaveBeenCalled()
      expect(() => LeaseSchema.parse(res.body.content)).not.toThrow()
    })

    it('responds with lease with contacts', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getLease')
        .mockResolvedValue({ ...leaseMock, tenantContactIds: ['123'] })

      const getContactsSpy = jest
        .spyOn(contactsAdapter, 'getByContactCodeBatch')
        .mockResolvedValue({
          ok: true,
          data: [factory.contactsServiceContact.build({ contactCode: '123' })],
        })

      const res = await request(app.callback()).get(
        '/leases/1337?includeContacts=true'
      )
      expect(getContactsSpy).toHaveBeenCalledWith(['123'], expect.any(Object))
      expect(res.status).toBe(200)
      expect(res.body.content.tenants).toEqual([
        expect.objectContaining({ contactCode: '123' }),
      ])
      expect(() => LeaseSchema.parse(res.body.content)).not.toThrow()
    })

    it('responds with 500 when leasing returns a lease that does not match the schema', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getLease')
        .mockResolvedValue(factory.lease.build({ leaseId: 123 as never }))

      const res = await request(app.callback()).get('/leases/1337')

      expect(res.status).toBe(500)
      expect(res.body).toMatchObject({ error: 'Invalid lease data' })
    })
  })

  describe('POST /leases/batch', () => {
    it('responds with 400 if leaseIds is missing', async () => {
      const res = await request(app.callback()).post('/leases/batch').send({})

      expect(res.status).toBe(400)
    })

    it('responds with 400 if leaseIds is an empty array', async () => {
      const res = await request(app.callback())
        .post('/leases/batch')
        .send({ leaseIds: [] })

      expect(res.status).toBe(400)
    })

    it('responds with 500 if adapter fails', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getLeasesBatch')
        .mockRejectedValue(new Error('Adapter error'))

      const res = await request(app.callback())
        .post('/leases/batch')
        .send({ leaseIds: ['1337'] })

      expect(res.status).toBe(500)
    })

    it('responds with 200 and the leases for the given ids', async () => {
      const getLeasesBatchSpy = jest
        .spyOn(tenantLeaseAdapter, 'getLeasesBatch')
        .mockResolvedValue(factory.lease.buildList(2))

      const res = await request(app.callback())
        .post('/leases/batch')
        .send({ leaseIds: ['1337', '1338'] })

      expect(res.status).toBe(200)
      expect(getLeasesBatchSpy).toHaveBeenCalledWith(['1337', '1338'])
      expect(() => LeaseSchema.array().parse(res.body.content)).not.toThrow()
    })
  })

  describe('GET /leases/:leaseId/home-insurance', () => {
    it('responds with 404 when lease is missing', async () => {
      const getHomeInsuranceSpy = jest
        .spyOn(tenantLeaseAdapter, 'getLeaseHomeInsurance')
        .mockResolvedValue({ ok: false, err: 'not-found' })

      const res = await request(app.callback()).get(
        '/leases/1337/home-insurance'
      )

      expect(res.status).toBe(404)
      expect(getHomeInsuranceSpy).toHaveBeenCalledWith('1337')
    })

    it('responds with home insurance', async () => {
      const responsePayload = {
        monthlyAmount: 123,
        from: '2024-01',
        to: '2024-12',
      }
      const getHomeInsuranceSpy = jest
        .spyOn(tenantLeaseAdapter, 'getLeaseHomeInsurance')
        .mockResolvedValue({ ok: true, data: responsePayload })

      const res = await request(app.callback()).get(
        '/leases/1337/home-insurance'
      )

      expect(res.status).toBe(200)
      expect(getHomeInsuranceSpy).toHaveBeenCalledWith('1337')
      expect(() =>
        schemas.v1.LeaseHomeInsuranceSchema.parse(res.body.content)
      ).not.toThrow()
    })
  })

  describe('GET /leases/:leaseId/home-insurance/offer', () => {
    it('responds with home insurance offer', async () => {
      const getLeaseSpy = jest
        .spyOn(tenantLeaseAdapter, 'getLease')
        .mockResolvedValue(leaseMock)

      jest
        .spyOn(propertyBaseAdapter, 'getResidenceByRentalId')
        .mockResolvedValue({
          ok: true,
          data: factory.residenceByRentalIdDetails.build({
            type: {
              roomCount: 1,
            },
          }),
        })

      const res = await request(app.callback()).get(
        '/leases/1337/home-insurance/offer'
      )

      expect(res.status).toBe(200)
      expect(getLeaseSpy).toHaveBeenCalledWith('1337')
      expect(() =>
        schemas.v1.LeaseHomeInsuranceOfferSchema.parse(res.body.content)
      ).not.toThrow()
    })

    describe('price date', () => {
      beforeEach(() => {
        jest.useFakeTimers({
          advanceTimers: false,
          doNotFake: ['setTimeout', 'setInterval', 'setImmediate', 'nextTick'],
        })
        jest.setSystemTime(new Date('2026-12-15T12:00:00Z'))
      })

      afterEach(() => jest.useRealTimers())

      it.each([
        ['a lease that has started', '2026-01-01T00:00:00Z'],
        ['a lease to come', '2027-02-01T00:00:00Z'],
      ])(
        'offers the newest prices before they are in force, for %s',
        async (_, leaseStartDate) => {
          // Arrange
          jest.spyOn(tenantLeaseAdapter, 'getLease').mockResolvedValue(
            factory.lease.build({
              // getLease returns unparsed JSON, so the date is a string
              leaseStartDate: leaseStartDate as unknown as Date,
            })
          )
          jest
            .spyOn(propertyBaseAdapter, 'getResidenceByRentalId')
            .mockResolvedValue({
              ok: true,
              data: factory.residenceByRentalIdDetails.build({
                type: { roomCount: 4 },
              }),
            })

          // Act
          const res = await request(app.callback()).get(
            '/leases/1337/home-insurance/offer'
          )

          // Assert
          expect(res.status).toBe(200)
          expect(res.body.content).toEqual({ monthlyAmount: 115 })
        }
      )
    })
  })

  describe('POST /leases/:leaseId/home-insurance', () => {
    it('returns 500 when adapter returns error', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getLease')
        .mockResolvedValueOnce(leaseMock)

      jest
        .spyOn(propertyBaseAdapter, 'getResidenceByRentalId')
        .mockResolvedValueOnce({
          ok: true,
          data: factory.residenceByRentalIdDetails.build({
            type: {
              roomCount: 1,
            },
          }),
        })

      const addHomeInsuranceSpy = jest
        .spyOn(tenantLeaseAdapter, 'addLeaseHomeInsurance')
        .mockResolvedValue({ ok: false, err: 'unknown' })

      const res = await request(app.callback())
        .post('/leases/1337/home-insurance')
        .send({ from: new Date('2024-01-01') })

      expect(res.status).toBe(500)
      expect(addHomeInsuranceSpy).toHaveBeenCalledWith('1337', {
        from: expect.any(Date),
        monthlyAmount: 69,
      })
    })

    it('adds home insurance rent row', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getLease')
        .mockResolvedValueOnce(leaseMock)

      const addHomeInsuranceSpy = jest
        .spyOn(tenantLeaseAdapter, 'addLeaseHomeInsurance')
        .mockResolvedValueOnce({
          ok: true,
          data: null,
        })

      jest
        .spyOn(propertyBaseAdapter, 'getResidenceByRentalId')
        .mockResolvedValueOnce({
          ok: true,
          data: factory.residenceByRentalIdDetails.build({
            type: {
              roomCount: 1,
            },
          }),
        })

      const res = await request(app.callback())
        .post('/leases/1337/home-insurance')
        .send({ from: new Date('2024-01-01') })

      expect(res.status).toBe(200)
      expect(addHomeInsuranceSpy).toHaveBeenCalledWith('1337', {
        from: expect.any(Date),
        monthlyAmount: 69,
      })
      expect(res.body.content).toEqual(null)
    })

    it('prices the row from the requested start date', async () => {
      // Arrange
      jest
        .spyOn(tenantLeaseAdapter, 'getLease')
        .mockResolvedValueOnce(leaseMock)
      jest
        .spyOn(propertyBaseAdapter, 'getResidenceByRentalId')
        .mockResolvedValueOnce({
          ok: true,
          data: factory.residenceByRentalIdDetails.build({
            type: { roomCount: 4 },
          }),
        })
      const addHomeInsuranceSpy = jest
        .spyOn(tenantLeaseAdapter, 'addLeaseHomeInsurance')
        .mockResolvedValueOnce({ ok: true, data: null })

      // Act
      const res = await request(app.callback())
        .post('/leases/1337/home-insurance')
        .send({ from: '2027-02-01T00:00:00' })

      // Assert
      expect(res.status).toBe(200)
      expect(addHomeInsuranceSpy).toHaveBeenCalledWith('1337', {
        from: expect.any(Date),
        monthlyAmount: 115,
      })
    })

    it('prices a start sent as Swedish midnight from that Swedish day', async () => {
      // Arrange
      jest
        .spyOn(tenantLeaseAdapter, 'getLease')
        .mockResolvedValueOnce(leaseMock)
      jest
        .spyOn(propertyBaseAdapter, 'getResidenceByRentalId')
        .mockResolvedValueOnce({
          ok: true,
          data: factory.residenceByRentalIdDetails.build({
            type: { roomCount: 4 },
          }),
        })
      const addHomeInsuranceSpy = jest
        .spyOn(tenantLeaseAdapter, 'addLeaseHomeInsurance')
        .mockResolvedValueOnce({ ok: true, data: null })

      // Act
      const res = await request(app.callback())
        .post('/leases/1337/home-insurance')
        .send({ from: '2026-12-31T23:00:00Z' }) // 1 January 2027 in Sweden

      // Assert
      expect(res.status).toBe(200)
      expect(addHomeInsuranceSpy).toHaveBeenCalledWith('1337', {
        from: expect.any(Date),
        monthlyAmount: 115,
      })
    })
  })

  describe('POST /leases/:leaseId/home-insurance/cancel', () => {
    it('returns 500 when adapter returns error', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getLease')
        .mockResolvedValueOnce(leaseMock)

      const cancelHomeInsuranceSpy = jest
        .spyOn(tenantLeaseAdapter, 'cancelLeaseHomeInsurance')
        .mockResolvedValue({ ok: false, err: 'unknown' })

      const res = await request(app.callback())
        .post('/leases/1337/home-insurance/cancel')
        .send({ endDate: new Date('2024-10-01') })

      expect(res.status).toBe(500)
      expect(cancelHomeInsuranceSpy).toHaveBeenCalledWith('1337', {
        endDate: expect.any(Date),
      })
    })

    it('returns 404 when no home insurance runs after the end date', async () => {
      // Arrange
      jest
        .spyOn(tenantLeaseAdapter, 'getLease')
        .mockResolvedValueOnce(leaseMock)
      jest
        .spyOn(tenantLeaseAdapter, 'cancelLeaseHomeInsurance')
        .mockResolvedValueOnce({ ok: false, err: 'not-found' })

      // Act
      const res = await request(app.callback())
        .post('/leases/1337/home-insurance/cancel')
        .send({ endDate: new Date('2024-10-01') })

      // Assert
      expect(res.status).toBe(404)
    })

    it('returns 400 with the error code when the end date is before today', async () => {
      // Arrange
      jest
        .spyOn(tenantLeaseAdapter, 'getLease')
        .mockResolvedValueOnce(leaseMock)
      jest
        .spyOn(tenantLeaseAdapter, 'cancelLeaseHomeInsurance')
        .mockResolvedValueOnce({ ok: false, err: 'end-date-in-past' })

      // Act
      const res = await request(app.callback())
        .post('/leases/1337/home-insurance/cancel')
        .send({ endDate: new Date('2024-10-01') })

      // Assert
      expect(res.status).toBe(400)
      expect(res.body.error).toBe('end-date-in-past')
    })

    it('returns 500 when leasing refuses the request for another reason, since core sent it', async () => {
      // Arrange
      jest
        .spyOn(tenantLeaseAdapter, 'getLease')
        .mockResolvedValueOnce(leaseMock)
      jest
        .spyOn(tenantLeaseAdapter, 'cancelLeaseHomeInsurance')
        .mockResolvedValueOnce({ ok: false, err: 'bad-request' })

      // Act
      const res = await request(app.callback())
        .post('/leases/1337/home-insurance/cancel')
        .send({ endDate: new Date('2024-10-01') })

      // Assert
      expect(res.status).toBe(500)
      expect(res.body.error).toBe('bad-request')
    })

    it('deletes home insurance', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'getLease')
        .mockResolvedValueOnce(leaseMock)
      // Leasing decides whether there is an insurance to cancel
      const getHomeInsuranceSpy = jest.spyOn(
        tenantLeaseAdapter,
        'getLeaseHomeInsurance'
      )

      const cancelHomeInsuranceSpy = jest
        .spyOn(tenantLeaseAdapter, 'cancelLeaseHomeInsurance')
        .mockResolvedValueOnce({ ok: true, data: null })

      const res = await request(app.callback())
        .post('/leases/1337/home-insurance/cancel')
        .send({ endDate: new Date('2024-10-01') })

      expect(res.status).toBe(200)
      expect(cancelHomeInsuranceSpy).toHaveBeenCalledWith('1337', {
        endDate: expect.any(Date),
      })
      expect(res.body.content).toBeNull()
      expect(getHomeInsuranceSpy).not.toHaveBeenCalled()
    })
  })

  describe('GET /leases/search', () => {
    it('resolves buildingManager to kvvAreaCodes before calling leasing', async () => {
      const lookupSpy = jest
        .spyOn(propertyBaseAdapter, 'listKvvAreas')
        .mockResolvedValue({
          ok: true,
          data: [
            factory.kvvAreaWithCostCenter.build({ code: 'KVV21' }),
            factory.kvvAreaWithCostCenter.build({ code: 'KVV22' }),
          ],
        })
      const searchSpy = jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([]))

      const res = await request(app.callback()).get(
        '/leases/search?buildingManager=user-1'
      )

      expect(res.status).toBe(200)
      expect(lookupSpy).toHaveBeenCalledWith({ responsibleUserIds: ['user-1'] })
      expect(searchSpy).toHaveBeenCalledWith(
        expect.objectContaining({ kvvAreaCodes: ['KVV21', 'KVV22'] })
      )
      expect(searchSpy).toHaveBeenCalledWith(
        expect.not.objectContaining({ buildingManager: expect.anything() })
      )
    })

    it('forwards sentinel kvvAreaCodes when buildingManager matches no areas', async () => {
      jest
        .spyOn(propertyBaseAdapter, 'listKvvAreas')
        .mockResolvedValue({ ok: true, data: [] })
      const searchSpy = jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([]))

      const res = await request(app.callback()).get(
        '/leases/search?buildingManager=user-1'
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([])
      expect(searchSpy).toHaveBeenCalledWith(
        expect.objectContaining({ kvvAreaCodes: ['__no_match__'] })
      )
    })

    it('returns 500 when building manager resolution fails', async () => {
      jest
        .spyOn(propertyBaseAdapter, 'listKvvAreas')
        .mockResolvedValue({ ok: false, err: 'unknown' })
      const searchSpy = jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([]))

      const res = await request(app.callback()).get(
        '/leases/search?buildingManager=user-1'
      )

      expect(res.status).toBe(500)
      expect(searchSpy).not.toHaveBeenCalled()
    })

    it('keeps the Tenfast contact info when contacts-service has no record for that code at all', async () => {
      jest.spyOn(tenantLeaseAdapter, 'searchLeases').mockResolvedValue(
        buildPaginatedResponse([
          buildLeaseSearchResult({
            contacts: [
              {
                contactCode: 'P158770',
                name: 'Andra Handen',
                email: 'fran-tenfast@example.com',
                phone: '0701112233',
              },
            ],
          }),
        ])
      )
      jest
        .spyOn(contactsAdapter, 'getByContactCodeBatch')
        .mockResolvedValue({ ok: true, data: [] })

      const res = await request(app.callback()).get('/leases/search')

      expect(res.status).toBe(200)
      expect(res.body.content[0].contacts[0].email).toBe(
        'fran-tenfast@example.com'
      )
      expect(res.body.content[0].contacts[0].phone).toBe('0701112233')
    })

    it('never falls back to Tenfast data for a contact contacts-service has but redacted (e.g. protected identity)', async () => {
      jest.spyOn(tenantLeaseAdapter, 'searchLeases').mockResolvedValue(
        buildPaginatedResponse([
          buildLeaseSearchResult({
            contacts: [
              {
                contactCode: 'P158770',
                name: 'Andra Handen',
                email: 'fran-tenfast@example.com',
                phone: '0701112233',
              },
            ],
          }),
        ])
      )
      jest.spyOn(contactsAdapter, 'getByContactCodeBatch').mockResolvedValue({
        ok: true,
        data: [
          factory.contactsServiceContact.build({
            contactCode: 'P158770',
            communication: {
              emailAddresses: [],
              phoneNumbers: [],
              specialAttention: false,
            },
          }),
        ],
      })

      const res = await request(app.callback()).get('/leases/search')

      expect(res.status).toBe(200)
      expect(res.body.content[0].contacts[0].email).toBeNull()
      expect(res.body.content[0].contacts[0].phone).toBeNull()
    })

    it('shows phone and e-mail of a protected contact who is a tenant', async () => {
      // Arrange
      jest.spyOn(tenantLeaseAdapter, 'searchLeases').mockResolvedValue(
        buildPaginatedResponse([
          buildLeaseSearchResult({
            contacts: [
              {
                contactCode: 'P158771',
                name: 'Skyddad Skyddad',
                email: null,
                phone: null,
              },
            ],
          }),
        ])
      )
      const batchSpy = jest
        .spyOn(contactsAdapter, 'getByContactCodeBatch')
        .mockResolvedValueOnce({
          ok: true,
          data: [factory.contactsServiceRedactedContact('P158771')],
        })
        .mockResolvedValueOnce({
          ok: true,
          data: [
            factory.contactsServiceContact.build({
              contactCode: 'P158771',
              protectedIdentity: true,
            }),
          ],
        })
      jest
        .spyOn(leasesAdapter, 'getLeasesByContactCode')
        .mockResolvedValue([
          factory.lease.build({ status: LeaseStatus.Current }),
        ])

      // Act
      const res = await request(app.callback()).get('/leases/search')

      // Assert
      expect(res.status).toBe(200)
      expect(batchSpy).toHaveBeenLastCalledWith(
        ['P158771'],
        expect.objectContaining({ verifiedTenants: true })
      )
      expect(res.body.content[0].contacts[0].email).toBe('test@example.com')
      expect(res.body.content[0].contacts[0].phone).toBe('0701234567')
    })

    it('redacts contact info to null when contacts-service returns an error status', async () => {
      jest.spyOn(tenantLeaseAdapter, 'searchLeases').mockResolvedValue(
        buildPaginatedResponse([
          buildLeaseSearchResult({
            contacts: [
              {
                contactCode: 'P158770',
                name: 'Andra Handen',
                email: 'fran-tenfast@example.com',
                phone: '0701112233',
              },
            ],
          }),
        ])
      )
      jest.spyOn(contactsAdapter, 'getByContactCodeBatch').mockResolvedValue({
        ok: false,
        err: 'unknown',
      })

      const res = await request(app.callback()).get('/leases/search')

      expect(res.status).toBe(200)
      expect(res.body.content[0].contacts[0].email).toBeNull()
      expect(res.body.content[0].contacts[0].phone).toBeNull()
    })

    it('redacts contact info to null when the contacts-service request throws', async () => {
      jest.spyOn(tenantLeaseAdapter, 'searchLeases').mockResolvedValue(
        buildPaginatedResponse([
          buildLeaseSearchResult({
            contacts: [
              {
                contactCode: 'P158770',
                name: 'Andra Handen',
                email: 'fran-tenfast@example.com',
                phone: '0701112233',
              },
            ],
          }),
        ])
      )
      jest
        .spyOn(contactsAdapter, 'getByContactCodeBatch')
        .mockRejectedValue(new Error('timeout'))

      const res = await request(app.callback()).get('/leases/search')

      expect(res.status).toBe(200)
      expect(res.body.content[0].contacts[0].email).toBeNull()
      expect(res.body.content[0].contacts[0].phone).toBeNull()
    })

    it('matches a contact code that has extra whitespace', async () => {
      jest.spyOn(tenantLeaseAdapter, 'searchLeases').mockResolvedValue(
        buildPaginatedResponse([
          buildLeaseSearchResult({
            contacts: [
              {
                contactCode: ' P158770 ',
                name: 'Andra Handen',
                email: 'fran-tenfast@example.com',
                phone: '0701112233',
              },
            ],
          }),
        ])
      )
      const batchSpy = jest
        .spyOn(contactsAdapter, 'getByContactCodeBatch')
        .mockResolvedValue({
          ok: true,
          data: [
            factory.contactsServiceContact.build({
              contactCode: 'P158770',
              communication: {
                emailAddresses: [
                  {
                    emailAddress: 'fran-contacts-service@example.com',
                    isPrimary: true,
                    type: 'unspecified',
                  },
                ],
                phoneNumbers: [
                  {
                    phoneNumber: '0709998877',
                    isPrimary: true,
                    type: 'unspecified',
                  },
                ],
                specialAttention: false,
              },
            }),
          ],
        })

      const res = await request(app.callback()).get('/leases/search')

      expect(res.status).toBe(200)
      expect(batchSpy).toHaveBeenCalledWith(['P158770'], expect.anything())
      expect(res.body.content[0].contacts[0].email).toBe(
        'fran-contacts-service@example.com'
      )
    })

    it('resolves a personnummer in q to a contact code before calling leasing', async () => {
      jest.spyOn(contactsAdapter, 'getByNationalId').mockResolvedValue({
        ok: true,
        data: factory.contactsServiceContact.build({ contactCode: 'P158770' }),
      })
      const searchSpy = jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([]))

      const res = await request(app.callback()).get(
        '/leases/search?q=198001011234'
      )

      expect(res.status).toBe(200)
      expect(searchSpy).toHaveBeenCalledWith(
        expect.objectContaining({ q: 'P158770' })
      )
    })

    it('leaves q untouched when it does not match a contact', async () => {
      jest
        .spyOn(contactsAdapter, 'getByNationalId')
        .mockResolvedValue({ ok: false, err: 'not-found' })
      const searchSpy = jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([]))

      const res = await request(app.callback()).get(
        '/leases/search?q=198001011234'
      )

      expect(res.status).toBe(200)
      expect(searchSpy).toHaveBeenCalledWith(
        expect.objectContaining({ q: '198001011234' })
      )
    })

    it('returns 503 with the Retry-After leasing sends while its caches load', async () => {
      // Arrange
      jest.spyOn(tenantLeaseAdapter, 'searchLeases').mockRejectedValue(
        new AxiosError('Service Unavailable', '503', undefined, undefined, {
          status: 503,
          statusText: 'Service Unavailable',
          headers: new AxiosHeaders({ 'retry-after': '45' }),
          config: { headers: new AxiosHeaders() },
          data: 'Ended Xpand leases are loading — retry shortly',
        })
      )

      // Act
      const res = await request(app.callback()).get(
        '/leases/search?includeEnded=true'
      )

      // Assert
      expect(res.status).toBe(503)
      expect(res.headers['retry-after']).toBe('45')
      expect(res.body.error).toBe('Lease service is warming up')
    })

    it('returns 503 with Retry-After 30 when leasing sends no Retry-After', async () => {
      // Arrange
      jest.spyOn(tenantLeaseAdapter, 'searchLeases').mockRejectedValue(
        new AxiosError('Service Unavailable', '503', undefined, undefined, {
          status: 503,
          statusText: 'Service Unavailable',
          headers: new AxiosHeaders(),
          config: { headers: new AxiosHeaders() },
          data: 'Lease cache is warming up — retry shortly',
        })
      )

      // Act
      const res = await request(app.callback()).get('/leases/search')

      // Assert
      expect(res.status).toBe(503)
      expect(res.headers['retry-after']).toBe('30')
    })

    describe('for a token without api-access', () => {
      beforeEach(() => {
        mockUser = INTEGRATION
      })

      it('returns each contact as contactCode and contactType only, sublet tenants included', async () => {
        // Arrange
        jest.spyOn(tenantLeaseAdapter, 'searchLeases').mockResolvedValue(
          buildPaginatedResponse([
            factory.leaseSearchResult.build({
              contacts: [
                {
                  contactCode: 'P158770',
                  name: 'Test Testsson',
                  email: null,
                  phone: null,
                  contactType: 'tenant',
                },
                {
                  contactCode: 'P200001',
                  name: 'Andra Handen',
                  email: 'fran-tenfast@example.com',
                  phone: '0701112233',
                  contactType: 'subletTenant',
                },
              ],
            }),
          ])
        )
        const lookupSpy = jest.spyOn(contactsAdapter, 'getByContactCodeBatch')

        // Act
        const res = await request(app.callback()).get(
          '/leases/search?includeEnded=true'
        )

        // Assert
        expect(res.status).toBe(200)
        expect(res.body.content[0].contacts).toEqual([
          { contactCode: 'P158770', contactType: 'tenant' },
          { contactCode: 'P200001', contactType: 'subletTenant' },
        ])
        expect(lookupSpy).not.toHaveBeenCalled()
      })

      it('returns only the fields listed for integrations, even when leasing sends more', async () => {
        // Arrange
        const lease = factory.leaseSearchResult.build({
          externalUrl: 'https://leasing.example.com/leases/1',
          noticeDate: new Date('2026-01-15'),
          property: 'Exempelfastigheten 1',
          buildingCode: '123-456',
          area: '61',
          buildingManager: 'Kim Exempel',
          districtName: 'Mitt',
          parkingSpaceType: 'Garage',
          totalYearRent: 120000,
        })
        jest
          .spyOn(tenantLeaseAdapter, 'searchLeases')
          .mockResolvedValue(buildPaginatedResponse([lease]))

        // Act
        const res = await request(app.callback()).get(
          '/leases/search?kvvAreaCodes=61'
        )

        // Assert
        expect(res.status).toBe(200)
        // Round-trip through JSON so the dates compare as the strings the
        // response carries.
        expect(res.body.content[0]).toEqual(
          JSON.parse(
            JSON.stringify({
              leaseId: lease.leaseId,
              status: lease.status,
              leaseType: lease.leaseType,
              objectTypeCode: lease.objectTypeCode,
              startDate: lease.startDate,
              endDate: lease.endDate,
              lastDebitDate: lease.lastDebitDate,
              signedAt: lease.signedAt,
              createdAt: lease.createdAt,
              noticeDate: lease.noticeDate,
              rentalObjectCode: lease.rentalObjectCode,
              address: lease.address,
              postalCode: lease.postalCode,
              city: lease.city,
              contacts: lease.contacts.map(({ contactCode, contactType }) => ({
                contactCode,
                contactType,
              })),
            })
          )
        )
      })

      it.each([
        ['q', '/leases/search?q=198001011234'],
        ['name', '/leases/search?name=Testsson'],
        ['sortBy=tenantName', '/leases/search?sortBy=tenantName'],
        ['buildingManager', '/leases/search?buildingManager=user-1'],
      ])(
        'returns 400 person-search-not-allowed for %s',
        async (_param, url) => {
          // Arrange
          const searchSpy = jest.spyOn(tenantLeaseAdapter, 'searchLeases')
          const nationalIdSpy = jest.spyOn(contactsAdapter, 'getByNationalId')

          // Act
          const res = await request(app.callback()).get(url)

          // Assert
          expect(res.status).toBe(400)
          expect(res.body.reason).toBe('person-search-not-allowed')
          expect(searchSpy).not.toHaveBeenCalled()
          expect(nationalIdSpy).not.toHaveBeenCalled()
        }
      )
    })

    it('lets a staff token sort on tenantName', async () => {
      // Arrange
      const searchSpy = jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([]))

      // Act
      const res = await request(app.callback()).get(
        '/leases/search?sortBy=tenantName'
      )

      // Assert
      expect(res.status).toBe(200)
      expect(searchSpy).toHaveBeenCalledWith(
        expect.objectContaining({ sortBy: 'tenantName' })
      )
    })

    it('returns contact ids only to a staff token that sends contactDetails=none', async () => {
      // Arrange
      jest.spyOn(tenantLeaseAdapter, 'searchLeases').mockResolvedValue(
        buildPaginatedResponse([
          factory.leaseSearchResult.build({
            contacts: [
              {
                contactCode: 'P158770',
                name: 'Test Testsson',
                email: null,
                phone: null,
                contactType: 'tenant',
              },
            ],
          }),
        ])
      )
      const lookupSpy = jest.spyOn(contactsAdapter, 'getByContactCodeBatch')

      // Act
      const res = await request(app.callback()).get(
        '/leases/search?contactDetails=none'
      )

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content[0].contacts).toEqual([
        { contactCode: 'P158770', contactType: 'tenant' },
      ])
      expect(lookupSpy).not.toHaveBeenCalled()
    })

    it('keeps all lease fields for a staff token that sends contactDetails=none', async () => {
      // Arrange
      jest.spyOn(tenantLeaseAdapter, 'searchLeases').mockResolvedValue(
        buildPaginatedResponse([
          factory.leaseSearchResult.build({
            buildingManager: 'Kim Exempel',
            externalUrl: 'https://leasing.example.com/leases/1',
            property: 'Exempelfastigheten 1',
            districtName: 'Mitt',
          }),
        ])
      )

      // Act
      const res = await request(app.callback()).get(
        '/leases/search?contactDetails=none'
      )

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content[0].buildingManager).toBe('Kim Exempel')
      expect(res.body.content[0].externalUrl).toBe(
        'https://leasing.example.com/leases/1'
      )
      expect(res.body.content[0].property).toBe('Exempelfastigheten 1')
      expect(res.body.content[0].districtName).toBe('Mitt')
    })

    it.each([
      ['a staff token', STAFF, '/leases/search?status=current'],
      [
        'a staff token that sends contactDetails=none',
        STAFF,
        '/leases/search?contactDetails=none',
      ],
      [
        'a token without api-access',
        INTEGRATION,
        '/leases/search?status=current',
      ],
    ])(
      'returns empty _links and keeps _meta for %s',
      async (_caller, user, url) => {
        // Arrange
        mockUser = user
        const searchResult: PaginatedResponse<leasing.v1.LeaseSearchResult> = {
          content: [],
          _meta: { totalRecords: 40, page: 1, limit: 20, count: 0 },
          _links: [
            {
              href: 'http://internal-service/leases/search?page=2&limit=20',
              rel: 'next',
            },
          ],
        }
        jest
          .spyOn(tenantLeaseAdapter, 'searchLeases')
          .mockResolvedValue(searchResult)

        // Act
        const res = await request(app.callback()).get(url)

        // Assert
        expect(res.status).toBe(200)
        expect(res.body._links).toEqual([])
        expect(res.body._meta).toEqual(searchResult._meta)
      }
    )

    it('returns 400 for a contactDetails value other than none', async () => {
      // Arrange
      const searchSpy = jest.spyOn(tenantLeaseAdapter, 'searchLeases')

      // Act
      const res = await request(app.callback()).get(
        '/leases/search?contactDetails=full'
      )

      // Assert
      expect(res.status).toBe(400)
      expect(searchSpy).not.toHaveBeenCalled()
    })
  })

  describe('GET /leases/export', () => {
    it('resolves buildingManager to kvvAreaCodes before calling leasing', async () => {
      ;(utilities.createExcelExport as jest.Mock).mockResolvedValue(
        Buffer.from('excel')
      )
      const lookupSpy = jest
        .spyOn(propertyBaseAdapter, 'listKvvAreas')
        .mockResolvedValue({
          ok: true,
          data: [factory.kvvAreaWithCostCenter.build({ code: 'KVV21' })],
        })
      const exportSpy = jest
        .spyOn(tenantLeaseAdapter, 'getLeasesForExport')
        .mockResolvedValue({
          ok: true,
          data: [buildLeaseSearchResult({ contacts: [] })],
        })

      const res = await request(app.callback()).get(
        '/leases/export?buildingManager=user-1'
      )

      expect(res.status).toBe(200)
      expect(lookupSpy).toHaveBeenCalledWith({ responsibleUserIds: ['user-1'] })
      expect(exportSpy).toHaveBeenCalledWith(
        expect.objectContaining({ kvvAreaCodes: ['KVV21'] })
      )
      expect(exportSpy).toHaveBeenCalledWith(
        expect.not.objectContaining({ buildingManager: expect.anything() })
      )
    })

    it('returns 503 when the lease cache is warming up', async () => {
      jest.spyOn(tenantLeaseAdapter, 'getLeasesForExport').mockRejectedValue(
        Object.assign(new Error('Service Unavailable'), {
          isAxiosError: true,
          response: { status: 503 },
        })
      )

      const res = await request(app.callback()).get('/leases/export')

      expect(res.status).toBe(503)
      expect(res.body.error).toBe('Lease service is warming up')
    })

    it('resolves a personnummer in q to a contact code before calling leasing', async () => {
      ;(utilities.createExcelExport as jest.Mock).mockResolvedValue(
        Buffer.from('excel')
      )
      jest.spyOn(contactsAdapter, 'getByNationalId').mockResolvedValue({
        ok: true,
        data: factory.contactsServiceContact.build({ contactCode: 'P158770' }),
      })
      const exportSpy = jest
        .spyOn(tenantLeaseAdapter, 'getLeasesForExport')
        .mockResolvedValue({ ok: true, data: [] })

      const res = await request(app.callback()).get(
        '/leases/export?q=198001011234'
      )

      expect(res.status).toBe(200)
      expect(exportSpy).toHaveBeenCalledWith(
        expect.objectContaining({ q: 'P158770' })
      )
    })

    it('enriches contacts from contacts-service before building the export', async () => {
      ;(utilities.createExcelExport as jest.Mock).mockResolvedValue(
        Buffer.from('excel')
      )
      jest.spyOn(tenantLeaseAdapter, 'getLeasesForExport').mockResolvedValue({
        ok: true,
        data: [
          buildLeaseSearchResult({
            contacts: [
              {
                contactCode: 'P158770',
                name: 'Andra Handen',
                email: 'fran-tenfast@example.com',
                phone: '0701112233',
              },
            ],
          }),
        ],
      })
      jest.spyOn(contactsAdapter, 'getByContactCodeBatch').mockResolvedValue({
        ok: true,
        data: [
          factory.contactsServiceContact.build({
            contactCode: 'P158770',
            communication: {
              emailAddresses: [
                {
                  emailAddress: 'fran-contacts-service@example.com',
                  isPrimary: true,
                  type: 'unspecified',
                },
              ],
              phoneNumbers: [
                {
                  phoneNumber: '0709998877',
                  isPrimary: true,
                  type: 'unspecified',
                },
              ],
              specialAttention: false,
            },
          }),
        ],
      })

      const res = await request(app.callback()).get('/leases/export')

      expect(res.status).toBe(200)
      const exportArgs = (utilities.createExcelExport as jest.Mock).mock
        .calls[0][0]
      expect(exportArgs.data[0].contacts[0].email).toBe(
        'fran-contacts-service@example.com'
      )
      expect(exportArgs.data[0].contacts[0].phone).toBe('0709998877')
    })

    it('returns 400 without calling leasing when createdDateFrom is not a real date', async () => {
      const exportSpy = jest.spyOn(tenantLeaseAdapter, 'getLeasesForExport')

      const res = await request(app.callback()).get(
        '/leases/export?createdDateFrom=2026-02-31'
      )

      expect(res.status).toBe(400)
      expect(res.body.error).toBe('Invalid query parameters')
      expect(exportSpy).not.toHaveBeenCalled()
    })

    it('returns 400 with leasing’s reason when leasing rejects the export query', async () => {
      jest.spyOn(tenantLeaseAdapter, 'getLeasesForExport').mockResolvedValue({
        ok: false,
        err: 'invalid-request',
        statusCode: 400,
        detail: 'createdDateFrom: Invalid date',
      })

      const res = await request(app.callback()).get('/leases/export')

      expect(res.status).toBe(400)
      expect(res.body.error).toBe('Invalid query parameters')
      expect(res.body.detail).toBe('createdDateFrom: Invalid date')
    })

    it('exports the created date in the Skapad column', async () => {
      ;(utilities.createExcelExport as jest.Mock).mockResolvedValue(
        Buffer.from('excel')
      )
      jest.spyOn(tenantLeaseAdapter, 'getLeasesForExport').mockResolvedValue({
        ok: true,
        data: [
          buildLeaseSearchResult({
            createdAt: new Date('2026-11-19T10:00:00Z'),
            contacts: [],
          }),
        ],
      })

      const res = await request(app.callback()).get('/leases/export')

      expect(res.status).toBe(200)
      const exportArgs = (utilities.createExcelExport as jest.Mock).mock
        .calls[0][0]
      expect(exportArgs.columns).toContainEqual(
        expect.objectContaining({ header: 'Skapad', key: 'createdAt' })
      )
      expect(exportArgs.rowMapper(exportArgs.data[0]).createdAt).toBe(
        '2026-11-19'
      )
    })
  })

  describe('GET /leases/for-csc', () => {
    const validContact = () => factory.contact.build({ contactCode: 'P158770' })
    const validRentalProperty = () =>
      factory.rentalPropertyInfo.build({
        id: '705-001-01-0101',
        address: {
          street: 'Stentorpsgatan 9 A',
          number: '',
          postalCode: '72216',
          city: 'Västerås',
        },
      })
    const validLease = (
      overrides: Partial<leasing.v1.LeaseSearchResult> = {}
    ) =>
      buildLeaseSearchResult({
        leaseId: '705-001-01-0101/1',
        contacts: [
          {
            contactCode: 'P158770',
            name: 'Test Testsson',
            email: null,
            phone: null,
          },
        ],
        startDate: new Date('2024-01-01'),
        ...overrides,
      })

    it('returns 200 with empty array when no leases found', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([]))

      const res = await request(app.callback()).get('/leases/for-csc')

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([])
    })

    it('returns 500 if searchLeases throws', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockRejectedValue(new Error('adapter error'))

      const res = await request(app.callback()).get('/leases/for-csc')

      expect(res.status).toBe(500)
    })

    it('returns 503 when the lease cache is warming up', async () => {
      jest.spyOn(tenantLeaseAdapter, 'searchLeases').mockRejectedValue(
        Object.assign(new Error('Service Unavailable'), {
          isAxiosError: true,
          response: { status: 503 },
        })
      )

      const res = await request(app.callback()).get('/leases/for-csc')

      expect(res.status).toBe(503)
      expect(res.body.error).toBe('Lease service is warming up')
    })

    it('calls searchLeases with objectType bostad and the statuses a tenant may still live in', async () => {
      const searchSpy = jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([]))

      await request(app.callback()).get('/leases/for-csc')

      expect(searchSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          objectType: 'bostad',
          status: ['Current', 'AboutToEnd', 'PreliminaryTerminated'],
        })
      )
    })

    it('sets contract_end_date for a lease under notice', async () => {
      jest.spyOn(tenantLeaseAdapter, 'searchLeases').mockResolvedValue(
        buildPaginatedResponse([
          {
            ...validLease(),
            // JSON from leasing carries the date as an ISO string.
            endDate: '2027-01-31T00:00:00.000Z' as unknown as Date,
          },
        ])
      )
      jest
        .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
        .mockResolvedValue({ ok: true, data: validContact() })
      jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfoFromXpand')
        .mockResolvedValue({ status: 200, data: validRentalProperty() })

      const res = await request(app.callback()).get('/leases/for-csc')

      expect(res.status).toBe(200)
      expect(res.body.content).toHaveLength(1)
      expect(res.body.content[0].contract_end_date).toBe(
        '2027-01-31T00:00:00.000Z'
      )
    })

    it('returns the lease when the rental object has no building info', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([validLease()]))
      jest
        .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
        .mockResolvedValue({ ok: true, data: validContact() })
      const { building: _, ...withoutBuilding } = validRentalProperty()
      jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfoFromXpand')
        .mockResolvedValue({ status: 200, data: withoutBuilding })

      const res = await request(app.callback()).get('/leases/for-csc')

      expect(res.status).toBe(200)
      expect(res.body.content).toHaveLength(1)
      expect(
        res.body.content[0].object_real_estate_year_construction
      ).toBeUndefined()
      expect(res.body.content[0].real_estate_type).toBe('')
    })

    describe('leases under notice', () => {
      // Lease dates from leasing are Swedish midnight in UTC, e.g.
      // 2026-11-29T23:00Z is 30 November.
      const now = new Date('2026-11-24T10:00:00Z')

      const leaseUnderNotice = (
        overrides: Partial<leasing.v1.LeaseSearchResult> = {}
      ) =>
        validLease({
          leaseId: '705-001-01-0101/1',
          status: LeaseStatus.AboutToEnd,
          startDate: new Date('2019-12-31T23:00:00Z'),
          endDate: new Date('2026-11-29T23:00:00Z'),
          ...overrides,
        })

      const newerLease = (
        overrides: Partial<leasing.v1.LeaseSearchResult> = {}
      ) =>
        validLease({
          leaseId: '406-028-02-0201/1',
          rentalObjectCode: '406-028-02-0201',
          status: LeaseStatus.Current,
          startDate: new Date('2026-10-31T23:00:00Z'),
          ...overrides,
        })

      const mockLookups = () => {
        jest
          .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
          .mockResolvedValue({ ok: true, data: validContact() })
        jest
          .spyOn(propertyManagementAdapter, 'getRentalPropertyInfoFromXpand')
          .mockResolvedValue({ status: 200, data: validRentalProperty() })
      }

      beforeEach(() => {
        jest.useFakeTimers({
          advanceTimers: false,
          doNotFake: ['setTimeout', 'setInterval', 'setImmediate', 'nextTick'],
        })
        jest.setSystemTime(now)
      })

      afterEach(() => jest.useRealTimers())

      it('leaves out a lease whose end date has passed', async () => {
        // Arrange
        jest
          .spyOn(tenantLeaseAdapter, 'searchLeases')
          .mockResolvedValue(
            buildPaginatedResponse([
              leaseUnderNotice({ endDate: new Date('2026-11-22T23:00:00Z') }),
            ])
          )
        mockLookups()

        // Act
        const res = await request(app.callback()).get('/leases/for-csc')

        // Assert
        expect(res.status).toBe(200)
        expect(res.body.content).toEqual([])
      })

      it('keeps a lease whose end date is today', async () => {
        // Arrange
        const searchSpy = jest
          .spyOn(tenantLeaseAdapter, 'searchLeases')
          .mockResolvedValueOnce(
            buildPaginatedResponse([
              // 24 November in Sweden, still 23 November in UTC
              leaseUnderNotice({ endDate: new Date('2026-11-23T23:00:00Z') }),
            ])
          )
          .mockResolvedValueOnce(buildPaginatedResponse([]))
        mockLookups()

        // Act
        const res = await request(app.callback()).get('/leases/for-csc')

        // Assert
        expect(res.body.content).toHaveLength(1)
        expect(searchSpy).toHaveBeenCalledTimes(2)
      })

      it('leaves out a lease under notice when the tenant has moved into a newer lease', async () => {
        // Arrange
        const searchSpy = jest
          .spyOn(tenantLeaseAdapter, 'searchLeases')
          .mockResolvedValueOnce(buildPaginatedResponse([leaseUnderNotice()]))
          .mockResolvedValueOnce(
            buildPaginatedResponse([leaseUnderNotice(), newerLease()])
          )
        mockLookups()

        // Act
        const res = await request(app.callback()).get('/leases/for-csc')

        // Assert
        expect(res.status).toBe(200)
        expect(res.body.content).toEqual([])
        expect(searchSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({
            q: 'P158770',
            objectType: 'bostad',
            status: ['Current', 'AboutToEnd', 'PreliminaryTerminated'],
          })
        )
      })

      it('treats a notice waiting for signing as a lease under notice', async () => {
        // Arrange
        jest
          .spyOn(tenantLeaseAdapter, 'searchLeases')
          .mockResolvedValueOnce(
            buildPaginatedResponse([
              leaseUnderNotice({ status: LeaseStatus.PreliminaryTerminated }),
            ])
          )
          .mockResolvedValueOnce(buildPaginatedResponse([newerLease()]))
        mockLookups()

        // Act
        const res = await request(app.callback()).get('/leases/for-csc')

        // Assert
        expect(res.body.content).toEqual([])
      })

      it('keeps a lease under notice when the newer lease has not started yet', async () => {
        // Arrange
        jest
          .spyOn(tenantLeaseAdapter, 'searchLeases')
          .mockResolvedValueOnce(buildPaginatedResponse([leaseUnderNotice()]))
          .mockResolvedValueOnce(
            buildPaginatedResponse([
              // 25 November in Sweden, already 24 November in UTC
              newerLease({ startDate: new Date('2026-11-24T23:00:00Z') }),
            ])
          )
        mockLookups()

        // Act
        const res = await request(app.callback()).get('/leases/for-csc')

        // Assert
        expect(res.body.content).toHaveLength(1)
        expect(res.body.content[0].division_1038).toBe('705-001-01-0101/1')
      })

      it('keeps a lease under notice when the newer lease belongs to another tenant', async () => {
        // Arrange
        // The free-text search also matches contact codes that contain this one.
        jest
          .spyOn(tenantLeaseAdapter, 'searchLeases')
          .mockResolvedValueOnce(buildPaginatedResponse([leaseUnderNotice()]))
          .mockResolvedValueOnce(
            buildPaginatedResponse([
              newerLease({
                contacts: [
                  {
                    contactCode: 'P1587701',
                    name: 'Annan Person',
                    email: null,
                    phone: null,
                  },
                ],
              }),
            ])
          )
        mockLookups()

        // Act
        const res = await request(app.callback()).get('/leases/for-csc')

        // Assert
        expect(res.body.content).toHaveLength(1)
      })

      it('keeps a lease under notice when the tenant only sublets the newer lease', async () => {
        // Arrange
        jest
          .spyOn(tenantLeaseAdapter, 'searchLeases')
          .mockResolvedValueOnce(buildPaginatedResponse([leaseUnderNotice()]))
          .mockResolvedValueOnce(
            buildPaginatedResponse([
              newerLease({
                contacts: [
                  {
                    contactCode: 'P200001',
                    name: 'Förstahand Person',
                    email: null,
                    phone: null,
                    contactType: 'tenant',
                  },
                  {
                    contactCode: 'P158770',
                    name: 'Test Testsson',
                    email: null,
                    phone: null,
                    contactType: 'subletTenant',
                  },
                ],
              }),
            ])
          )
        mockLookups()

        // Act
        const res = await request(app.callback()).get('/leases/for-csc')

        // Assert
        expect(res.body.content).toHaveLength(1)
      })

      it("keeps a lease under notice when the tenant's other leases cannot be looked up", async () => {
        // Arrange
        jest
          .spyOn(tenantLeaseAdapter, 'searchLeases')
          .mockResolvedValueOnce(buildPaginatedResponse([leaseUnderNotice()]))
          .mockRejectedValueOnce(new Error('leasing unavailable'))
        mockLookups()

        // Act
        const res = await request(app.callback()).get('/leases/for-csc')

        // Assert
        expect(res.status).toBe(200)
        expect(res.body.content).toHaveLength(1)
      })

      it("does not look up the tenant's other leases for a current lease", async () => {
        // Arrange
        const searchSpy = jest
          .spyOn(tenantLeaseAdapter, 'searchLeases')
          .mockResolvedValue(buildPaginatedResponse([newerLease()]))
        mockLookups()

        // Act
        const res = await request(app.callback()).get('/leases/for-csc')

        // Assert
        expect(res.body.content).toHaveLength(1)
        expect(searchSpy).toHaveBeenCalledTimes(1)
      })
    })

    it('enforces max limit of 500 even if higher value is passed as query param', async () => {
      const searchSpy = jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([]))

      await request(app.callback()).get('/leases/for-csc?limit=9999')

      expect(searchSpy).toHaveBeenCalledWith(
        expect.objectContaining({ limit: '500' })
      )
    })

    it('passes a limit below the cap and the page through', async () => {
      const searchSpy = jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([]))

      await request(app.callback()).get('/leases/for-csc?limit=50&page=3')

      expect(searchSpy).toHaveBeenCalledWith(
        expect.objectContaining({ limit: '50', page: '3' })
      )
    })

    it('keeps objectType and status even if the query sets them', async () => {
      const searchSpy = jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([]))

      await request(app.callback()).get(
        '/leases/for-csc?objectType=parkering&status=Ended'
      )

      expect(searchSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          objectType: 'bostad',
          status: ['Current', 'AboutToEnd', 'PreliminaryTerminated'],
        })
      )
    })

    it('returns _meta on an empty page, so clients can stop paging', async () => {
      jest.spyOn(tenantLeaseAdapter, 'searchLeases').mockResolvedValue({
        content: [],
        _meta: { totalRecords: 120, page: 3, limit: 100, count: 0 },
        _links: [],
      })

      const res = await request(app.callback()).get('/leases/for-csc?page=3')

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([])
      expect(res.body._meta).toEqual({
        totalRecords: 120,
        page: 3,
        limit: 100,
        count: 0,
      })
    })

    it('returns 400 when leasing rejects the query parameters', async () => {
      jest.spyOn(tenantLeaseAdapter, 'searchLeases').mockRejectedValue(
        Object.assign(new Error('Bad Request'), {
          isAxiosError: true,
          response: {
            status: 400,
            data: { details: ['limit must be a valid number'] },
          },
        })
      )

      const res = await request(app.callback()).get('/leases/for-csc?limit=abc')

      expect(res.status).toBe(400)
      expect(res.body.error).toBe('Invalid query parameters')
      expect(res.body.reason).toEqual(['limit must be a valid number'])
    })

    it('looks up at most 20 leases at once', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(
          buildPaginatedResponse(Array.from({ length: 50 }, validLease))
        )
      let inFlight = 0
      let maxInFlight = 0
      jest
        .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
        .mockImplementation(async () => {
          inFlight++
          maxInFlight = Math.max(maxInFlight, inFlight)
          await new Promise((resolve) => setImmediate(resolve))
          inFlight--
          return { ok: true, data: validContact() }
        })
      jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfoFromXpand')
        .mockResolvedValue({ status: 200, data: validRentalProperty() })

      const res = await request(app.callback()).get('/leases/for-csc')

      expect(res.status).toBe(200)
      expect(res.body.content).toHaveLength(50)
      expect(maxInFlight).toBe(20)
    })

    it('asks for 500 leases per page by default', async () => {
      const searchSpy = jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([]))

      await request(app.callback()).get('/leases/for-csc')

      expect(searchSpy).toHaveBeenCalledWith(
        expect.objectContaining({ limit: '500' })
      )
    })

    it('filters out lease with no contacts', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(
          buildPaginatedResponse([buildLeaseSearchResult({ contacts: [] })])
        )

      const res = await request(app.callback()).get('/leases/for-csc')

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([])
    })

    it('filters out lease when contact fetch fails', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([validLease()]))
      jest
        .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
        .mockResolvedValue({ ok: false, err: 'not-found', statusCode: 404 })
      jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfoFromXpand')
        .mockResolvedValue({ status: 200, data: validRentalProperty() })

      const res = await request(app.callback()).get('/leases/for-csc')

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([])
    })

    it('filters out lease when rental property fetch fails', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([validLease()]))
      jest
        .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
        .mockResolvedValue({ ok: true, data: validContact() })
      jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfoFromXpand')
        .mockResolvedValue({ status: 500, data: undefined })

      const res = await request(app.callback()).get('/leases/for-csc')

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([])
    })

    it('filters out lease for contact with protectedIdentity', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([validLease()]))
      jest
        .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
        .mockResolvedValue({
          ok: true,
          data: factory.contact.build({ protectedIdentity: true }),
        })
      jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfoFromXpand')
        .mockResolvedValue({ status: 200, data: validRentalProperty() })

      const res = await request(app.callback()).get('/leases/for-csc')

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([])
    })

    it('filters out lease for deceased contact', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([validLease()]))
      jest
        .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
        .mockResolvedValue({
          ok: true,
          data: factory.contact.build({ deceased: true }),
        })
      jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfoFromXpand')
        .mockResolvedValue({ status: 200, data: validRentalProperty() })

      const res = await request(app.callback()).get('/leases/for-csc')

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([])
    })

    it('filters out lease for emigrated contact', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([validLease()]))
      jest
        .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
        .mockResolvedValue({
          ok: true,
          data: factory.contact.build({ emigrated: true }),
        })
      jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfoFromXpand')
        .mockResolvedValue({ status: 200, data: validRentalProperty() })

      const res = await request(app.callback()).get('/leases/for-csc')

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([])
    })

    it('filters out lease for contact with noAdvertising', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([validLease()]))
      jest
        .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
        .mockResolvedValue({
          ok: true,
          data: factory.contact.build({ noAdvertising: true }),
        })
      jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfoFromXpand')
        .mockResolvedValue({ status: 200, data: validRentalProperty() })

      const res = await request(app.callback()).get('/leases/for-csc')

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([])
    })

    it('filters out lease for company contact (contactCode not starting with P)', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([validLease()]))
      jest
        .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
        .mockResolvedValue({
          ok: true,
          data: factory.contact.build({ contactCode: 'K123456' }),
        })
      jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfoFromXpand')
        .mockResolvedValue({ status: 200, data: validRentalProperty() })

      const res = await request(app.callback()).get('/leases/for-csc')

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([])
    })

    it('filters out rental object with test id starting with 000-000', async () => {
      jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([validLease()]))
      jest
        .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
        .mockResolvedValue({ ok: true, data: validContact() })
      jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfoFromXpand')
        .mockResolvedValue({
          status: 200,
          data: factory.rentalPropertyInfo.build({ id: '000-000-01-0101' }),
        })

      const res = await request(app.callback()).get('/leases/for-csc')

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([])
    })

    it('returns correctly mapped lease data for a valid lease', async () => {
      const lease = validLease()
      const contact = validContact()
      const rentalProperty = validRentalProperty()

      jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([lease]))
      jest
        .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
        .mockResolvedValue({ ok: true, data: contact })
      jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfoFromXpand')
        .mockResolvedValue({ status: 200, data: rentalProperty })

      const res = await request(app.callback()).get('/leases/for-csc')

      expect(res.status).toBe(200)
      expect(res.body.content).toHaveLength(1)
      expect(res.body.content[0]).toMatchObject({
        division_1038: lease.leaseId,
        division_1501: contact.contactCode,
        respondent_name_first: contact.firstName,
        respondent_name_last: contact.lastName,
        respondent_email: contact.emailAddress,
        object_ref_nr: rentalProperty.id,
        division_1011: rentalProperty.districtCode,
        division_1048: rentalProperty.district,
        division_1242: rentalProperty.marketArea,
      })
    })

    it('maps null enrichment fields to empty strings for CSC export', async () => {
      const lease = validLease()
      const contact = validContact()
      const rentalProperty = factory.rentalPropertyInfo.build({
        id: '705-001-01-0101',
        districtCode: null,
        district: null,
        marketAreaCode: null,
        marketArea: null,
        building: {
          buildingCode: null,
          building: null,
          buildingTypeCode: null,
          buildingTypeCaption: null,
        },
        address: {
          street: 'Stentorpsgatan 9 A',
          number: '',
          postalCode: '72216',
          city: 'Västerås',
        },
      })

      jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([lease]))
      jest
        .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
        .mockResolvedValue({ ok: true, data: contact })
      jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfoFromXpand')
        .mockResolvedValue({ status: 200, data: rentalProperty })

      const res = await request(app.callback()).get('/leases/for-csc')

      expect(res.status).toBe(200)
      expect(res.body.content).toHaveLength(1)
      expect(res.body.content[0]).toMatchObject({
        division_1011: '',
        division_1048: '',
        division_1242: '',
        real_estate_type: '',
      })
    })

    it('response _meta count reflects number of leases after filtering', async () => {
      const lease1 = buildLeaseSearchResult({
        leaseId: '705-001-01-0101/1',
        contacts: [
          {
            contactCode: 'P158770',
            name: 'Test Testsson',
            email: null,
            phone: null,
          },
        ],
        startDate: new Date('2024-01-01'),
      })
      const lease2 = buildLeaseSearchResult({
        leaseId: '705-001-01-0102/1',
        contacts: [
          {
            contactCode: 'P158771',
            name: 'Test Testsson 2',
            email: null,
            phone: null,
          },
        ],
        startDate: new Date('2024-01-01'),
      })

      jest
        .spyOn(tenantLeaseAdapter, 'searchLeases')
        .mockResolvedValue(buildPaginatedResponse([lease1, lease2]))
      jest
        .spyOn(tenantLeaseAdapter, 'getContactByContactCode')
        .mockResolvedValueOnce({
          ok: true,
          data: factory.contact.build({ contactCode: 'P158770' }),
        })
        .mockResolvedValueOnce({
          ok: true,
          data: factory.contact.build({
            contactCode: 'P158771',
            deceased: true,
          }),
        })
      jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfoFromXpand')
        .mockResolvedValue({ status: 200, data: validRentalProperty() })

      const res = await request(app.callback()).get('/leases/for-csc')

      expect(res.status).toBe(200)
      expect(res.body.content).toHaveLength(1)
      expect(res.body._meta.count).toBe(1)
    })
  })
})
