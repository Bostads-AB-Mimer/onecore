import axios from 'axios'
jest.mock('@onecore/utilities', () => {
  return {
    logger: {
      info: () => {
        return
      },
      error: () => {
        return
      },
    },
    loggedAxios: axios,
    axiosTypes: axios,
    // service-auth.ts compares response headers against these.
    SERVICE_AUTH_HEADER:
      jest.requireActual('@onecore/utilities').SERVICE_AUTH_HEADER,
    SERVICE_AUTH_REJECTED:
      jest.requireActual('@onecore/utilities').SERVICE_AUTH_REJECTED,
    isServiceAuthExemptPath:
      jest.requireActual('@onecore/utilities').isServiceAuthExemptPath,
    generateRouteMetadata: jest.fn(() => ({})),
    errorMessage: jest.requireActual('@onecore/utilities').errorMessage,
  }
})

import request from 'supertest'
import { inspect } from 'node:util'
import { AxiosError, AxiosHeaders } from 'axios'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'
import { MaintenanceUnitInfo } from '@onecore/types'
import { logger } from '@onecore/utilities'

import { routes } from '../index'
import * as propertyManagementAdapter from '../../../adapters/property-management-adapter'
import * as leasingAdapter from '../../../adapters/leasing-adapter'
import * as factory from '../../../../test/factories'

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(bodyParser())
app.use(router.routes())

describe('rental-property-service index', () => {
  describe('GET /rental-properties/:id/rooms-with-material-choices', () => {
    it('responds', async () => {
      const materialChoicesSpy = jest
        .spyOn(propertyManagementAdapter, 'getRoomsWithMaterialChoices')
        .mockResolvedValue({
          roomTypes: [
            {
              roomTypeId: 'BADRUM',
              name: 'BADRUM',
              materialOptionGroups: [Array],
            },
            { roomTypeId: 'KÖK', name: 'KÖK', materialOptionGroups: [Array] },
            {
              roomTypeId: 'RUM 1',
              name: 'RUM 1',
              materialOptionGroups: [Array],
            },
            {
              roomTypeId: 'VARDAGSRUM',
              name: 'VARDAGSRUM',
              materialOptionGroups: [Array],
            },
          ],
        })

      const res = await request(app.callback()).get(
        '/rental-properties/406-097-11-0201/rooms-with-material-choices'
      )

      expect(res.status).toBe(200)
      expect(materialChoicesSpy).toHaveBeenCalled()
      expect(res.body.content.roomTypes).toBeDefined()
    })
  })
  describe('GET /maintenance-units/by-rental-property-id/:rentalPropertyId/:type?', () => {
    const maintenanceUnitInfoMock: MaintenanceUnitInfo[] =
      factory.maintenanceUnitInfo
        .buildList(4)
        .map((maintenanceUnitInfo, index) => ({
          ...maintenanceUnitInfo,
          type: index % 2 === 0 ? 'Tvättstuga' : 'Miljöbod',
        }))

    it('should return all maintenance units', async () => {
      const getMaintenanceUnitsForRentalPropertySpy = jest
        .spyOn(
          propertyManagementAdapter,
          'getMaintenanceUnitsForRentalProperty'
        )
        .mockResolvedValue(maintenanceUnitInfoMock)

      const res = await request(app.callback()).get(
        '/maintenance-units/by-rental-property-id/705-022-04-0201'
      )
      expect(res.status).toBe(200)
      expect(res.body.content).toEqual(maintenanceUnitInfoMock)
      expect(getMaintenanceUnitsForRentalPropertySpy).toHaveBeenCalledWith(
        '705-022-04-0201'
      )
    })

    it('should return maintenance units by type', async () => {
      const getMaintenanceUnitsForRentalPropertySpy = jest
        .spyOn(
          propertyManagementAdapter,
          'getMaintenanceUnitsForRentalProperty'
        )
        .mockResolvedValue(maintenanceUnitInfoMock)

      const res = await request(app.callback()).get(
        '/maintenance-units/by-rental-property-id/705-022-04-0201/Miljöbod'
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([
        maintenanceUnitInfoMock[1],
        maintenanceUnitInfoMock[3],
      ])
      expect(getMaintenanceUnitsForRentalPropertySpy).toHaveBeenCalledWith(
        '705-022-04-0201'
      )
    })
  })

  describe('GET /maintenance-units/by-contact-code/:contactCode', () => {
    const maintenanceUnitInfoMock: MaintenanceUnitInfo[] =
      factory.maintenanceUnitInfo
        .buildList(4)
        .map((maintenanceUnitInfo, index) => ({
          ...maintenanceUnitInfo,
          type: index % 2 === 0 ? 'Tvättstuga' : 'Miljöbod',
        }))
    const leaseMock = factory.lease.build()

    it('should return all maintenance units', async () => {
      const getLeasesForContactCodeSpy = jest
        .spyOn(leasingAdapter, 'getLeasesByContactCode')
        .mockResolvedValue([leaseMock])
      const getMaintenanceUnitsForRentalPropertySpy = jest
        .spyOn(
          propertyManagementAdapter,
          'getMaintenanceUnitsForRentalProperty'
        )
        .mockResolvedValue(maintenanceUnitInfoMock)

      const res = await request(app.callback()).get(
        '/maintenance-units/by-contact-code/P965339'
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual(maintenanceUnitInfoMock)
      expect(getLeasesForContactCodeSpy).toHaveBeenCalledWith('P965339', {
        status: ['current', 'upcoming'],
      })
      expect(getMaintenanceUnitsForRentalPropertySpy).toHaveBeenCalledWith(
        leaseMock.rentalPropertyId
      )
    })

    it('should return an empty list if there are no leases', async () => {
      const getLeasesForContactCodeSpy = jest
        .spyOn(leasingAdapter, 'getLeasesByContactCode')
        .mockResolvedValue([])

      const res = await request(app.callback()).get(
        '/maintenance-units/by-contact-code/P965339'
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([])
      expect(res.body.reason).toBe('No maintenance units found')
      expect(getLeasesForContactCodeSpy).toHaveBeenCalledWith('P965339', {
        status: ['current', 'upcoming'],
      })
    })
  })
  describe('GET /maintenance-units/by-contact-code/:contactCode when leasing fails', () => {
    it('returns 500 without printing the request headers', async () => {
      // Arrange
      const token = 'secret-service-token'
      const requestConfig = {
        headers: new AxiosHeaders({ Authorization: `Bearer ${token}` }),
      }
      const leasingError = new AxiosError(
        'Request failed with status code 503',
        'ERR_BAD_RESPONSE',
        requestConfig,
        undefined,
        {
          status: 503,
          statusText: 'Service Unavailable',
          data: {},
          headers: {},
          config: requestConfig,
        }
      )
      jest
        .spyOn(leasingAdapter, 'getLeasesByContactCode')
        .mockRejectedValue(leasingError)
      const consoleErrorSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined)
      const loggerErrorSpy = jest.spyOn(logger, 'error')

      // Act
      const res = await request(app.callback()).get(
        '/maintenance-units/by-contact-code/P965339'
      )

      // Assert
      expect(res.status).toBe(500)
      const printed = consoleErrorSpy.mock.calls
        .map((args) => inspect(args, { depth: 10 }))
        .join('\n')
      expect(printed).not.toContain(token)
      expect(loggerErrorSpy).toHaveBeenCalledWith(
        { status: 503, error: 'Request failed with status code 503' },
        expect.any(String)
      )
      const logged = loggerErrorSpy.mock.calls
        .map((args) => inspect(args, { depth: 10 }))
        .join('\n')
      expect(logged).not.toContain(token)
      consoleErrorSpy.mockRestore()
    })
  })
})
