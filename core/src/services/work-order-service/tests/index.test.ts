import request from 'supertest'
import KoaRouter from '@koa/router'
import Koa from 'koa'
import bodyParser from 'koa-bodyparser'

import * as tenantLeaseAdapter from '../../../adapters/leasing-adapter'
import * as propertyManagementAdapter from '../../../adapters/property-management-adapter'
import * as leasingAdapter from '../../../adapters/leasing-adapter'
import * as communicationAdapter from '../../../adapters/communication-adapter'
import * as workOrderAdapter from '../../../adapters/work-order-adapter'
import * as propertyBaseAdapter from '../../../adapters/property-base-adapter'
import * as logWrites from '../../../adapters/communication-adapter/log-writes'
import { routes } from '../index'
import * as factory from '../../../../test/factories'
import * as schemas from '../schemas'

// The shared mock in .jest/common.ts lacks makeSuccessResponseBody
jest.mock('@onecore/utilities', () => ({
  ...jest.requireActual('@onecore/utilities'),
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
  generateRouteMetadata: jest.fn(),
}))

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(bodyParser())
app.use(router.routes())

describe('work-order-service index', () => {
  describe('GET /work-orders/data/:identifier', () => {
    const leaseMock = factory.lease.build()
    const contactMock = factory.contact.build()
    const rentalPropertyInfoMock = factory.rentalPropertyInfo.build()

    it('should handle leaseId case', async () => {
      const getLeaseSpy = jest
        .spyOn(tenantLeaseAdapter, 'getLease')
        .mockResolvedValue(leaseMock)

      const getRentalPropertyInfoSpy = jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfo')
        .mockResolvedValue(rentalPropertyInfoMock)

      const res = await request(app.callback()).get(
        '/work-orders/data/123?handler=leaseId'
      )

      expect(res.status).toBe(200)
      expect(getLeaseSpy).toHaveBeenCalledWith('123')
      expect(getRentalPropertyInfoSpy).toHaveBeenCalledWith('123-456-789')
      expect(res.body.content).toBeDefined()
    })

    it('should handle rentalObjectId case', async () => {
      const getRentalPropertyInfoSpy = jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfo')
        .mockResolvedValue(rentalPropertyInfoMock)

      const getLeasesForPropertyIdSpy = jest
        .spyOn(tenantLeaseAdapter, 'getLeasesByRentalObjectCode')
        .mockResolvedValue([leaseMock])

      const res = await request(app.callback()).get(
        '/work-orders/data/123-456-789?handler=rentalObjectId'
      )

      expect(res.status).toBe(200)
      expect(getRentalPropertyInfoSpy).toHaveBeenCalledWith('123-456-789')
      expect(getLeasesForPropertyIdSpy).toHaveBeenCalledWith('123-456-789', {
        status: ['current', 'upcoming'],
      })
      expect(res.body.content).toBeDefined()
    })

    it('should handle pnr case', async () => {
      const getContactForPnrSpy = jest
        .spyOn(tenantLeaseAdapter, 'getContactForPnr')
        .mockResolvedValue(contactMock)
      const getLeasesForContactCodeSpy = jest
        .spyOn(tenantLeaseAdapter, 'getLeasesByContactCode')
        .mockResolvedValue([leaseMock])

      const getRentalPropertyInfoSpy = jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfo')
        .mockResolvedValue(rentalPropertyInfoMock)

      const res = await request(app.callback()).get(
        '/work-orders/data/123?handler=pnr'
      )

      expect(res.status).toBe(200)
      expect(getContactForPnrSpy).toHaveBeenCalledWith('123')
      expect(getLeasesForContactCodeSpy).toHaveBeenCalledWith(
        contactMock.contactCode,
        {
          status: ['current', 'upcoming'],
        }
      )
      expect(getRentalPropertyInfoSpy).toHaveBeenCalledWith('123-456-789')
      expect(res.body.content).toBeDefined()
    })

    it('should handle phoneNumber case', async () => {
      const getContactByPhoneNumberSpy = jest
        .spyOn(tenantLeaseAdapter, 'getContactByPhoneNumber')
        .mockResolvedValue(contactMock)
      const getLeasesForContactCodeSpy = jest
        .spyOn(tenantLeaseAdapter, 'getLeasesByContactCode')
        .mockResolvedValue([leaseMock])

      const getRentalPropertyInfoSpy = jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfo')
        .mockResolvedValue(rentalPropertyInfoMock)

      const res = await request(app.callback()).get(
        '/work-orders/data/1234567890?handler=phoneNumber'
      )

      expect(res.status).toBe(200)
      expect(getContactByPhoneNumberSpy).toHaveBeenCalledWith('1234567890')
      expect(getLeasesForContactCodeSpy).toHaveBeenCalledWith('P158770', {
        status: ['current', 'upcoming'],
      })

      expect(getRentalPropertyInfoSpy).toHaveBeenCalledWith('123-456-789')
      expect(res.body.content).toBeDefined()
    })

    it('should handle contactCode case', async () => {
      const getLeasesForContactCodeSpy = jest
        .spyOn(tenantLeaseAdapter, 'getLeasesByContactCode')
        .mockResolvedValue([leaseMock])

      const getRentalPropertyInfoSpy = jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfo')
        .mockResolvedValue(rentalPropertyInfoMock)

      const res = await request(app.callback()).get(
        '/work-orders/data/P965339?handler=contactCode'
      )

      expect(res.status).toBe(200)
      expect(getLeasesForContactCodeSpy).toHaveBeenCalledWith('P965339', {
        status: ['current', 'upcoming'],
      })
      expect(getRentalPropertyInfoSpy).toHaveBeenCalledWith('123-456-789')
      expect(res.body.content).toBeDefined()
    })
  })

  describe('GET /work-orders/by-contact-code/:contactCode', () => {
    it('should return work orders by contact code', async () => {
      const getWorkOrdersByContactCodeSpy = jest
        .spyOn(workOrderAdapter, 'getWorkOrdersByContactCode')
        .mockResolvedValue({
          ok: true,
          data: factory.externalOdooWorkOrder.buildList(1),
        })

      const res = await request(app.callback()).get(
        '/work-orders/by-contact-code/P174958'
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toHaveProperty('totalCount')
      expect(res.body.content.totalCount).toBe(1)
      expect(res.body.content).toHaveProperty('workOrders')
      expect(res.body.content.workOrders).toHaveLength(1)
      expect(getWorkOrdersByContactCodeSpy).toHaveBeenCalledWith('P174958')
    })

    // Mina sidor disables the close button on this flag, via the .NET API.
    it('should expose a pending close request as closeRequestPending', async () => {
      jest
        .spyOn(workOrderAdapter, 'getWorkOrdersByContactCode')
        .mockResolvedValue({
          ok: true,
          data: [
            factory.externalOdooWorkOrder.build({ CloseRequestPending: true }),
          ],
        })

      const res = await request(app.callback()).get(
        '/work-orders/by-contact-code/P174958'
      )

      expect(res.status).toBe(200)
      expect(res.body.content.workOrders[0].closeRequestPending).toBe(true)
    })
    it('should return 500 if error', async () => {
      const getWorkOrdersByContactCodeSpy = jest
        .spyOn(workOrderAdapter, 'getWorkOrdersByContactCode')
        .mockRejectedValue(new Error('error'))

      const res = await request(app.callback()).get(
        '/work-orders/by-contact-code/P174958'
      )

      expect(res.status).toBe(500)
      expect(res.body).toHaveProperty('error')
      expect(res.body.error).toBe('Internal server error')
      expect(getWorkOrdersByContactCodeSpy).toHaveBeenCalledWith('P174958')
    })
  })

  describe('GET /work-orders/xpand/by-rental-property-id/:rentalPropertyId', () => {
    const rentalPropertyId = '406-028-02-0101'

    it('should return work orders by rentalPropertyId', async () => {
      const getXpandWorkOrdersByRentalPropertyId = jest
        .spyOn(workOrderAdapter, 'getXpandWorkOrdersByRentalPropertyId')
        .mockResolvedValue({
          ok: true,
          data: [
            {
              AccessCaption: 'test',
              Caption: 'test',
              Code: 'test',
              ContactCode: 'test',
              Id: '1',
              LastChanged: new Date().toISOString(),
              Priority: 'test',
              Registered: new Date().toISOString(),
              DueDate: null,
              RentalObjectCode: 'test',
              Status: 'test',
            },
          ],
        })

      const res = await request(app.callback()).get(
        `/work-orders/xpand/by-rental-property-id/${rentalPropertyId}`
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toHaveProperty('totalCount')
      expect(res.body.content.totalCount).toBe(1)
      expect(res.body.content).toHaveProperty('workOrders')
      expect(res.body.content.workOrders).toHaveLength(1)
      expect(getXpandWorkOrdersByRentalPropertyId).toHaveBeenCalledWith(
        rentalPropertyId,
        { limit: undefined, skip: undefined, sortAscending: undefined }
      )
    })

    it('should return 400 on invalid query params', async () => {
      const res = await request(app.callback()).get(
        `/work-orders/xpand/by-rental-property-id/${rentalPropertyId}?skip=tjena`
      )

      expect(res.status).toBe(400)
    })

    it('should return 500 if error', async () => {
      const getXpandWorkOrdersByRentalPropertyId = jest
        .spyOn(workOrderAdapter, 'getXpandWorkOrdersByRentalPropertyId')
        .mockRejectedValue(new Error('error'))

      const res = await request(app.callback()).get(
        `/work-orders/xpand/by-rental-property-id/${rentalPropertyId}`
      )

      expect(res.status).toBe(500)
      expect(res.body).toHaveProperty('error')
      expect(res.body.error).toBe('Internal server error')
      expect(getXpandWorkOrdersByRentalPropertyId).toHaveBeenCalledWith(
        rentalPropertyId,
        { limit: undefined, skip: undefined, sortAscending: undefined }
      )
    })
  })

  describe('GET /work-orders/xpand/:code', () => {
    const workOrderCode = '25-000050'
    const xpandWorkOrderDetailsMock =
      factory.externalXpandWorkOrderDetails.build({
        Code: workOrderCode,
      })

    it('should return work order details', async () => {
      const getXpandWorkOrderDetailsSpy = jest
        .spyOn(workOrderAdapter, 'getXpandWorkOrderDetails')
        .mockResolvedValue({
          ok: true,
          data: xpandWorkOrderDetailsMock,
        })

      const res = await request(app.callback()).get(
        `/work-orders/xpand/${workOrderCode}`
      )

      expect(res.status).toBe(200)
      expect(() =>
        schemas.CoreXpandWorkOrderDetailsSchema.parse(res.body.content)
      ).not.toThrow()

      expect(getXpandWorkOrderDetailsSpy).toHaveBeenCalledWith(workOrderCode)
    })

    it('should return 404 if work order is not found', async () => {
      jest
        .spyOn(workOrderAdapter, 'getXpandWorkOrderDetails')
        .mockResolvedValue({
          ok: false,
          err: 'not-found',
        })

      const res = await request(app.callback()).get(
        `/work-orders/xpand/${workOrderCode}`
      )

      expect(res.status).toBe(404)
    })

    it('should return 500 if error', async () => {
      const getXpandWorkOrderDetailsSpy = jest
        .spyOn(workOrderAdapter, 'getXpandWorkOrderDetails')
        .mockRejectedValue(new Error('error'))

      const res = await request(app.callback()).get(
        `/work-orders/xpand/${workOrderCode}`
      )

      expect(res.status).toBe(500)
      expect(res.body).toHaveProperty('error')
      expect(res.body.error).toBe('Internal server error')
      expect(getXpandWorkOrderDetailsSpy).toHaveBeenCalledWith(workOrderCode)
    })
  })

  describe('GET /work-orders/by-code/:code', () => {
    const odooWorkOrderMock = factory.externalOdooWorkOrder.build({
      Code: 'od-12345',
      Url: 'https://odoo.example.com/web#id=12345&model=maintenance.request&view_type=form',
    })

    it('should return the work order and pass the code through unchanged', async () => {
      const getWorkOrderByCodeSpy = jest
        .spyOn(workOrderAdapter, 'getWorkOrderByCode')
        .mockResolvedValue({ ok: true, data: odooWorkOrderMock })

      const res = await request(app.callback()).get(
        '/work-orders/by-code/od-12345'
      )

      expect(res.status).toBe(200)
      expect(() =>
        schemas.CoreWorkOrderSchema.parse(res.body.content)
      ).not.toThrow()
      expect(res.body.content.code).toBe('od-12345')
      expect(getWorkOrderByCodeSpy).toHaveBeenCalledWith('od-12345')
    })

    it('should accept a bare numeric code without the od- prefix', async () => {
      const getWorkOrderByCodeSpy = jest
        .spyOn(workOrderAdapter, 'getWorkOrderByCode')
        .mockResolvedValue({ ok: true, data: odooWorkOrderMock })

      const res = await request(app.callback()).get(
        '/work-orders/by-code/12345'
      )

      expect(res.status).toBe(200)
      expect(getWorkOrderByCodeSpy).toHaveBeenCalledWith('12345')
    })

    it('should return 404 when the work order is not found', async () => {
      jest
        .spyOn(workOrderAdapter, 'getWorkOrderByCode')
        .mockResolvedValue({ ok: false, err: 'not-found' })

      const res = await request(app.callback()).get(
        '/work-orders/by-code/od-99999'
      )

      expect(res.status).toBe(404)
    })

    it('should return 500 on an unknown error', async () => {
      jest
        .spyOn(workOrderAdapter, 'getWorkOrderByCode')
        .mockResolvedValue({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        '/work-orders/by-code/od-12345'
      )

      expect(res.status).toBe(500)
    })
  })

  describe('GET /work-orders/by-rental-property-id/:rentalPropertyId', () => {
    it('should return work orders by rental property id', async () => {
      const getWorkOrdersByRentalPropertyIdSpy = jest
        .spyOn(workOrderAdapter, 'getWorkOrdersByRentalPropertyId')
        .mockResolvedValue({
          ok: true,
          data: [
            {
              AccessCaption: 'accesscaption',
              Caption: 'caption',
              Code: 'code',
              ContactCode: 'contactCode',
              Description: 'description',
              DetailsCaption: 'detailsCaption',
              ExternalResource: false,
              Id: 'id',
              LastChanged: new Date().toISOString(),
              Priority: 'priority',
              Registered: new Date().toISOString(),
              RentalObjectCode: 'rentalObjectCode',
              Status: 'status',
              WorkOrderRows: [
                {
                  Description: 'description',
                  LocationCode: 'locationCode',
                  EquipmentCode: 'equipmentCode',
                },
              ],
              UseMasterKey: false,
              CloseRequestPending: false,
              Messages: [],
              DueDate: null,
            },
          ],
        })

      const res = await request(app.callback()).get(
        '/work-orders/by-rental-property-id/406-028-02-0101'
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toHaveProperty('totalCount')
      expect(res.body.content.totalCount).toBe(1)
      expect(res.body.content).toHaveProperty('workOrders')
      expect(res.body.content.workOrders).toHaveLength(1)
      expect(getWorkOrdersByRentalPropertyIdSpy).toHaveBeenCalledWith(
        '406-028-02-0101'
      )
    })
    it('should return 500 if error', async () => {
      const getWorkOrdersByRentalPropertyIdSpy = jest
        .spyOn(workOrderAdapter, 'getWorkOrdersByRentalPropertyId')
        .mockRejectedValue(new Error('error'))

      const res = await request(app.callback()).get(
        '/work-orders/by-rental-property-id/406-028-02-0101'
      )

      expect(res.status).toBe(500)
      expect(res.body).toHaveProperty('error')
      expect(res.body.error).toBe('Internal server error')
      expect(getWorkOrdersByRentalPropertyIdSpy).toHaveBeenCalledWith(
        '406-028-02-0101'
      )
    })
  })

  describe('GET /work-orders/by-property-id/:propertyId', () => {
    const propertyId = '123'

    it('should return work orders by property id', async () => {
      const getWorkOrdersByPropertyIdSpy = jest
        .spyOn(workOrderAdapter, 'getWorkOrdersByPropertyId')
        .mockResolvedValue({
          ok: true,
          data: [
            {
              AccessCaption: 'accesscaption',
              Caption: 'caption',
              Code: 'code',
              ContactCode: 'contactCode',
              Description: 'description',
              DetailsCaption: 'detailsCaption',
              ExternalResource: false,
              Id: 'id',
              LastChanged: new Date().toISOString(),
              Priority: 'priority',
              Registered: new Date().toISOString(),
              RentalObjectCode: 'rentalObjectCode',
              Status: 'status',
              WorkOrderRows: [
                {
                  Description: 'description',
                  LocationCode: 'locationCode',
                  EquipmentCode: 'equipmentCode',
                },
              ],
              UseMasterKey: false,
              CloseRequestPending: false,
              Messages: [],
              DueDate: null,
              Url: 'http://example.com',
            },
          ],
        })

      const res = await request(app.callback()).get(
        `/work-orders/by-property-id/${propertyId}`
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toHaveProperty('totalCount')
      expect(res.body.content.totalCount).toBe(1)
      expect(res.body.content).toHaveProperty('workOrders')
      expect(res.body.content.workOrders).toHaveLength(1)
      expect(getWorkOrdersByPropertyIdSpy).toHaveBeenCalledWith(propertyId)
    })

    it('should return 500 if error', async () => {
      const getWorkOrdersByPropertyIdSpy = jest
        .spyOn(workOrderAdapter, 'getWorkOrdersByPropertyId')
        .mockRejectedValue(new Error('error'))

      const res = await request(app.callback()).get(
        `/work-orders/by-property-id/${propertyId}`
      )

      expect(res.status).toBe(500)
      expect(res.body).toHaveProperty('error')
      expect(res.body.error).toBe('Internal server error')
      expect(getWorkOrdersByPropertyIdSpy).toHaveBeenCalledWith(propertyId)
    })
  })

  describe('GET /work-orders/xpand/by-property-id/:propertyId', () => {
    const propertyId = '123'

    it('should return work orders by propertyId', async () => {
      const getXpandWorkOrdersByPropertyIdSpy = jest
        .spyOn(workOrderAdapter, 'getXpandWorkOrdersByPropertyId')
        .mockResolvedValue({
          ok: true,
          data: [
            {
              AccessCaption: 'test',
              Caption: 'test',
              Code: 'test',
              ContactCode: 'test',
              Id: '1',
              LastChanged: new Date().toISOString(),
              Priority: 'test',
              Registered: new Date().toISOString(),
              DueDate: null,
              RentalObjectCode: 'test',
              Status: 'test',
            },
          ],
        })

      const res = await request(app.callback()).get(
        `/work-orders/xpand/by-property-id/${propertyId}`
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toHaveProperty('totalCount')
      expect(res.body.content.totalCount).toBe(1)
      expect(res.body.content).toHaveProperty('workOrders')
      expect(res.body.content.workOrders).toHaveLength(1)
      expect(getXpandWorkOrdersByPropertyIdSpy).toHaveBeenCalledWith(
        propertyId,
        { limit: undefined, skip: undefined, sortAscending: undefined }
      )
    })

    it('should return 400 on invalid query params', async () => {
      const res = await request(app.callback()).get(
        `/work-orders/xpand/by-property-id/${propertyId}?skip=invalid`
      )

      expect(res.status).toBe(400)
    })

    it('should return 500 if error', async () => {
      const getXpandWorkOrdersByPropertyIdSpy = jest
        .spyOn(workOrderAdapter, 'getXpandWorkOrdersByPropertyId')
        .mockRejectedValue(new Error('error'))

      const res = await request(app.callback()).get(
        `/work-orders/xpand/by-property-id/${propertyId}`
      )

      expect(res.status).toBe(500)
      expect(res.body).toHaveProperty('error')
      expect(res.body.error).toBe('Internal server error')
      expect(getXpandWorkOrdersByPropertyIdSpy).toHaveBeenCalledWith(
        propertyId,
        { limit: undefined, skip: undefined, sortAscending: undefined }
      )
    })
  })

  describe('POST /work-orders', () => {
    const rentalPropertyInfoMock = factory.rentalPropertyInfo.build()
    const tenantMock = factory.tenant.build()
    const createWorkOrderDetailsMock = factory.createWorkOrderDetails.build()

    it('should create work order', async () => {
      const getRentalPropertyInfoSpy = jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfo')
        .mockResolvedValue(rentalPropertyInfoMock)

      const getTenantByContactCodeSpy = jest
        .spyOn(leasingAdapter, 'getTenantByContactCode')
        .mockResolvedValue({ ok: true, data: tenantMock })

      const createWorkOrderSpy = jest
        .spyOn(workOrderAdapter, 'createWorkOrder')
        .mockResolvedValue({ ok: true, data: { newWorkOrderId: 1 } })

      const res = await request(app.callback())
        .post('/work-orders')
        .send(createWorkOrderDetailsMock)

      expect(res.status).toBe(200)
      expect(res.body.message).toBeDefined()
      expect(createWorkOrderSpy).toHaveBeenCalled()
      expect(getRentalPropertyInfoSpy).toHaveBeenCalled()
      expect(getTenantByContactCodeSpy).toHaveBeenCalled()
    })

    it('passes the component ids of a row through to the work-order adapter', async () => {
      // Arrange
      jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfo')
        .mockResolvedValue(rentalPropertyInfoMock)
      jest
        .spyOn(leasingAdapter, 'getTenantByContactCode')
        .mockResolvedValue({ ok: true, data: tenantMock })
      const createWorkOrderSpy = jest
        .spyOn(workOrderAdapter, 'createWorkOrder')
        .mockResolvedValue({ ok: true, data: { newWorkOrderId: 1 } })
      const body = {
        ...createWorkOrderDetailsMock,
        Rows: [{ ...createWorkOrderDetailsMock.Rows[0], ComponentIds: ['c1'] }],
      }

      // Act
      const res = await request(app.callback()).post('/work-orders').send(body)

      // Assert
      expect(res.status).toBe(200)
      expect(createWorkOrderSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          details: expect.objectContaining({
            Rows: [expect.objectContaining({ ComponentIds: ['c1'] })],
          }),
        })
      )
    })

    it('should return 400 if ContactCode is missing', async () => {
      const {
        ContactCode: _ContactCode,
        ...workOrderDetailsWithoutContactCode
      } = createWorkOrderDetailsMock
      const res = await request(app.callback())
        .post('/work-orders')
        .send(workOrderDetailsWithoutContactCode)

      expect(res.status).toBe(400)
      expect(res.body.reason).toBe('ContactCode is missing')
    })

    it('should return 400 if RentalObjectCode is missing', async () => {
      const {
        RentalObjectCode: _RentalObjectCode,
        ...workOrderDetailsWithoutRentalObjectCode
      } = createWorkOrderDetailsMock
      const res = await request(app.callback())
        .post('/work-orders')
        .send(workOrderDetailsWithoutRentalObjectCode)

      expect(res.status).toBe(400)
      expect(res.body.reason).toBe('RentalObjectCode is missing')
    })

    it('should return 400 if no work orders found in request', async () => {
      const res = await request(app.callback())
        .post('/work-orders')
        .send({ ...createWorkOrderDetailsMock, Rows: [] })

      expect(res.status).toBe(400)
      expect(res.body.reason).toBe('No work orders found in request')
    })

    it('should return 404 if rental property not found', async () => {
      jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfo')
        .mockResolvedValue(null)

      const res = await request(app.callback())
        .post('/work-orders')
        .send(createWorkOrderDetailsMock)

      expect(res.status).toBe(404)
      expect(res.body.reason).toBe('Rental property not found')
    })

    it('should return 404 if no active lease found for rental property', async () => {
      const yesterday = new Date()
      yesterday.setDate(yesterday.getDate() - 1)
      tenantMock.housingContracts[0].leaseEndDate = yesterday

      jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfo')
        .mockResolvedValue(rentalPropertyInfoMock)

      jest
        .spyOn(leasingAdapter, 'getTenantByContactCode')
        .mockResolvedValue({ ok: true, data: tenantMock })

      const res = await request(app.callback())
        .post('/work-orders')
        .send(createWorkOrderDetailsMock)

      expect(res.status).toBe(404)
      expect(res.body.reason).toBe(
        'Cannot find active lease for rental property'
      )
    })
  })

  describe('GET /work-orders/component-options', () => {
    const rentalObjectCode = '123-456-789'

    const tenantWithLeaseOn = (code: string) => {
      const tenant = factory.tenant.build()
      tenant.housingContracts = [
        factory.lease.build({
          rentalPropertyId: code,
          leaseEndDate: undefined,
        }),
      ]
      return tenant
    }

    const applianceComponent = (typeName: string) =>
      factory.component.build({
        subtype: factory.componentSubtype.build({
          subTypeName: 'Fristående',
          componentType: factory.componentType.build({ typeName }),
        }),
        model: factory.componentModel.build({
          modelName: 'Modell X',
          manufacturer: 'Electrolux',
        }),
        componentInstallations: [
          factory.componentInstallation.build({
            installationDate: '2024-01-01T00:00:00.000Z',
          }),
        ],
      })

    const url = (contactCode: string, code: string) =>
      `/work-orders/component-options?contactCode=${contactCode}&rentalObjectCode=${code}`

    beforeEach(() => {
      // clearAllMocks, not restoreAllMocks: later describes create their
      // spies at collection time and must keep them.
      jest.clearAllMocks()
    })

    it('returns the trimmed dishwasher of the active lease', async () => {
      // Arrange
      const tenant = tenantWithLeaseOn(rentalObjectCode)
      const kitchen = factory.room.build({ name: 'Kök' })
      const dishwasher = applianceComponent('Diskmaskin')
      jest
        .spyOn(leasingAdapter, 'getTenantByContactCode')
        .mockResolvedValue({ ok: true, data: tenant })
      jest
        .spyOn(propertyBaseAdapter, 'getRooms')
        .mockResolvedValue({ ok: true, data: [kitchen] })
      const getComponentsSpy = jest
        .spyOn(propertyBaseAdapter, 'getComponentsByRoomId')
        .mockResolvedValue({ ok: true, data: [dishwasher] })

      // Act
      const res = await request(app.callback()).get(
        url(tenant.contactCode, rentalObjectCode)
      )

      // Assert
      expect(res.status).toBe(200)
      expect(getComponentsSpy).toHaveBeenCalledWith(kitchen.propertyObjectId)
      expect(res.body.content).toEqual([
        {
          id: dishwasher.id,
          typeName: 'Diskmaskin',
          subtypeName: 'Fristående',
          modelName: 'Modell X',
          manufacturer: 'Electrolux',
          roomId: kitchen.id,
          roomName: 'Kök',
          equipmentCodes: ['DM'],
        },
      ])
    })

    it('skips deleted rooms without reading their components', async () => {
      // Arrange
      const tenant = tenantWithLeaseOn(rentalObjectCode)
      const kitchen = factory.room.build({ name: 'Kök' })
      const deletedRoom = factory.room.build({ name: 'Förråd', deleted: true })
      const dishwasher = applianceComponent('Diskmaskin')
      jest
        .spyOn(leasingAdapter, 'getTenantByContactCode')
        .mockResolvedValue({ ok: true, data: tenant })
      jest
        .spyOn(propertyBaseAdapter, 'getRooms')
        .mockResolvedValue({ ok: true, data: [kitchen, deletedRoom] })
      const getComponentsSpy = jest
        .spyOn(propertyBaseAdapter, 'getComponentsByRoomId')
        .mockResolvedValue({ ok: true, data: [dishwasher] })

      // Act
      const res = await request(app.callback()).get(
        url(tenant.contactCode, rentalObjectCode)
      )

      // Assert
      expect(res.status).toBe(200)
      expect(getComponentsSpy).toHaveBeenCalledTimes(1)
      expect(getComponentsSpy).toHaveBeenCalledWith(kitchen.propertyObjectId)
      expect(res.body.content).toEqual([
        expect.objectContaining({ id: dishwasher.id, roomId: kitchen.id }),
      ])
    })

    it('responds 404 without reading rooms when the active lease is on another rental object', async () => {
      // Arrange
      const tenant = tenantWithLeaseOn('999-999-999')
      const getTenantSpy = jest
        .spyOn(leasingAdapter, 'getTenantByContactCode')
        .mockResolvedValue({ ok: true, data: tenant })
      const getRoomsSpy = jest
        .spyOn(propertyBaseAdapter, 'getRooms')
        .mockResolvedValue({ ok: true, data: [] })
      const getComponentsSpy = jest
        .spyOn(propertyBaseAdapter, 'getComponentsByRoomId')
        .mockResolvedValue({ ok: true, data: [] })

      // Act
      const res = await request(app.callback()).get(
        url(tenant.contactCode, rentalObjectCode)
      )

      // Assert
      expect(res.status).toBe(404)
      expect(getTenantSpy).toHaveBeenCalledWith(tenant.contactCode)
      expect(getRoomsSpy).not.toHaveBeenCalled()
      expect(getComponentsSpy).not.toHaveBeenCalled()
    })

    it.each([
      ['contact-not-found', 404],
      ['contact-not-tenant', 404],
      ['no-valid-housing-contract', 404],
      ['unknown', 500],
    ] as const)(
      'responds %s from leasing with %i',
      async (leasingError, expectedStatus) => {
        // Arrange
        const contactCode = factory.tenant.build().contactCode
        const getTenantSpy = jest
          .spyOn(leasingAdapter, 'getTenantByContactCode')
          .mockResolvedValue({ ok: false, err: leasingError })
        const getRoomsSpy = jest
          .spyOn(propertyBaseAdapter, 'getRooms')
          .mockResolvedValue({ ok: true, data: [] })

        // Act
        const res = await request(app.callback()).get(
          url(contactCode, rentalObjectCode)
        )

        // Assert
        expect(res.status).toBe(expectedStatus)
        expect(getTenantSpy).toHaveBeenCalledWith(contactCode)
        expect(getRoomsSpy).not.toHaveBeenCalled()
      }
    )

    it('responds 500 when the rooms cannot be read', async () => {
      // Arrange
      const tenant = tenantWithLeaseOn(rentalObjectCode)
      jest
        .spyOn(leasingAdapter, 'getTenantByContactCode')
        .mockResolvedValue({ ok: true, data: tenant })
      jest
        .spyOn(propertyBaseAdapter, 'getRooms')
        .mockResolvedValue({ ok: false, err: 'unknown' })

      // Act
      const res = await request(app.callback()).get(
        url(tenant.contactCode, rentalObjectCode)
      )

      // Assert
      expect(res.status).toBe(500)
    })

    it('responds 500 without a partial list when one room fails', async () => {
      // Arrange
      const tenant = tenantWithLeaseOn(rentalObjectCode)
      const kitchen = factory.room.build({ name: 'Kök' })
      const laundry = factory.room.build({ name: 'Tvätt' })
      jest
        .spyOn(leasingAdapter, 'getTenantByContactCode')
        .mockResolvedValue({ ok: true, data: tenant })
      jest
        .spyOn(propertyBaseAdapter, 'getRooms')
        .mockResolvedValue({ ok: true, data: [kitchen, laundry] })
      jest
        .spyOn(propertyBaseAdapter, 'getComponentsByRoomId')
        .mockImplementation(async (roomId: string) =>
          roomId === kitchen.id
            ? { ok: true, data: [applianceComponent('Diskmaskin')] }
            : { ok: false, err: 'upstream_error' }
        )

      // Act
      const res = await request(app.callback()).get(
        url(tenant.contactCode, rentalObjectCode)
      )

      // Assert
      expect(res.status).toBe(500)
      expect(res.body.content).toBeUndefined()
    })

    it('responds 200 with an empty list when no component is an appliance', async () => {
      // Arrange
      const tenant = tenantWithLeaseOn(rentalObjectCode)
      jest
        .spyOn(leasingAdapter, 'getTenantByContactCode')
        .mockResolvedValue({ ok: true, data: tenant })
      jest
        .spyOn(propertyBaseAdapter, 'getRooms')
        .mockResolvedValue({ ok: true, data: [factory.room.build()] })
      jest
        .spyOn(propertyBaseAdapter, 'getComponentsByRoomId')
        .mockResolvedValue({ ok: true, data: [applianceComponent('Golv')] })

      // Act
      const res = await request(app.callback()).get(
        url(tenant.contactCode, rentalObjectCode)
      )

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([])
    })

    it.each([
      ['contactCode', `?rentalObjectCode=${rentalObjectCode}`],
      [
        'rentalObjectCode',
        `?contactCode=${factory.tenant.build().contactCode}`,
      ],
    ])('responds 400 when %s is missing', async (_param, query) => {
      // Arrange
      const getTenantSpy = jest
        .spyOn(leasingAdapter, 'getTenantByContactCode')
        .mockResolvedValue({ ok: false, err: 'unknown' })

      // Act
      const res = await request(app.callback()).get(
        `/work-orders/component-options${query}`
      )

      // Assert
      expect(res.status).toBe(400)
      expect(getTenantSpy).not.toHaveBeenCalled()
    })
  })

  describe('POST /work-orders/:workOrderId/close', () => {
    it('responds 200 with the message in content when the work order is closed', async () => {
      const closeWorkOrderSpy = jest
        .spyOn(workOrderAdapter, 'closeWorkOrder')
        .mockResolvedValue({ ok: true, data: 'Work order closed successfully' })

      const res = await request(app.callback()).post('/work-orders/13/close')

      expect(res.status).toBe(200)
      expect(res.body.content.message).toBe(
        'Work order with ID 13 updated successfully'
      )
      expect(closeWorkOrderSpy).toHaveBeenCalledWith('13')
    })

    it('responds 409 refused with the reason when the close is refused', async () => {
      jest.spyOn(workOrderAdapter, 'closeWorkOrder').mockResolvedValue({
        ok: false,
        err: 'refused',
        message: 'Vägrad',
      })

      const res = await request(app.callback()).post('/work-orders/13/close')

      expect(res.status).toBe(409)
      expect(res.body.error).toBe('refused')
      expect(res.body.reason).toBe('Vägrad')
    })

    it.each(['request-failed', 'request-error'] as const)(
      'responds 500 close-failed when the adapter returns %s',
      async (err) => {
        jest
          .spyOn(workOrderAdapter, 'closeWorkOrder')
          .mockResolvedValue({ ok: false, err })

        const res = await request(app.callback()).post('/work-orders/13/close')

        expect(res.status).toBe(500)
        expect(res.body.error).toBe('close-failed')
      }
    )
  })

  describe('POST /work-orders/from-inspection', () => {
    const group = {
      maintenanceTeamId: 1,
      maintenanceTeamName: 'Snickare',
      descriptionHtml: 'A',
    }

    beforeEach(() => {
      jest
        .spyOn(propertyManagementAdapter, 'getRentalPropertyInfo')
        .mockResolvedValue(factory.rentalPropertyInfo.build())
    })

    // The request schema is a plain z.object, which strips keys it doesn't
    // know — without the field in the shared group schema the components
    // would silently never reach the work-order service.
    it('passes the components and their notes through to the work-order adapter', async () => {
      const createSpy = jest
        .spyOn(workOrderAdapter, 'createInspectionWorkOrders')
        .mockResolvedValue({
          ok: true,
          data: { results: [{ maintenanceTeamId: 1, ok: true }] },
        })

      const res = await request(app.callback())
        .post('/work-orders/from-inspection')
        .send({
          rentalObjectCode: '123-456-789',
          inspectionId: 'INSP-1',
          groups: [
            {
              ...group,
              components: [{ id: 'comp-a', note: 'N' }, { id: 'comp-b' }],
            },
          ],
        })

      expect(res.status).toBe(200)
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          inspectionId: 'INSP-1',
          groups: [
            expect.objectContaining({
              components: [{ id: 'comp-a', note: 'N' }, { id: 'comp-b' }],
            }),
          ],
        })
      )
    })

    it('accepts groups without component ids', async () => {
      const createSpy = jest
        .spyOn(workOrderAdapter, 'createInspectionWorkOrders')
        .mockResolvedValue({
          ok: true,
          data: { results: [{ maintenanceTeamId: 1, ok: true }] },
        })

      const res = await request(app.callback())
        .post('/work-orders/from-inspection')
        .send({ rentalObjectCode: '123-456-789', groups: [group] })

      expect(res.status).toBe(200)
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({ groups: [group] })
      )
    })
  })

  describe('POST /work-orders/:workOrderId/close-request', () => {
    it('forwards a close request without a reason', async () => {
      const requestCloseSpy = jest
        .spyOn(workOrderAdapter, 'requestCloseWorkOrder')
        .mockResolvedValue({ ok: true, data: null })

      const res = await request(app.callback()).post(
        '/work-orders/13/close-request'
      )

      expect(res.status).toBe(200)
      expect(res.body.message).toBeDefined()
      expect(requestCloseSpy).toHaveBeenLastCalledWith('13', undefined)
    })

    it('forwards the reason the tenant gave', async () => {
      const requestCloseSpy = jest
        .spyOn(workOrderAdapter, 'requestCloseWorkOrder')
        .mockResolvedValue({ ok: true, data: null })

      const res = await request(app.callback())
        .post('/work-orders/13/close-request')
        .send({ reason: 'Felet har försvunnit' })

      expect(res.status).toBe(200)
      expect(requestCloseSpy).toHaveBeenLastCalledWith(
        '13',
        'Felet har försvunnit'
      )
    })

    it('returns 409 when a close request is refused', async () => {
      jest
        .spyOn(workOrderAdapter, 'requestCloseWorkOrder')
        .mockResolvedValue({ ok: false, err: 'conflict' })

      const res = await request(app.callback()).post(
        '/work-orders/13/close-request'
      )

      expect(res.status).toBe(409)
      expect(res.body.error).toBe('close-request-conflict')
    })

    it('returns 500 when the work-order service fails', async () => {
      jest
        .spyOn(workOrderAdapter, 'requestCloseWorkOrder')
        .mockResolvedValue({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).post(
        '/work-orders/13/close-request'
      )

      expect(res.status).toBe(500)
    })

    it('returns 400 and does not call the service when the reason is not a string', async () => {
      const requestCloseSpy = jest
        .spyOn(workOrderAdapter, 'requestCloseWorkOrder')
        .mockResolvedValue({ ok: true, data: null })
      requestCloseSpy.mockClear()

      const res = await request(app.callback())
        .post('/work-orders/13/close-request')
        .send({ reason: 42 })

      expect(res.status).toBe(400)
      expect(requestCloseSpy).not.toHaveBeenCalled()
    })
  })

  describe('POST /work-orders/:workOrderId/update', () => {
    const workOrderId = '13'
    const message = 'test'
    const updateWorkOrderSpy = jest
      .spyOn(workOrderAdapter, 'updateWorkOrder')
      .mockResolvedValue({ ok: true, data: 'Work order updated successfully' })

    beforeEach(() => {
      updateWorkOrderSpy.mockClear()
    })

    it('should update work order', async () => {
      const res = await request(app.callback())
        .post(`/work-orders/${workOrderId}/update`)
        .send({ message })

      expect(res.status).toBe(200)
      expect(res.body.message).toBeDefined()
      expect(updateWorkOrderSpy).toHaveBeenCalledWith(workOrderId, message)
    })

    it('should return 400 if message body is missing', async () => {
      const res = await request(app.callback())
        .post(`/work-orders/${workOrderId}/update`)
        .send({})

      expect(res.status).toBe(400)
      expect(res.body.reason).toBe('Message is missing from the request body')
      expect(updateWorkOrderSpy).not.toHaveBeenCalled()
    })
  })

  describe('POST /work-orders/send-sms', () => {
    const sendWorkOrderSmsSpy = jest.spyOn(
      communicationAdapter,
      'sendWorkOrderSms'
    )

    beforeEach(() => {
      sendWorkOrderSmsSpy.mockReset()
    })

    it('should return 200', async () => {
      sendWorkOrderSmsSpy.mockResolvedValue(
        Promise.resolve({ ok: true, data: {} })
      )
      const res = await request(app.callback())
        .post('/work-orders/send-sms')
        .send({
          phoneNumber: '1234567890',
          text: 'test',
        })

      expect(res.status).toBe(200)
      expect(res.body.message).toBeDefined()
      expect(sendWorkOrderSmsSpy).toHaveBeenCalled()
    })

    it('should return 400 if phoneNumber or message are missing', async () => {
      sendWorkOrderSmsSpy.mockResolvedValue(
        Promise.resolve({ ok: true, data: {} })
      )

      const resMissingPhoneNumber = await request(app.callback())
        .post('/work-orders/send-sms')
        .send({
          message: 'test',
        })

      expect(resMissingPhoneNumber.status).toBe(400)
      expect(resMissingPhoneNumber.body.reason).toBeDefined()
      expect(sendWorkOrderSmsSpy).not.toHaveBeenCalled()

      const resMissingMessage = await request(app.callback())
        .post('/work-orders/send-sms')
        .send({
          phoneNumber: '1234567890',
        })

      expect(resMissingMessage.status).toBe(400)
      expect(resMissingMessage.body.reason).toBeDefined()
      expect(sendWorkOrderSmsSpy).not.toHaveBeenCalled()
    })
  })

  describe('POST /work-orders/send-email', () => {
    const sendWorkOrderEmailSpy = jest.spyOn(
      communicationAdapter,
      'sendWorkOrderEmail'
    )

    beforeEach(() => {
      sendWorkOrderEmailSpy.mockReset()
    })

    it('should return 200', async () => {
      sendWorkOrderEmailSpy.mockResolvedValue(
        Promise.resolve({ ok: true, data: {} })
      )
      const res = await request(app.callback())
        .post('/work-orders/send-email')
        .send({
          to: 'hello@example.com',
          subject: 'subject',
          text: 'hello',
        })

      expect(res.status).toBe(200)
      expect(res.body.message).toBeDefined()
      expect(sendWorkOrderEmailSpy).toHaveBeenCalled()
    })

    it('should return 400 if to, subject or message are missing', async () => {
      sendWorkOrderEmailSpy.mockResolvedValue(
        Promise.resolve({ ok: true, data: {} })
      )

      const resMissingTo = await request(app.callback())
        .post('/work-orders/send-email')
        .send({
          subject: 'subject',
          message: 'hello',
        })

      expect(resMissingTo.status).toBe(400)
      expect(resMissingTo.body.reason).toBeDefined()
      expect(sendWorkOrderEmailSpy).not.toHaveBeenCalled()

      const resMissingMessage = await request(app.callback())
        .post('/work-orders/send-email')
        .send({
          to: 'hello@example.com',
          subject: 'subject',
        })

      expect(resMissingMessage.status).toBe(400)
      expect(resMissingMessage.body.reason).toBeDefined()
      expect(sendWorkOrderEmailSpy).not.toHaveBeenCalled()

      const resMissingSubject = await request(app.callback())
        .post('/work-orders/send-email')
        .send({
          to: 'hello@example.com',
          message: 'hello',
        })

      expect(resMissingSubject.status).toBe(400)
      expect(resMissingSubject.body.reason).toBeDefined()
      expect(sendWorkOrderEmailSpy).not.toHaveBeenCalled()
    })
  })

  describe('GET /work-orders/by-building-id/:buildingId', () => {
    const buildingId = '789-012'

    it('should return work orders by building id', async () => {
      const getWorkOrdersByBuildingIdSpy = jest
        .spyOn(workOrderAdapter, 'getWorkOrdersByBuildingId')
        .mockResolvedValue({
          ok: true,
          data: [
            {
              AccessCaption: 'accesscaption',
              Caption: 'caption',
              Code: 'code',
              ContactCode: 'contactCode',
              Description: 'description',
              DetailsCaption: 'detailsCaption',
              ExternalResource: false,
              Id: 'id',
              LastChanged: new Date().toISOString(),
              Priority: 'priority',
              Registered: new Date().toISOString(),
              RentalObjectCode: 'rentalObjectCode',
              Status: 'status',
              WorkOrderRows: [
                {
                  Description: 'description',
                  LocationCode: 'locationCode',
                  EquipmentCode: 'equipmentCode',
                },
              ],
              UseMasterKey: false,
              CloseRequestPending: false,
              Messages: [],
              DueDate: null,
              Url: 'http://example.com',
            },
          ],
        })

      const res = await request(app.callback()).get(
        `/work-orders/by-building-id/${buildingId}`
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toHaveProperty('totalCount')
      expect(res.body.content.totalCount).toBe(1)
      expect(res.body.content).toHaveProperty('workOrders')
      expect(res.body.content.workOrders).toHaveLength(1)
      expect(getWorkOrdersByBuildingIdSpy).toHaveBeenCalledWith(buildingId)
    })

    it('should return 500 if error', async () => {
      const getWorkOrdersByBuildingIdSpy = jest
        .spyOn(workOrderAdapter, 'getWorkOrdersByBuildingId')
        .mockRejectedValue(new Error('error'))

      const res = await request(app.callback()).get(
        `/work-orders/by-building-id/${buildingId}`
      )

      expect(res.status).toBe(500)
      expect(res.body).toHaveProperty('error')
      expect(res.body.error).toBe('Internal server error')
      expect(getWorkOrdersByBuildingIdSpy).toHaveBeenCalledWith(buildingId)
    })
  })

  describe('GET /work-orders/xpand/by-building-id/:buildingId', () => {
    const buildingId = '789-012'

    it('should return work orders by buildingId', async () => {
      const getXpandWorkOrdersByBuildingIdSpy = jest
        .spyOn(workOrderAdapter, 'getXpandWorkOrdersByBuildingId')
        .mockResolvedValue({
          ok: true,
          data: [
            {
              AccessCaption: 'test',
              Caption: 'test',
              Code: 'test',
              ContactCode: 'test',
              Id: '1',
              LastChanged: new Date().toISOString(),
              Priority: 'test',
              Registered: new Date().toISOString(),
              DueDate: null,
              RentalObjectCode: 'test',
              Status: 'test',
            },
          ],
        })

      const res = await request(app.callback()).get(
        `/work-orders/xpand/by-building-id/${buildingId}`
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toHaveProperty('totalCount')
      expect(res.body.content.totalCount).toBe(1)
      expect(res.body.content).toHaveProperty('workOrders')
      expect(res.body.content.workOrders).toHaveLength(1)
      expect(getXpandWorkOrdersByBuildingIdSpy).toHaveBeenCalledWith(
        buildingId,
        { limit: undefined, skip: undefined, sortAscending: undefined }
      )
    })

    it('should return 400 on invalid query params', async () => {
      const res = await request(app.callback()).get(
        `/work-orders/xpand/by-building-id/${buildingId}?limit=invalid`
      )

      expect(res.status).toBe(400)
    })

    it('should return 500 if error', async () => {
      const getXpandWorkOrdersByBuildingIdSpy = jest
        .spyOn(workOrderAdapter, 'getXpandWorkOrdersByBuildingId')
        .mockRejectedValue(new Error('error'))

      const res = await request(app.callback()).get(
        `/work-orders/xpand/by-building-id/${buildingId}`
      )

      expect(res.status).toBe(500)
      expect(res.body).toHaveProperty('error')
      expect(res.body.error).toBe('Internal server error')
      expect(getXpandWorkOrdersByBuildingIdSpy).toHaveBeenCalledWith(
        buildingId,
        { limit: undefined, skip: undefined, sortAscending: undefined }
      )
    })
  })

  describe('POST /work-orders/log-my-pages-message', () => {
    it('writes a my-pages dispatch row for the tenant', async () => {
      const logSpy = jest
        .spyOn(logWrites, 'logOutboundDispatch')
        .mockResolvedValue({ ok: true, data: { dispatchId: 'dispatch-1' } })

      const res = await request(app.callback())
        .post('/work-orders/log-my-pages-message')
        .send({
          workOrderCode: 'od-12345',
          contactCode: 'P123456',
          text: 'Vi har bokat in ett besök på tisdag.',
          triggeredByUser: 'Anna Handläggare',
        })

      expect(res.status).toBe(200)
      expect(logSpy).toHaveBeenCalledWith({
        channel: 'my-pages',
        fromAddress: 'Mimer',
        body: 'Vi har bokat in ett besök på tisdag.',
        messageType: 'work_order_tenant_my_pages',
        provider: 'odoo',
        triggeredByUser: 'Anna Handläggare',
        workOrderCode: 'od-12345',
        recipients: [
          {
            contactCode: 'P123456',
            toAddress: 'Mina sidor',
            status: 'delivered',
          },
        ],
      })
    })

    it('rejects a request missing contactCode or text', async () => {
      const logSpy = jest
        .spyOn(logWrites, 'logOutboundDispatch')
        .mockResolvedValue({ ok: true, data: { dispatchId: 'dispatch-1' } })
      // jest.spyOn re-wraps the same underlying mock across `it` blocks in
      // this file (no global clearMocks), so start from a clean call count
      // rather than one carried over from the previous test.
      logSpy.mockClear()

      const res = await request(app.callback())
        .post('/work-orders/log-my-pages-message')
        .send({ workOrderCode: 'od-12345' })

      expect(res.status).toBe(400)
      expect(logSpy).not.toHaveBeenCalled()
    })
  })

  describe('POST /work-orders/log-call', () => {
    const validBody = {
      workOrderCode: 'od-12345',
      contactCode: 'P123456',
      phoneNumber: '46701234567',
      triggeredByUser: 'Anna Handläggare',
    }

    it('writes a call dispatch row linked to the work order', async () => {
      // Arrange
      const logSpy = jest
        .spyOn(logWrites, 'logOutboundDispatch')
        .mockResolvedValue({ ok: true, data: { dispatchId: 'dispatch-1' } })

      // Act
      const res = await request(app.callback())
        .post('/work-orders/log-call')
        .send(validBody)

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content).toEqual({ dispatchId: 'dispatch-1' })
      expect(logSpy).toHaveBeenCalledWith({
        channel: 'call',
        fromAddress: 'Mimer',
        body: 'Telefonsamtal gällande ärende od-12345',
        messageType: 'work_order_tenant_call',
        provider: 'odoo',
        triggeredByUser: 'Anna Handläggare',
        workOrderCode: 'od-12345',
        recipients: [
          {
            contactCode: 'P123456',
            toAddress: '46701234567',
            status: 'delivered',
          },
        ],
      })
    })

    it('stores the given source as the dispatch provider', async () => {
      // Arrange
      const logSpy = jest
        .spyOn(logWrites, 'logOutboundDispatch')
        .mockResolvedValue({ ok: true, data: { dispatchId: 'dispatch-1' } })

      // Act
      await request(app.callback())
        .post('/work-orders/log-call')
        .send({ ...validBody, source: 'switchboard' })

      // Assert
      expect(logSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({ provider: 'switchboard' })
      )
    })

    it('responds with 400 and writes nothing if phoneNumber is missing', async () => {
      // Arrange
      const logSpy = jest
        .spyOn(logWrites, 'logOutboundDispatch')
        .mockResolvedValue({ ok: true, data: { dispatchId: 'dispatch-1' } })
      // No global clearMocks in this file: drop calls from earlier tests.
      logSpy.mockClear()

      // Act
      const res = await request(app.callback())
        .post('/work-orders/log-call')
        .send({ workOrderCode: 'od-12345', contactCode: 'P123456' })

      // Assert
      expect(res.status).toBe(400)
      expect(res.body.reason).toBe('Bad request: invalid phoneNumber')
      expect(logSpy).not.toHaveBeenCalled()
    })

    it('responds with the adapter status if the log write fails', async () => {
      // Arrange
      jest
        .spyOn(logWrites, 'logOutboundDispatch')
        .mockResolvedValue({ ok: false, err: 'error', statusCode: 500 })

      // Act
      const res = await request(app.callback())
        .post('/work-orders/log-call')
        .send(validBody)

      // Assert
      expect(res.status).toBe(500)
      expect(res.body.content).toBeUndefined()
    })
  })
})
