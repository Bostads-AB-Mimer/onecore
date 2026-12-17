import request from 'supertest'
import KoaRouter from '@koa/router'
import Koa from 'koa'
import bodyParser from 'koa-bodyparser'
import { logger } from '@onecore/utilities'
import * as odooAdapter from '../adapters/odoo-adapter'
import * as xpandAdapter from '../adapters/xpand-adapter'
import { routes } from '../index'
import * as factory from './factories'

jest.mock('@onecore/utilities', () => {
  const { errorName, errorMessage, redactedMessage } =
    jest.requireActual('@onecore/utilities')
  return {
    errorName,
    errorMessage,
    redactedMessage,
    logger: {
      info: () => {
        return
      },
      error: () => {
        return
      },
    },
    generateRouteMetadata: jest.fn(() => ({})),
    makeSuccessResponseBody: <T>(data: T, metadata: object) => ({
      content: data,
      ...metadata,
    }),
  }
})

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(bodyParser())
app.use(router.routes())

describe('work-order-service index', () => {
  describe('GET /workOrders/rentalId/{rentalId}', () => {
    it.each([
      ['Lägenhet', '306-001-01-0101'],
      ['Lokal', '705-022-99-0002'],
      ['Bilplats', '216-704-00-0017'],
    ])(
      'should return work orders for a %s rental id',
      async (_kind, rentalId) => {
        const workOrderMock = factory.workOrder.buildList(2)
        const getWorkOrdersSpy = jest
          .spyOn(odooAdapter, 'getWorkOrdersByRentalId')
          .mockResolvedValue(workOrderMock)

        const res = await request(app.callback()).get(
          `/workOrders/rentalId/${rentalId}`
        )

        expect(res.status).toBe(200)
        expect(getWorkOrdersSpy).toHaveBeenCalledWith(rentalId)
        expect(JSON.stringify(res.body.content.workOrders)).toEqual(
          JSON.stringify(workOrderMock)
        )
      }
    )

    it('should return 500 if there is an error', async () => {
      jest
        .spyOn(odooAdapter, 'getWorkOrdersByRentalId')
        .mockRejectedValue(new Error('Internal server error'))

      const res = await request(app.callback()).get(
        '/workOrders/rentalId/306-001-01-0101'
      )

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('Internal server error')
    })
  })

  describe('GET /workOrders/residenceId/{residenceId} (deprecated alias)', () => {
    const residenceId = '123-123-123'
    const workOrderMock = factory.workOrder.buildList(4, {
      RentalObjectCode: residenceId,
    })

    it('should return work orders through the rental id lookup', async () => {
      const getWorkOrdersSpy = jest
        .spyOn(odooAdapter, 'getWorkOrdersByRentalId')
        .mockResolvedValue(workOrderMock)

      const res = await request(app.callback()).get(
        `/workOrders/residenceId/${residenceId}`
      )

      expect(res.status).toBe(200)
      expect(getWorkOrdersSpy).toHaveBeenCalledWith(residenceId)
      expect(JSON.stringify(res.body.content.workOrders)).toEqual(
        JSON.stringify(workOrderMock)
      )
    })

    it('should return 500 if there is an error', async () => {
      jest
        .spyOn(odooAdapter, 'getWorkOrdersByRentalId')
        .mockRejectedValue(new Error('Internal server error'))

      const res = await request(app.callback()).get(
        `/workOrders/residenceId/${residenceId}`
      )

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('Internal server error')
    })
  })

  describe('GET /workOrders/xpand/residenceId/{residenceId}', () => {
    const residenceId = '123-123-123'
    const xpandWorkOrdersMock = factory.xpandWorkOrder.buildList(4, {
      RentalObjectCode: residenceId,
    })

    it('should return work orders for the given residence id', async () => {
      jest
        .spyOn(xpandAdapter, 'getWorkOrdersByResidenceId')
        .mockResolvedValue({ ok: true, data: xpandWorkOrdersMock })

      const res = await request(app.callback()).get(
        `/workOrders/xpand/residenceId/${residenceId}`
      )

      expect(res.status).toBe(200)
      expect(JSON.stringify(res.body.content.workOrders)).toEqual(
        JSON.stringify(xpandWorkOrdersMock)
      )
    })

    it('should return 400 on invalid query parameters', async () => {
      const res = await request(app.callback()).get(
        `/workOrders/xpand/residenceId/${residenceId}?skip=tjena`
      )

      expect(res.status).toBe(400)
    })

    it('should return 500 if there is an error', async () => {
      jest
        .spyOn(xpandAdapter, 'getWorkOrdersByResidenceId')
        .mockResolvedValue({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        `/workOrders/xpand/residenceId/${residenceId}`
      )

      expect(res.status).toBe(500)
      expect(res.body.error).toBe(
        'Failed to fetch work orders from Xpand: unknown'
      )
    })
  })

  describe('GET /workOrders/xpand/{code}', () => {
    const workOrderCode = '25-000050'
    const xpandWorkOrderDetailsMock = factory.xpandWorkOrderDetails.build({
      Code: workOrderCode,
    })

    it('should return a work order', async () => {
      jest
        .spyOn(xpandAdapter, 'getWorkOrderDetails')
        .mockResolvedValue({ ok: true, data: xpandWorkOrderDetailsMock })

      const res = await request(app.callback()).get(
        `/workOrders/xpand/${workOrderCode}`
      )

      expect(res.status).toBe(200)
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(xpandWorkOrderDetailsMock)
      )
    })

    it('should return 404 if work order is not found', async () => {
      jest
        .spyOn(xpandAdapter, 'getWorkOrderDetails')
        .mockResolvedValue({ ok: false, err: 'not-found' })

      const res = await request(app.callback()).get(
        `/workOrders/xpand/${workOrderCode}`
      )

      expect(res.status).toBe(404)
    })

    it('should return 500 if there is an error', async () => {
      jest
        .spyOn(xpandAdapter, 'getWorkOrderDetails')
        .mockResolvedValue({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        `/workOrders/xpand/${workOrderCode}`
      )

      expect(res.status).toBe(500)
      expect(res.body.error).toBe(
        'Failed to fetch work order from Xpand: unknown'
      )
    })
  })

  describe('GET /workOrders/contactCode/{contactCode}', () => {
    const contactCode = 'P174958'
    const workOrderMock = factory.workOrder.buildList(4, {
      ContactCode: contactCode,
    })

    beforeEach(() => {
      jest
        .spyOn(odooAdapter, 'getWorkOrdersByContactCode')
        .mockResolvedValue(workOrderMock)
    })

    it('should return work orders for the given contact code', async () => {
      const res = await request(app.callback()).get(
        `/workOrders/contactCode/${contactCode}`
      )

      expect(res.status).toBe(200)
      expect(JSON.stringify(res.body.content.workOrders)).toEqual(
        JSON.stringify(workOrderMock)
      )
    })

    it('should return 500 if there is an error', async () => {
      jest
        .spyOn(odooAdapter, 'getWorkOrdersByContactCode')
        .mockRejectedValue(new Error('Internal server error'))

      const res = await request(app.callback()).get(
        `/workOrders/contactCode/${contactCode}`
      )

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('Internal server error')
    })
  })

  describe('GET /workOrders/xpand/contactCode/{contactCode}', () => {
    const contactCode = 'P174958'
    const xpandWorkOrdersMock = factory.xpandWorkOrder.buildList(4, {
      ContactCode: contactCode,
    })

    it('should return work orders for the given contact code', async () => {
      jest
        .spyOn(xpandAdapter, 'getWorkOrdersByContactCode')
        .mockResolvedValue({ ok: true, data: xpandWorkOrdersMock })

      const res = await request(app.callback()).get(
        `/workOrders/xpand/contactCode/${contactCode}`
      )

      expect(res.status).toBe(200)
      expect(JSON.stringify(res.body.content.workOrders)).toEqual(
        JSON.stringify(xpandWorkOrdersMock)
      )
    })

    it('should return 400 on invalid query parameters', async () => {
      const res = await request(app.callback()).get(
        `/workOrders/xpand/contactCode/${contactCode}?skip=invalid`
      )

      expect(res.status).toBe(400)
    })

    it('should return 500 if there is an error', async () => {
      jest
        .spyOn(xpandAdapter, 'getWorkOrdersByContactCode')
        .mockResolvedValue({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        `/workOrders/xpand/contactCode/${contactCode}`
      )

      expect(res.status).toBe(500)
      expect(res.body.error).toBe(
        'Failed to fetch work orders from Xpand: unknown'
      )
    })
  })

  describe('POST /workOrders', () => {
    const CreateWorkOrderMock = factory.CreateWorkOrder.build()

    beforeEach(() => {
      jest
        .spyOn(odooAdapter, 'createWorkOrder')
        .mockResolvedValue({ ok: true, data: 1 })
    })

    it('should create a new work order and return the new work order ID', async () => {
      const res = await request(app.callback())
        .post('/workOrders')
        .send(CreateWorkOrderMock)

      expect(res.status).toBe(200)
      expect(res.body.content.newWorkOrderId).toBe(1)
    })

    it('should return 500 if there is an error', async () => {
      jest
        .spyOn(odooAdapter, 'createWorkOrder')
        .mockRejectedValue(new Error('Internal server error'))

      const res = await request(app.callback())
        .post('/workOrders')
        .send(CreateWorkOrderMock)

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('Internal server error')
    })

    // The body schema is a plain z.object, which strips keys it doesn't
    // know — without the field in the row schema the picked components
    // would silently never reach Odoo.
    it('passes the component ids of a row through to the adapter', async () => {
      // Arrange
      const createSpy = jest
        .spyOn(odooAdapter, 'createWorkOrder')
        .mockResolvedValue({ ok: true, data: 1 })
      createSpy.mockClear()
      const body = {
        ...CreateWorkOrderMock,
        details: {
          ...CreateWorkOrderMock.details,
          Rows: [
            { ...CreateWorkOrderMock.details.Rows[0], ComponentIds: ['c1'] },
          ],
        },
      }

      // Act
      const res = await request(app.callback()).post('/workOrders').send(body)

      // Assert
      expect(res.status).toBe(200)
      expect(createSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.objectContaining({
          Rows: [expect.objectContaining({ ComponentIds: ['c1'] })],
        })
      )
    })

    it('accepts a row whose ComponentIds is null', async () => {
      // Arrange
      const createSpy = jest
        .spyOn(odooAdapter, 'createWorkOrder')
        .mockResolvedValue({ ok: true, data: 1 })
      createSpy.mockClear()
      const body = {
        ...CreateWorkOrderMock,
        details: {
          ...CreateWorkOrderMock.details,
          Rows: [
            { ...CreateWorkOrderMock.details.Rows[0], ComponentIds: null },
          ],
        },
      }

      // Act
      const res = await request(app.callback()).post('/workOrders').send(body)

      // Assert
      expect(res.status).toBe(200)
      expect(createSpy).toHaveBeenCalledTimes(1)
    })
  })

  describe('POST /workOrders/:workOrderId/update', () => {
    const workOrderId = 13
    const message = 'test'
    const addMessageToWorkOrderSpy = jest
      .spyOn(odooAdapter, 'addMessageToWorkOrder')
      .mockResolvedValue(Promise.resolve(workOrderId))

    beforeEach(() => {
      addMessageToWorkOrderSpy.mockClear()
    })

    it('should update work order', async () => {
      const res = await request(app.callback())
        .post(`/api/workOrders/${workOrderId}/update`)
        .send({ message })

      expect(res.status).toBe(200)
      expect(res.body.message).toBeDefined()
      expect(addMessageToWorkOrderSpy).toHaveBeenCalledWith(
        workOrderId,
        message
      )
    })

    it('should return 400 if message body is missing', async () => {
      const res = await request(app.callback())
        .post(`/api/workOrders/${workOrderId}/update`)
        .send({})

      expect(res.status).toBe(400)
      expect(res.body.reason).toBe('Message is missing from the request body')
      expect(addMessageToWorkOrderSpy).not.toHaveBeenCalled()
    })
  })

  describe('POST /workOrders/:workOrderId/close', () => {
    const workOrderId = 13

    it('responds 200 with the message in content when Odoo closes it', async () => {
      const closeWorkOrderSpy = jest
        .spyOn(odooAdapter, 'closeWorkOrder')
        .mockResolvedValue({ ok: true, data: undefined })

      const res = await request(app.callback()).post(
        `/api/workOrders/${workOrderId}/close`
      )

      expect(res.status).toBe(200)
      expect(res.body.content.message).toBe(
        'Work order with ID 13 updated successfully'
      )
      expect(closeWorkOrderSpy).toHaveBeenCalledWith(workOrderId)
    })

    it('responds 409 refused with the reason when Odoo refuses', async () => {
      jest.spyOn(odooAdapter, 'closeWorkOrder').mockResolvedValue({
        ok: false,
        err: { code: 'refused', reason: 'Vägrad' },
      })

      const res = await request(app.callback()).post(
        `/api/workOrders/${workOrderId}/close`
      )

      expect(res.status).toBe(409)
      expect(res.body.error).toBe('refused')
      expect(res.body.reason).toBe('Vägrad')
    })

    it('responds 500 odoo-error without a reason when Odoo fails', async () => {
      jest
        .spyOn(odooAdapter, 'closeWorkOrder')
        .mockResolvedValue({ ok: false, err: { code: 'odoo-error' } })

      const res = await request(app.callback()).post(
        `/api/workOrders/${workOrderId}/close`
      )

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('odoo-error')
      expect(res.body.reason).toBeUndefined()
    })
  })

  describe('POST /workOrders/fromInspection', () => {
    const group = {
      maintenanceTeamId: 1,
      maintenanceTeamName: 'Snickare',
      descriptionHtml: 'A',
    }

    // The body schema is a plain z.object, which strips keys it doesn't
    // know — without the field in the shared group schema the components
    // would silently never reach Odoo.
    it('passes the components and their notes through to the adapter', async () => {
      const createSpy = jest
        .spyOn(odooAdapter, 'createInspectionWorkOrders')
        .mockResolvedValue({
          ok: true,
          data: [{ maintenanceTeamId: 1, ok: true, workOrderId: 100 }],
        })

      const res = await request(app.callback())
        .post('/api/workOrders/fromInspection')
        .send({
          rentalProperty: factory.rentalProperty.build(),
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
        expect.anything(),
        [
          expect.objectContaining({
            components: [{ id: 'comp-a', note: 'N' }, { id: 'comp-b' }],
          }),
        ],
        'INSP-1'
      )
    })

    it('accepts groups without component ids', async () => {
      const createSpy = jest
        .spyOn(odooAdapter, 'createInspectionWorkOrders')
        .mockResolvedValue({
          ok: true,
          data: [{ maintenanceTeamId: 1, ok: true, workOrderId: 100 }],
        })

      const res = await request(app.callback())
        .post('/api/workOrders/fromInspection')
        .send({
          rentalProperty: factory.rentalProperty.build(),
          groups: [group],
        })

      expect(res.status).toBe(200)
      expect(createSpy).toHaveBeenCalledWith(
        expect.anything(),
        [group],
        undefined
      )
    })
  })

  describe('POST /workOrders/:workOrderId/close-request', () => {
    const workOrderId = 13
    let requestCloseSpy: jest.SpyInstance

    beforeEach(() => {
      requestCloseSpy = jest
        .spyOn(odooAdapter, 'requestCloseWorkOrder')
        .mockResolvedValue(undefined)
      requestCloseSpy.mockClear()
    })

    it('forwards a close request without a reason', async () => {
      const res = await request(app.callback()).post(
        `/api/workOrders/${workOrderId}/close-request`
      )

      expect(res.status).toBe(200)
      expect(res.body.message).toBeDefined()
      expect(requestCloseSpy).toHaveBeenCalledWith(workOrderId, undefined)
    })

    it('forwards the reason the tenant gave', async () => {
      const res = await request(app.callback())
        .post(`/api/workOrders/${workOrderId}/close-request`)
        .send({ reason: 'Felet har försvunnit' })

      expect(res.status).toBe(200)
      expect(requestCloseSpy).toHaveBeenCalledWith(
        workOrderId,
        'Felet har försvunnit'
      )
    })

    it('returns 409 with the reason when Odoo refuses the request', async () => {
      requestCloseSpy.mockRejectedValue(
        new odooAdapter.CloseRequestConflictError('already_pending')
      )

      const res = await request(app.callback()).post(
        `/api/workOrders/${workOrderId}/close-request`
      )

      expect(res.status).toBe(409)
      expect(res.body).toMatchObject({
        error: 'close-request-conflict',
        reason: 'already_pending',
      })
    })

    it('returns 500 when the request fails for any other reason', async () => {
      requestCloseSpy.mockRejectedValue(new Error('Odoo unreachable'))

      const res = await request(app.callback()).post(
        `/api/workOrders/${workOrderId}/close-request`
      )

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('Odoo unreachable')
    })

    it('returns 400 when the reason is not a string', async () => {
      const res = await request(app.callback())
        .post(`/api/workOrders/${workOrderId}/close-request`)
        .send({ reason: 42 })

      expect(res.status).toBe(400)
      expect(requestCloseSpy).not.toHaveBeenCalled()
    })
  })

  describe('GET /workOrders/propertyId/{propertyId}', () => {
    const propertyId = '123-456'
    const workOrderMock = factory.workOrder.buildList(4)

    beforeEach(() => {
      jest
        .spyOn(odooAdapter, 'getWorkOrdersByPropertyId')
        .mockResolvedValue(workOrderMock)
    })

    it('should return work orders for the given property id', async () => {
      const res = await request(app.callback()).get(
        `/workOrders/propertyId/${propertyId}`
      )

      expect(res.status).toBe(200)
      expect(JSON.stringify(res.body.content.workOrders)).toEqual(
        JSON.stringify(workOrderMock)
      )
    })

    it('should return 500 if there is an error', async () => {
      jest
        .spyOn(odooAdapter, 'getWorkOrdersByPropertyId')
        .mockRejectedValue(new Error('Internal server error'))

      const res = await request(app.callback()).get(
        `/workOrders/propertyId/${propertyId}`
      )

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('Internal server error')
    })
  })

  describe('GET /workOrders/xpand/propertyId/{propertyId}', () => {
    const propertyId = '123-456'
    const xpandWorkOrdersMock = factory.xpandWorkOrder.buildList(4)

    it('should return work orders for the given property id', async () => {
      jest
        .spyOn(xpandAdapter, 'getWorkOrdersByPropertyId')
        .mockResolvedValue({ ok: true, data: xpandWorkOrdersMock })

      const res = await request(app.callback()).get(
        `/workOrders/xpand/propertyId/${propertyId}`
      )

      expect(res.status).toBe(200)
      expect(JSON.stringify(res.body.content.workOrders)).toEqual(
        JSON.stringify(xpandWorkOrdersMock)
      )
    })

    it('should return 400 on invalid query parameters', async () => {
      const res = await request(app.callback()).get(
        `/workOrders/xpand/propertyId/${propertyId}?skip=invalid`
      )

      expect(res.status).toBe(400)
    })

    it('should return 500 if there is an error', async () => {
      jest
        .spyOn(xpandAdapter, 'getWorkOrdersByPropertyId')
        .mockResolvedValue({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        `/workOrders/xpand/propertyId/${propertyId}`
      )

      expect(res.status).toBe(500)
      expect(res.body.error).toBe(
        'Failed to fetch work orders from Xpand: unknown'
      )
    })
  })

  describe('GET /workOrders/buildingId/{buildingId}', () => {
    const buildingId = '789-012'
    const workOrderMock = factory.workOrder.buildList(4)

    beforeEach(() => {
      jest
        .spyOn(odooAdapter, 'getWorkOrdersByBuildingId')
        .mockResolvedValue(workOrderMock)
    })

    it('should return work orders for the given building id', async () => {
      const res = await request(app.callback()).get(
        `/workOrders/buildingId/${buildingId}`
      )

      expect(res.status).toBe(200)
      expect(JSON.stringify(res.body.content.workOrders)).toEqual(
        JSON.stringify(workOrderMock)
      )
    })

    it('should return 500 if there is an error', async () => {
      jest
        .spyOn(odooAdapter, 'getWorkOrdersByBuildingId')
        .mockRejectedValue(new Error('Internal server error'))

      const res = await request(app.callback()).get(
        `/workOrders/buildingId/${buildingId}`
      )

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('Internal server error')
    })
  })

  describe('GET /workOrders/maintenanceUnitCode/{maintenanceUnitCode}', () => {
    const maintenanceUnitCode = 'UNIT-123'
    const workOrderMock = factory.workOrder.buildList(4)

    beforeEach(() => {
      jest
        .spyOn(odooAdapter, 'getWorkOrdersByMaintenanceUnitCode')
        .mockResolvedValue(workOrderMock)
    })

    it('should return work orders for the given maintenance unit code', async () => {
      const res = await request(app.callback()).get(
        `/workOrders/maintenanceUnitCode/${maintenanceUnitCode}`
      )

      expect(res.status).toBe(200)
      expect(JSON.stringify(res.body.content.workOrders)).toEqual(
        JSON.stringify(workOrderMock)
      )
    })

    it('should return 500 if there is an error', async () => {
      jest
        .spyOn(odooAdapter, 'getWorkOrdersByMaintenanceUnitCode')
        .mockRejectedValue(new Error('Internal server error'))

      const res = await request(app.callback()).get(
        `/workOrders/maintenanceUnitCode/${maintenanceUnitCode}`
      )

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('Internal server error')
    })
  })

  describe('GET /workOrders/xpand/buildingId/{buildingId}', () => {
    const buildingId = '789-012'
    const xpandWorkOrdersMock = factory.xpandWorkOrder.buildList(4)

    it('should return work orders for the given building id', async () => {
      jest
        .spyOn(xpandAdapter, 'getWorkOrdersByBuildingId')
        .mockResolvedValue({ ok: true, data: xpandWorkOrdersMock })

      const res = await request(app.callback()).get(
        `/workOrders/xpand/buildingId/${buildingId}`
      )

      expect(res.status).toBe(200)
      expect(JSON.stringify(res.body.content.workOrders)).toEqual(
        JSON.stringify(xpandWorkOrdersMock)
      )
    })

    it('should return 400 on invalid query parameters', async () => {
      const res = await request(app.callback()).get(
        `/workOrders/xpand/buildingId/${buildingId}?limit=invalid`
      )

      expect(res.status).toBe(400)
    })

    it('should return 500 if there is an error', async () => {
      jest
        .spyOn(xpandAdapter, 'getWorkOrdersByBuildingId')
        .mockResolvedValue({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        `/workOrders/xpand/buildingId/${buildingId}`
      )

      expect(res.status).toBe(500)
      expect(res.body.error).toBe(
        'Failed to fetch work orders from Xpand: unknown'
      )
    })
  })

  describe('GET /workOrders/xpand/maintenanceUnitCode/{maintenanceUnitCode}', () => {
    const maintenanceUnitCode = 'UNIT-123'
    const xpandWorkOrdersMock = factory.xpandWorkOrder.buildList(4)

    it('should return work orders for the given maintenance unit code', async () => {
      jest
        .spyOn(xpandAdapter, 'getWorkOrdersByMaintenanceUnitCode')
        .mockResolvedValue({ ok: true, data: xpandWorkOrdersMock })

      const res = await request(app.callback()).get(
        `/workOrders/xpand/maintenanceUnitCode/${maintenanceUnitCode}`
      )

      expect(res.status).toBe(200)
      expect(JSON.stringify(res.body.content.workOrders)).toEqual(
        JSON.stringify(xpandWorkOrdersMock)
      )
    })

    it('should return 400 on invalid query parameters', async () => {
      const res = await request(app.callback()).get(
        `/workOrders/xpand/maintenanceUnitCode/${maintenanceUnitCode}?skip=invalid`
      )

      expect(res.status).toBe(400)
    })

    it('should return 500 if there is an error', async () => {
      jest
        .spyOn(xpandAdapter, 'getWorkOrdersByMaintenanceUnitCode')
        .mockResolvedValue({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        `/workOrders/xpand/maintenanceUnitCode/${maintenanceUnitCode}`
      )

      expect(res.status).toBe(500)
      expect(res.body.error).toBe(
        'Failed to fetch work orders from Xpand: unknown'
      )
    })
  })

  describe('POST /contacts/:contactCode/sync', () => {
    it('responds with 200 on successful sync', async () => {
      const payload = factory.syncContactToWorkOrderPayload.build()

      jest.spyOn(odooAdapter, 'syncContact').mockResolvedValueOnce({
        ok: true,
        data: { updatedCount: 2, previous: [] },
      })

      const res = await request(app.callback())
        .post(`/contacts/${payload.contactCode}/sync`)
        .send(payload)

      expect(res.status).toBe(200)
    })

    it('responds with 500 when odoo sync fails', async () => {
      const payload = factory.syncContactToWorkOrderPayload.build()

      jest.spyOn(odooAdapter, 'syncContact').mockResolvedValueOnce({
        ok: false,
        err: 'could-not-update-contact',
      })

      const res = await request(app.callback())
        .post(`/contacts/${payload.contactCode}/sync`)
        .send(payload)

      expect(res.status).toBe(500)
      expect(res.body.error).toBe('Failed to sync contact to Odoo')
    })

    it('responds with 200 and skipped:true when no tenant found in Odoo', async () => {
      const payload = factory.syncContactToWorkOrderPayload.build()

      jest.spyOn(odooAdapter, 'syncContact').mockResolvedValueOnce({
        ok: true,
        data: null,
      })

      const res = await request(app.callback())
        .post(`/contacts/${payload.contactCode}/sync`)
        .send(payload)

      expect(res.status).toBe(200)
      expect(res.body.skipped).toBe(true)
    })

    it('responds with 200 and skipped:false when tenant is updated', async () => {
      const payload = factory.syncContactToWorkOrderPayload.build()

      jest.spyOn(odooAdapter, 'syncContact').mockResolvedValueOnce({
        ok: true,
        data: { updatedCount: 1, previous: [] },
      })

      const res = await request(app.callback())
        .post(`/contacts/${payload.contactCode}/sync`)
        .send(payload)

      expect(res.status).toBe(200)
      expect(res.body.skipped).toBe(false)
    })

    it('returns undo with the tenants old values', async () => {
      const payload = factory.syncContactToWorkOrderPayload.build()
      const previous = [
        {
          id: 1,
          fullName: 'Gammal, Namn',
          emailAddress: null,
          phoneNumber: null,
        },
      ]
      jest.spyOn(odooAdapter, 'syncContact').mockResolvedValueOnce({
        ok: true,
        data: { updatedCount: 1, previous },
      })

      const res = await request(app.callback())
        .post(`/contacts/${payload.contactCode}/sync`)
        .send(payload)

      expect(res.body.undo).toEqual({ tenants: previous })
      expect(res.body.content).toEqual({ updatedCount: 1 })
    })

    it('logs why the sync threw, without the contact values', async () => {
      const payload = factory.syncContactToWorkOrderPayload.build()
      jest
        .spyOn(odooAdapter, 'syncContact')
        .mockRejectedValueOnce(new Error(`Unexpected ${payload.fullName}`))
      const errorSpy = jest.spyOn(logger, 'error')

      const res = await request(app.callback())
        .post(`/contacts/${payload.contactCode}/sync`)
        .send(payload)

      expect(res.status).toBe(500)
      expect(errorSpy).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Unexpected [redacted]' }),
        'Error syncing contact to Odoo'
      )
    })

    it('responds with 400 when request body is invalid', async () => {
      const res = await request(app.callback())
        .post('/contacts/P12345/sync')
        .send({ invalid: true })

      expect(res.status).toBe(400)
      expect(res.body.error).toBe('Invalid request body')
    })
  })

  describe('POST /contacts/:contactCode/undo-sync', () => {
    const tenants = [
      {
        id: 1,
        fullName: 'Gammal, Namn',
        emailAddress: 'gammal@test.se',
        phoneNumber: null,
      },
    ]

    it('restores and answers 200', async () => {
      const restore = jest
        .spyOn(odooAdapter, 'restoreContact')
        .mockResolvedValueOnce({
          ok: true,
          data: { restored: [1], missing: [] },
        })

      const res = await request(app.callback())
        .post('/contacts/P1/undo-sync')
        .send({ tenants })

      expect(res.status).toBe(200)
      expect(restore).toHaveBeenCalledWith('P1', tenants)
      expect(res.body.content).toEqual({ restored: [1], missing: [] })
    })

    it('answers 400 for a tenant of another contact', async () => {
      jest
        .spyOn(odooAdapter, 'restoreContact')
        .mockResolvedValueOnce({ ok: false, err: 'foreign-tenant' })

      const res = await request(app.callback())
        .post('/contacts/P1/undo-sync')
        .send({ tenants })

      expect(res.status).toBe(400)
    })

    it('answers 400 for a bad body', async () => {
      const res = await request(app.callback())
        .post('/contacts/P1/undo-sync')
        .send({ tenants: [{ id: 'x' }] })

      expect(res.status).toBe(400)
    })

    it('answers 500 and logs no contact values when Odoo fails', async () => {
      jest
        .spyOn(odooAdapter, 'restoreContact')
        .mockResolvedValueOnce({ ok: false, err: 'could-not-restore-contact' })
      const errorSpy = jest.spyOn(logger, 'error')

      const res = await request(app.callback())
        .post('/contacts/P1/undo-sync')
        .send({ tenants })

      expect(res.status).toBe(500)
      expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(
        'gammal@test.se'
      )
      expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('Gammal, Namn')
    })
  })
})
