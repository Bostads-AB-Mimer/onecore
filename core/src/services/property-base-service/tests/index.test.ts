import { inspect } from 'node:util'
import { AxiosError, AxiosHeaders } from 'axios'
import { logger } from '@onecore/utilities'
import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'
import { z } from 'zod'

import { routes } from '../index'
import * as propertyBaseAdapter from '../../../adapters/property-base-adapter'
import * as leasingAdapter from '../../../adapters/leasing-adapter'

import * as factory from '../../../../test/factories'
import {
  BuildingSchema,
  CompanySchema,
  PropertySchema,
  PropertyListItemSchema,
  ResidenceSchema,
  RoomSchema,
  StaircaseSchema,
  MaintenanceUnitSchema,
  ResidenceDetailsSchema,
  FacilityDetailsSchema,
  ResidenceSummarySchema,
  RentalBlockSchema,
  RentalIdsWithBlockResponseSchema,
} from '../schemas'
import { LeaseStatus } from '@onecore/types'

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(bodyParser())
app.use(router.routes())

beforeEach(jest.resetAllMocks)
describe('@onecore/property-service', () => {
  describe('GET /property/buildings', () => {
    it('returns 200 and a list of buildings', async () => {
      const buildingsMock = factory.building.buildList(3)
      const getBuildingsSpy = jest
        .spyOn(propertyBaseAdapter, 'getBuildings')
        .mockResolvedValueOnce({ ok: true, data: buildingsMock })

      const res = await request(app.callback()).get(
        '/property/buildings?propertyCode=001-001'
      )

      expect(res.status).toBe(200)
      expect(getBuildingsSpy).toHaveBeenCalledWith('001-001')
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(buildingsMock)
      )
      expect(() =>
        z.array(BuildingSchema).parse(res.body.content)
      ).not.toThrow()
    })

    it('returns 400 if property code is missing', async () => {
      const res = await request(app.callback()).get('/property/buildings')

      expect(res.status).toBe(400)
    })

    it('returns 500 if an error occurs', async () => {
      const getBuildingsSpy = jest
        .spyOn(propertyBaseAdapter, 'getBuildings')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        '/property/buildings?propertyCode=001-001'
      )

      expect(res.status).toBe(500)
      expect(getBuildingsSpy).toHaveBeenCalledWith('001-001')
    })
  })

  describe('GET /property/buildings/:id', () => {
    it('returns 200 and a building by id', async () => {
      const buildingMock = factory.building.build()
      const getBuildingSpy = jest
        .spyOn(propertyBaseAdapter, 'getBuildingById')
        .mockResolvedValueOnce({ ok: true, data: buildingMock })

      const res = await request(app.callback()).get(
        `/property/buildings/${buildingMock.id}`
      )

      expect(res.status).toBe(200)
      expect(getBuildingSpy).toHaveBeenCalledWith(buildingMock.id)
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(buildingMock)
      )
      expect(() => BuildingSchema.parse(res.body.content)).not.toThrow()
    })

    it('returns 404 if no building is found', async () => {
      const getBuildingSpy = jest
        .spyOn(propertyBaseAdapter, 'getBuildingById')
        .mockResolvedValueOnce({ ok: false, err: 'not-found' })

      const res = await request(app.callback()).get(
        '/property/buildings/building-id-123'
      )

      expect(res.status).toBe(404)
      expect(getBuildingSpy).toHaveBeenCalledWith('building-id-123')
    })

    it('returns 500 if an error occurs', async () => {
      const getBuildingSpy = jest
        .spyOn(propertyBaseAdapter, 'getBuildingById')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        '/property/buildings/building-id-123'
      )

      expect(res.status).toBe(500)
      expect(getBuildingSpy).toHaveBeenCalledWith('building-id-123')
    })
  })

  describe('GET /property/buildings/by-building-code/:buildingCode', () => {
    it('returns 200 and a building by code', async () => {
      const buildingMock = factory.building.build()
      const getBuildingSpy = jest
        .spyOn(propertyBaseAdapter, 'getBuildingByCode')
        .mockResolvedValueOnce({ ok: true, data: buildingMock })

      const res = await request(app.callback()).get(
        `/property/buildings/by-building-code/${buildingMock.code}`
      )

      expect(res.status).toBe(200)
      expect(getBuildingSpy).toHaveBeenCalledWith(buildingMock.code)
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(buildingMock)
      )
    })

    it('returns 404 if no building is found', async () => {
      const getBuildingSpy = jest
        .spyOn(propertyBaseAdapter, 'getBuildingByCode')
        .mockResolvedValueOnce({ ok: false, err: 'not-found' })

      const res = await request(app.callback()).get(
        '/property/buildings/by-building-code/123-456'
      )

      expect(res.status).toBe(404)
      expect(getBuildingSpy).toHaveBeenCalledWith('123-456')
    })

    it('returns 500 if an error occurs', async () => {
      const getBuildingSpy = jest
        .spyOn(propertyBaseAdapter, 'getBuildingByCode')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        '/property/buildings/by-building-code/123-456'
      )

      expect(res.status).toBe(500)
      expect(getBuildingSpy).toHaveBeenCalledWith('123-456')
    })
  })

  describe('GET /buildings/by-property-code/:propertyCode', () => {
    it('returns 200 and a list of buildings', async () => {
      const buildingsMock = factory.building.buildList(3)
      const getBuildingsSpy = jest
        .spyOn(propertyBaseAdapter, 'getBuildingsByPropertyCode')
        .mockResolvedValueOnce({ ok: true, data: buildingsMock })

      const res = await request(app.callback()).get(
        '/buildings/by-property-code/001-001'
      )

      expect(res.status).toBe(200)
      expect(getBuildingsSpy).toHaveBeenCalledWith('001-001')
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(buildingsMock)
      )
      expect(() =>
        z.array(BuildingSchema).parse(res.body.content)
      ).not.toThrow()
    })

    it('returns 500 if no buildings can be retrieved', async () => {
      const getBuildingsSpy = jest
        .spyOn(propertyBaseAdapter, 'getBuildingsByPropertyCode')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        '/buildings/by-property-code/001-001'
      )

      expect(res.status).toBe(500)
      expect(getBuildingsSpy).toHaveBeenCalledWith('001-001')
    })
  })

  describe('GET /companies', () => {
    it('returns 200 and a list of companies', async () => {
      const companiesMock = factory.company.buildList(3)
      const getCompaniesSpy = jest
        .spyOn(propertyBaseAdapter, 'getCompanies')
        .mockResolvedValueOnce({ ok: true, data: companiesMock })
      const res = await request(app.callback()).get('/property/companies')
      expect(res.status).toBe(200)
      expect(getCompaniesSpy).toHaveBeenCalled()
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(companiesMock)
      )
      expect(() => z.array(CompanySchema).parse(res.body.content)).not.toThrow()
    })
  })

  describe('GET /property/properties', () => {
    it('returns 200 and a list of properties', async () => {
      const propertiesMock = factory.property.buildList(3)
      const getPropertiesSpy = jest
        .spyOn(propertyBaseAdapter, 'getProperties')
        .mockResolvedValueOnce({ ok: true, data: propertiesMock })

      const res = await request(app.callback()).get(
        `/property/properties?companyCode=123`
      )

      expect(res.status).toBe(200)
      expect(getPropertiesSpy).toHaveBeenCalled()
      // Compared as objects: core parses the list, which reorders keys to the
      // schema's order, so a string comparison would fail on order alone.
      expect(res.body.content).toEqual(
        JSON.parse(JSON.stringify(propertiesMock))
      )
      expect(() =>
        z.array(PropertySchema).parse(res.body.content)
      ).not.toThrow()
    })

    it('returns 400 if company code is missing', async () => {
      const res = await request(app.callback()).get(`/property/properties`)

      expect(res.status).toBe(400)
    })

    it('passes includeAreas on and returns the areas', async () => {
      const propertiesMock = factory.property.buildList(1).map((p) => ({
        ...p,
        areas: {
          costCenter: {
            id: '33333333-3333-3333-3333-333333333333',
            code: '61140',
            name: 'Distrikt Väst',
          },
          kvvArea: {
            id: '11111111-1111-1111-1111-111111111111',
            code: '61141',
            name: 'SKÄLBY',
          },
          marketArea: { id: '_MARKETAREA1', code: 'MA1', name: 'Centrum' },
          cityDistrict: null,
        },
      }))
      const getPropertiesSpy = jest
        .spyOn(propertyBaseAdapter, 'getProperties')
        .mockResolvedValueOnce({ ok: true, data: propertiesMock })

      const res = await request(app.callback()).get(
        `/property/properties?companyCode=001&includeAreas=true`
      )

      expect(res.status).toBe(200)
      expect(getPropertiesSpy).toHaveBeenCalledWith('001', undefined, true)
      expect(res.body.content[0].areas).toEqual(propertiesMock[0].areas)
      expect(() =>
        z.array(PropertyListItemSchema).parse(res.body.content)
      ).not.toThrow()
    })

    it('returns 500 when an upstream property does not match the schema', async () => {
      // Arrange
      const broken = { ...factory.property.build(), code: undefined }
      jest
        .spyOn(propertyBaseAdapter, 'getProperties')
        // Cast: the adapter's type forbids the malformed row this test needs.
        .mockResolvedValueOnce({ ok: true, data: [broken] as never })

      // Act
      const res = await request(app.callback()).get(
        `/property/properties?companyCode=001`
      )

      // Assert
      expect(res.status).toBe(500)
    })

    it('returns 400 when companyCode is shorter than 3 characters', async () => {
      // Arrange
      const getPropertiesSpy = jest.spyOn(propertyBaseAdapter, 'getProperties')

      // Act
      const res = await request(app.callback()).get(
        `/property/properties?companyCode=01`
      )

      // Assert
      expect(res.status).toBe(400)
      expect(getPropertiesSpy).not.toHaveBeenCalled()
    })

    it('returns 400 if includeAreas is not true or false', async () => {
      const getPropertiesSpy = jest.spyOn(propertyBaseAdapter, 'getProperties')

      const res = await request(app.callback()).get(
        `/property/properties?companyCode=001&includeAreas=foo`
      )

      expect(res.status).toBe(400)
      expect(getPropertiesSpy).not.toHaveBeenCalled()
    })
  })

  describe('GET /property/properties/:propertyId', () => {
    it('returns 200 and a property', async () => {
      const propertyDetails = factory.propertyDetails.build()
      const getPropertyDetailsSpy = jest
        .spyOn(propertyBaseAdapter, 'getPropertyDetails')
        .mockResolvedValueOnce({ ok: true, data: propertyDetails })

      const res = await request(app.callback()).get(
        `/property/properties/${propertyDetails.id}`
      )

      expect(res.status).toBe(200)
      expect(getPropertyDetailsSpy).toHaveBeenCalledWith(propertyDetails.id)
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(propertyDetails)
      )
      expect(() => PropertySchema.parse(res.body.content)).not.toThrow()
    })

    it('returns 404 if no property is found', async () => {
      const getPropertyDetailsSpy = jest
        .spyOn(propertyBaseAdapter, 'getPropertyDetails')
        .mockResolvedValueOnce({ ok: false, err: 'not-found' })

      const res = await request(app.callback()).get(
        '/property/properties/1234567890'
      )

      expect(res.status).toBe(404)
      expect(getPropertyDetailsSpy).toHaveBeenCalled()
    })
  })

  describe('GET /property/properties/search', () => {
    it('returns 200 and a list of properties', async () => {
      const propertiesMock = factory.property.buildList(3)
      const getPropertiesSpy = jest
        .spyOn(propertyBaseAdapter, 'searchProperties')
        .mockResolvedValueOnce({ ok: true, data: propertiesMock })

      const res = await request(app.callback()).get(
        `/property/properties/search?q=KVARTER%201`
      )

      expect(res.status).toBe(200)
      expect(getPropertiesSpy).toHaveBeenCalled()
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(propertiesMock)
      )
      expect(() =>
        z.array(PropertySchema).parse(res.body.content)
      ).not.toThrow()
    })

    it('returns 400 if query parameter is missing', async () => {
      const res = await request(app.callback()).get(
        `/property/properties/search`
      )

      expect(res.status).toBe(400)
    })

    it('returns 500 if an error occurs', async () => {
      const getPropertiesSpy = jest
        .spyOn(propertyBaseAdapter, 'searchProperties')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        `/property/properties/search?q=KVARTER%201`
      )

      expect(res.status).toBe(500)
      expect(getPropertiesSpy).toHaveBeenCalled()
    })
  })

  describe('GET /property/residences', () => {
    it('returns 200 and a list of residences', async () => {
      const residences = factory.residence.buildList(3)
      const getResidencesSpy = jest
        .spyOn(propertyBaseAdapter, 'getResidences')
        .mockResolvedValueOnce({ ok: true, data: residences })
      const res = await request(app.callback()).get(
        `/property/residences?buildingCode=202-002`
      )

      expect(res.status).toBe(200)
      expect(getResidencesSpy).toHaveBeenCalled()
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(residences)
      )
      expect(() =>
        z.array(ResidenceSchema).parse(res.body.content)
      ).not.toThrow()
    })

    it('returns 400 if building code is missing', async () => {
      const res = await request(app.callback()).get(`/property/residences`)

      expect(res.status).toBe(400)
    })
  })

  describe('GET /property/residences/by-rental-id/:rentalId', () => {
    it('returns 200 and a residence', async () => {
      const residenceDetails = factory.residenceByRentalIdDetails.build()
      const getResidenceDetailsSpy = jest
        .spyOn(propertyBaseAdapter, 'getResidenceByRentalId')
        .mockResolvedValueOnce({ ok: true, data: residenceDetails })

      const res = await request(app.callback()).get(
        `/property/residences/by-rental-id/1234`
      )

      expect(res.status).toBe(200)
      expect(getResidenceDetailsSpy).toHaveBeenCalled()
      expect(() => ResidenceDetailsSchema.parse(res.body.content)).not.toThrow()
    })

    it('computes status from leases when rentalId exists', async () => {
      const residenceDetails = factory.residenceByRentalIdDetails.build({
        propertyObject: {
          energy: { energyClass: 1 },
          rentalId: 'rental-123',
          rentalInformation: null,
          rentalBlocks: [],
        },
      })
      jest
        .spyOn(propertyBaseAdapter, 'getResidenceByRentalId')
        .mockResolvedValueOnce({ ok: true, data: residenceDetails })
      jest
        .spyOn(leasingAdapter, 'getLeasesForPropertyId')
        .mockResolvedValueOnce([
          {
            leaseId: 'lease-1',
            rentalPropertyId: 'rental-123',
            status: LeaseStatus.Current,
          } as any,
        ])

      const res = await request(app.callback()).get(
        `/property/residences/by-rental-id/1234`
      )

      expect(res.status).toBe(200)
      expect(res.body.content.status).toBe('LEASED')
      expect(() => ResidenceDetailsSchema.parse(res.body.content)).not.toThrow()
    })

    it('returns 404 if no residence is found', async () => {
      const getResidenceDetailsSpy = jest
        .spyOn(propertyBaseAdapter, 'getResidenceByRentalId')
        .mockResolvedValueOnce({ ok: false, err: 'not-found' })

      const res = await request(app.callback()).get(
        `/property/residences/by-rental-id/1234`
      )

      expect(res.status).toBe(404)
      expect(getResidenceDetailsSpy).toHaveBeenCalled()
    })
  })

  describe('GET /property/residences/by-rental-id/:rentalId/media', () => {
    const path = '/property/residences/by-rental-id/705-025-01-0103/media'

    it('returns 200 and the media', async () => {
      const media = {
        images: ['https://pub.mimer.nu/bofaktablad/a_1.jpg'],
        imageLevel: 'shared' as const,
        energyDeclarationUrl: null,
      }
      jest
        .spyOn(propertyBaseAdapter, 'getResidenceMedia')
        .mockResolvedValueOnce({ ok: true, data: media })

      const res = await request(app.callback()).get(path)

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual(media)
    })

    it('returns 200 with empty content when nothing is published', async () => {
      const media = { images: [], imageLevel: null, energyDeclarationUrl: null }
      jest
        .spyOn(propertyBaseAdapter, 'getResidenceMedia')
        .mockResolvedValueOnce({ ok: true, data: media })

      const res = await request(app.callback()).get(path)

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual(media)
    })

    it.each([
      ['invalid-rental-id', 400],
      ['media-unavailable', 503],
      ['unknown', 500],
    ] as const)('maps %s to status %i', async (err, status) => {
      jest
        .spyOn(propertyBaseAdapter, 'getResidenceMedia')
        .mockResolvedValueOnce({ ok: false, err })

      const res = await request(app.callback()).get(path)

      expect(res.status).toBe(status)
      expect(res.body.reason).toBe(err)
    })
  })

  describe('GET /property/staircases', () => {
    it('returns 200 and a list of staircases', async () => {
      const staircasesMock = factory.staircase.buildList(3)
      const getStaircasesSpy = jest
        .spyOn(propertyBaseAdapter, 'getStaircases')
        .mockResolvedValueOnce({ ok: true, data: staircasesMock })

      const res = await request(app.callback()).get(
        '/property/staircases?buildingCode=002-002'
      )

      expect(res.status).toBe(200)
      expect(getStaircasesSpy).toHaveBeenCalled()
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(staircasesMock)
      )
      expect(() =>
        z.array(StaircaseSchema).parse(res.body.content)
      ).not.toThrow()
    })

    it('returns 400 if buildingCode query parameter is missing', async () => {
      const res = await request(app.callback()).get('/property/staircases')

      expect(res.status).toBe(400)
    })
  })

  describe('GET /property/rooms', () => {
    it('returns 400 if residenceId query parameter is missing', async () => {
      const res = await request(app.callback()).get('/property/rooms')

      expect(res.status).toBe(400)
    })

    it('returns 200 and a list of rooms', async () => {
      const roomsMock = factory.room.buildList(3)
      const getRoomsSpy = jest
        .spyOn(propertyBaseAdapter, 'getRooms')
        .mockResolvedValueOnce({ ok: true, data: roomsMock })

      const res = await request(app.callback()).get(
        '/property/rooms?rentalId=foo'
      )

      expect(res.status).toBe(200)
      expect(getRoomsSpy).toHaveBeenCalled()
      expect(() => z.array(RoomSchema).parse(res.body.content)).not.toThrow()
    })
  })

  describe('GET /property/maintenance-units/by-rental-id/:id', () => {
    it('returns 200 and a list of maintenance units for a rental property', async () => {
      const maintenanceUnitsMock =
        factory.propertyBaseMaintenanceUnit.buildList(3)

      const getMaintenanceUnitsSpy = jest
        .spyOn(propertyBaseAdapter, 'getMaintenanceUnitsForRentalProperty')
        .mockResolvedValueOnce({ ok: true, data: maintenanceUnitsMock })

      const res = await request(app.callback()).get(
        '/property/maintenance-units/by-rental-id/1234'
      )

      expect(res.status).toBe(200)
      expect(getMaintenanceUnitsSpy).toHaveBeenCalledWith('1234')
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(maintenanceUnitsMock)
      )
      expect(() =>
        z.array(MaintenanceUnitSchema).parse(res.body.content)
      ).not.toThrow()
    })

    it('returns 500 if no maintenance units can be retrieved', async () => {
      const getMaintenanceUnitsSpy = jest
        .spyOn(propertyBaseAdapter, 'getMaintenanceUnitsForRentalProperty')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        '/property/maintenance-units/by-rental-id/1234'
      )

      expect(res.status).toBe(500)
      expect(getMaintenanceUnitsSpy).toHaveBeenCalledWith('1234')
    })
  })

  describe('GET /property/maintenance-units/by-building-code/:buildingCode', () => {
    it('returns 200 and a list of maintenance units for a building', async () => {
      const maintenanceUnitsMock =
        factory.propertyBaseMaintenanceUnit.buildList(3)

      const getMaintenanceUnitsSpy = jest
        .spyOn(propertyBaseAdapter, 'getMaintenanceUnitsByBuildingCode')
        .mockResolvedValueOnce({ ok: true, data: maintenanceUnitsMock })

      const res = await request(app.callback()).get(
        '/maintenance-units/by-building-code/123-456'
      )

      expect(res.status).toBe(200)
      expect(getMaintenanceUnitsSpy).toHaveBeenCalledWith('123-456')
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(maintenanceUnitsMock)
      )
      expect(() =>
        z.array(MaintenanceUnitSchema).parse(res.body.content)
      ).not.toThrow()
    })

    it('returns 404 if building code is not found', async () => {
      const getMaintenanceUnitsSpy = jest
        .spyOn(propertyBaseAdapter, 'getMaintenanceUnitsByBuildingCode')
        .mockResolvedValueOnce({ ok: false, err: 'not-found' })

      const res = await request(app.callback()).get(
        '/maintenance-units/by-building-code/123-456'
      )

      expect(res.status).toBe(404)
      expect(getMaintenanceUnitsSpy).toHaveBeenCalledWith('123-456')
    })

    it('returns 500 if no maintenance units can be retrieved', async () => {
      const getMaintenanceUnitsSpy = jest
        .spyOn(propertyBaseAdapter, 'getMaintenanceUnitsByBuildingCode')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        '/maintenance-units/by-building-code/123-456'
      )

      expect(res.status).toBe(500)
      expect(getMaintenanceUnitsSpy).toHaveBeenCalledWith('123-456')
    })
  })

  describe('GET /property/facilities/by-rental-id/:rentalId', () => {
    it('returns 200 and a facility', async () => {
      const facilityMock = factory.facilityDetails.build()
      const getFacilitySpy = jest
        .spyOn(propertyBaseAdapter, 'getFacilityByRentalId')
        .mockResolvedValueOnce({ ok: true, data: facilityMock })

      const res = await request(app.callback()).get(
        '/property/facilities/by-rental-id/1234'
      )

      expect(res.status).toBe(200)
      expect(getFacilitySpy).toHaveBeenCalledWith('1234')
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(facilityMock)
      )
      expect(() => FacilityDetailsSchema.parse(res.body.content)).not.toThrow()
    })

    it('returns 404 if no facility is found', async () => {
      const getFacilitySpy = jest
        .spyOn(propertyBaseAdapter, 'getFacilityByRentalId')
        .mockResolvedValueOnce({ ok: false, err: 'not-found' })

      const res = await request(app.callback()).get(
        '/property/facilities/by-rental-id/1234'
      )

      expect(res.status).toBe(404)
      expect(getFacilitySpy).toHaveBeenCalledWith('1234')
    })

    it('returns 500 if an error occurs', async () => {
      const getFacilitySpy = jest
        .spyOn(propertyBaseAdapter, 'getFacilityByRentalId')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        '/property/facilities/by-rental-id/1234'
      )

      expect(res.status).toBe(500)
      expect(getFacilitySpy).toHaveBeenCalledWith('1234')
    })
  })

  describe('GET /property/maintenance-units/by-property-code/:code', () => {
    it('returns 200 and a list of maintenance units for a property', async () => {
      const maintenanceUnitsMock =
        factory.propertyBaseMaintenanceUnit.buildList(3)

      const getMaintenanceUnitsSpy = jest
        .spyOn(propertyBaseAdapter, 'getMaintenanceUnitsByPropertyCode')
        .mockResolvedValueOnce({ ok: true, data: maintenanceUnitsMock })

      const res = await request(app.callback()).get(
        '/property/maintenance-units/by-property-code/1234'
      )

      expect(res.status).toBe(200)
      expect(getMaintenanceUnitsSpy).toHaveBeenCalledWith('1234')
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(maintenanceUnitsMock)
      )
      expect(() =>
        z.array(MaintenanceUnitSchema).parse(res.body.content)
      ).not.toThrow()
    })

    it('returns 500 if no maintenance units can be retrieved', async () => {
      const getMaintenanceUnitsSpy = jest
        .spyOn(propertyBaseAdapter, 'getMaintenanceUnitsByPropertyCode')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        '/property/maintenance-units/by-property-code/1234'
      )

      expect(res.status).toBe(500)
      expect(getMaintenanceUnitsSpy).toHaveBeenCalledWith('1234')
    })
  })

  describe('GET /maintenance-units/search', () => {
    it('returns 200 and a list of maintenance units', async () => {
      const maintenanceUnitsMock =
        factory.propertyBaseMaintenanceUnit.buildList(3)

      const searchMaintenanceUnitsSpy = jest
        .spyOn(propertyBaseAdapter, 'searchMaintenanceUnits')
        .mockResolvedValueOnce({ ok: true, data: maintenanceUnitsMock })

      const res = await request(app.callback()).get(
        '/maintenance-units/search?q=705'
      )

      expect(res.status).toBe(200)
      expect(searchMaintenanceUnitsSpy).toHaveBeenCalledWith('705')
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(maintenanceUnitsMock)
      )
      expect(() =>
        z.array(MaintenanceUnitSchema).parse(res.body.content)
      ).not.toThrow()
    })

    it('returns 400 if query parameter is missing', async () => {
      const res = await request(app.callback()).get('/maintenance-units/search')

      expect(res.status).toBe(400)
    })

    it('returns 500 if an error occurs', async () => {
      const searchMaintenanceUnitsSpy = jest
        .spyOn(propertyBaseAdapter, 'searchMaintenanceUnits')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        '/maintenance-units/search?q=705'
      )

      expect(res.status).toBe(500)
      expect(searchMaintenanceUnitsSpy).toHaveBeenCalledWith('705')
    })
  })

  describe('GET /maintenance-units/by-code/:code', () => {
    it('returns 200 and a maintenance unit', async () => {
      const maintenanceUnitMock = factory.propertyBaseMaintenanceUnit.build()

      const getMaintenanceUnitByCodeSpy = jest
        .spyOn(propertyBaseAdapter, 'getMaintenanceUnitByCode')
        .mockResolvedValueOnce({ ok: true, data: maintenanceUnitMock })

      const res = await request(app.callback()).get(
        `/maintenance-units/by-code/${maintenanceUnitMock.code}`
      )

      expect(res.status).toBe(200)
      expect(getMaintenanceUnitByCodeSpy).toHaveBeenCalledWith(
        maintenanceUnitMock.code
      )
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(maintenanceUnitMock)
      )
      expect(() => MaintenanceUnitSchema.parse(res.body.content)).not.toThrow()
    })

    it('returns 404 if maintenance unit is not found', async () => {
      const getMaintenanceUnitByCodeSpy = jest
        .spyOn(propertyBaseAdapter, 'getMaintenanceUnitByCode')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        '/maintenance-units/by-code/NONEXISTENT'
      )

      expect(res.status).toBe(404)
      expect(getMaintenanceUnitByCodeSpy).toHaveBeenCalledWith('NONEXISTENT')
    })
  })

  describe('GET /property/residences/summary/by-building-code/:buildingCode', () => {
    it('returns 200 and a list of residence summaries', async () => {
      const residenceSummariesMock = factory.residenceSummary.buildList(3)
      const getResidenceSummariesSpy = jest
        .spyOn(propertyBaseAdapter, 'getResidenceSummariesByBuildingCode')
        .mockResolvedValueOnce({ ok: true, data: residenceSummariesMock })

      const res = await request(app.callback()).get(
        '/property/residences/summary/by-building-code/202-002'
      )

      expect(res.status).toBe(200)
      expect(getResidenceSummariesSpy).toHaveBeenCalledWith(
        '202-002',
        undefined
      )
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(residenceSummariesMock)
      )
      expect(() =>
        z.array(ResidenceSummarySchema).parse(res.body.content)
      ).not.toThrow()
    })

    it('returns 200 and a list of residence summaries filtered by staircase code', async () => {
      const residenceSummariesMock = factory.residenceSummary.buildList(2)
      const getResidenceSummariesSpy = jest
        .spyOn(propertyBaseAdapter, 'getResidenceSummariesByBuildingCode')
        .mockResolvedValueOnce({ ok: true, data: residenceSummariesMock })

      const res = await request(app.callback()).get(
        '/property/residences/summary/by-building-code/202-002?staircaseCode=A1'
      )

      expect(res.status).toBe(200)
      expect(getResidenceSummariesSpy).toHaveBeenCalledWith('202-002', 'A1')
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(residenceSummariesMock)
      )
      expect(() =>
        z.array(ResidenceSummarySchema).parse(res.body.content)
      ).not.toThrow()
    })

    it('returns 500 if an error occurs', async () => {
      const getResidenceSummariesSpy = jest
        .spyOn(propertyBaseAdapter, 'getResidenceSummariesByBuildingCode')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        '/property/residences/summary/by-building-code/202-002'
      )

      expect(res.status).toBe(500)
      expect(getResidenceSummariesSpy).toHaveBeenCalledWith(
        '202-002',
        undefined
      )
    })
  })

  describe('GET /property/residences/rental-blocks/by-rental-id/:rentalId', () => {
    it('returns 200 and a list of rental blocks', async () => {
      const rentalBlocksMock = factory.rentalBlock.buildList(3)
      const getRentalBlocksSpy = jest
        .spyOn(propertyBaseAdapter, 'getRentalBlocksByRentalId')
        .mockResolvedValueOnce({ ok: true, data: rentalBlocksMock })

      const res = await request(app.callback()).get(
        '/property/residences/rental-blocks/by-rental-id/1234'
      )

      expect(res.status).toBe(200)
      expect(getRentalBlocksSpy).toHaveBeenCalledWith('1234', {
        active: undefined,
      })
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(rentalBlocksMock)
      )
      expect(() =>
        z.array(RentalBlockSchema).parse(res.body.content)
      ).not.toThrow()
    })

    it('returns 200 and filtered rental blocks when active is true', async () => {
      const rentalBlocksMock = factory.rentalBlock.buildList(2)
      const getRentalBlocksSpy = jest
        .spyOn(propertyBaseAdapter, 'getRentalBlocksByRentalId')
        .mockResolvedValueOnce({ ok: true, data: rentalBlocksMock })

      const res = await request(app.callback()).get(
        '/property/residences/rental-blocks/by-rental-id/1234?active=true'
      )

      expect(res.status).toBe(200)
      expect(getRentalBlocksSpy).toHaveBeenCalledWith('1234', {
        active: true,
      })
      expect(JSON.stringify(res.body.content)).toEqual(
        JSON.stringify(rentalBlocksMock)
      )
      expect(() =>
        z.array(RentalBlockSchema).parse(res.body.content)
      ).not.toThrow()
    })

    it('returns 404 if rental ID is not found', async () => {
      const getRentalBlocksSpy = jest
        .spyOn(propertyBaseAdapter, 'getRentalBlocksByRentalId')
        .mockResolvedValueOnce({ ok: false, err: 'not-found' })

      const res = await request(app.callback()).get(
        '/property/residences/rental-blocks/by-rental-id/1234'
      )

      expect(res.status).toBe(404)
      expect(getRentalBlocksSpy).toHaveBeenCalledWith('1234', {
        active: undefined,
      })
    })

    it('returns 500 if an error occurs', async () => {
      const getRentalBlocksSpy = jest
        .spyOn(propertyBaseAdapter, 'getRentalBlocksByRentalId')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        '/property/residences/rental-blocks/by-rental-id/1234'
      )

      expect(res.status).toBe(500)
      expect(getRentalBlocksSpy).toHaveBeenCalledWith('1234', {
        active: undefined,
      })
    })
  })
  describe('GET /residences/rental-blocks/rental-ids', () => {
    it('returns 200 and the parsed query, coercing a single blockReason to an array', async () => {
      const getRentalIdsSpy = jest
        .spyOn(propertyBaseAdapter, 'getRentalIdsWithBlock')
        .mockResolvedValueOnce({ ok: true, data: ['705-022-04-0201'] })

      const res = await request(app.callback()).get(
        '/residences/rental-blocks/rental-ids?blockReason=SKADEDJUR&active=true'
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual(['705-022-04-0201'])
      expect(getRentalIdsSpy).toHaveBeenCalledWith({
        blockReason: ['SKADEDJUR'],
        active: true,
      })
      expect(() =>
        RentalIdsWithBlockResponseSchema.parse({ content: res.body.content })
      ).not.toThrow()
    })

    it('returns 200 and keeps repeated blockReason params as a list', async () => {
      const getRentalIdsSpy = jest
        .spyOn(propertyBaseAdapter, 'getRentalIdsWithBlock')
        .mockResolvedValueOnce({ ok: true, data: [] })

      const res = await request(app.callback()).get(
        '/residences/rental-blocks/rental-ids?blockReason=SKADEDJUR&blockReason=OMBYGGNAD'
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([])
      expect(getRentalIdsSpy).toHaveBeenCalledWith({
        blockReason: ['SKADEDJUR', 'OMBYGGNAD'],
        active: undefined,
      })
    })

    it('returns 400 for an unparseable active filter', async () => {
      const getRentalIdsSpy = jest.spyOn(
        propertyBaseAdapter,
        'getRentalIdsWithBlock'
      )

      const res = await request(app.callback()).get(
        '/residences/rental-blocks/rental-ids?active=maybe'
      )

      expect(res.status).toBe(400)
      expect(getRentalIdsSpy).not.toHaveBeenCalled()
    })

    it('returns 500 if an error occurs', async () => {
      jest
        .spyOn(propertyBaseAdapter, 'getRentalIdsWithBlock')
        .mockResolvedValueOnce({ ok: false, err: 'unknown' })

      const res = await request(app.callback()).get(
        '/residences/rental-blocks/rental-ids?blockReason=SKADEDJUR'
      )

      expect(res.status).toBe(500)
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
