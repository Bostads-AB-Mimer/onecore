import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

import config from '../../common/config'
import * as propertyBaseAdapter from '../property-base-adapter'
import * as factory from '../../../test/factories'

const mockServer = setupServer()

describe('@onecore/property-adapter', () => {
  beforeAll(() => {
    mockServer.listen()
  })

  afterEach(() => {
    mockServer.resetHandlers()
  })

  afterAll(() => {
    mockServer.close()
  })

  describe('getBuildings', () => {
    it('returns err if request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/buildings`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.getBuildings('001-001')
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('unknown')
    })

    it('returns buildings', async () => {
      const buildingsMock = factory.building.buildList(3)
      mockServer.use(
        http.get(`${config.propertyBaseService.url}/buildings`, () =>
          HttpResponse.json(
            {
              content: buildingsMock,
            },
            { status: 200 }
          )
        )
      )

      const result = await propertyBaseAdapter.getBuildings('001-001')
      expect(result).toMatchObject({
        ok: true,
        data: buildingsMock,
      })
    })
  })

  describe('getBuildingById', () => {
    it('returns err if request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/buildings/building-id-123`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result =
        await propertyBaseAdapter.getBuildingById('building-id-123')
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('unknown')
    })

    it('returns not-found if building is not found', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/buildings/building-id-123`,
          () => new HttpResponse(null, { status: 404 })
        )
      )

      const result =
        await propertyBaseAdapter.getBuildingById('building-id-123')
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('not-found')
    })

    it('returns building', async () => {
      const buildingMock = factory.building.build()
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/buildings/building-id-123`,
          () =>
            HttpResponse.json(
              {
                content: buildingMock,
              },
              { status: 200 }
            )
        )
      )

      const result =
        await propertyBaseAdapter.getBuildingById('building-id-123')
      expect(result).toMatchObject({
        ok: true,
        data: buildingMock,
      })
    })
  })

  describe('getBuildingByCode', () => {
    it('returns err if request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/buildings/by-building-code/123-123`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.getBuildingByCode('123-123')
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('unknown')
    })

    it('returns not-found if building is not found', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/buildings/by-building-code/123-123`,
          () => new HttpResponse(null, { status: 404 })
        )
      )

      const result = await propertyBaseAdapter.getBuildingByCode('123-123')
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('not-found')
    })

    it('returns building', async () => {
      const buildingMock = factory.building.build()
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/buildings/by-building-code/123-123`,
          () =>
            HttpResponse.json(
              {
                content: buildingMock,
              },
              { status: 200 }
            )
        )
      )

      const result = await propertyBaseAdapter.getBuildingByCode('123-123')
      expect(result).toMatchObject({
        ok: true,
        data: buildingMock,
      })
    })
  })

  describe('getCompanies', () => {
    it('returns err if request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/companies`,
          () => new HttpResponse(null, { status: 500 })
        )
      )
      const result = await propertyBaseAdapter.getCompanies()
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('unknown')
    })

    it('returns companies', async () => {
      const companiesMock = factory.company.buildList(3)
      mockServer.use(
        http.get(`${config.propertyBaseService.url}/companies`, () =>
          HttpResponse.json(
            {
              content: companiesMock,
            },
            { status: 200 }
          )
        )
      )
      const result = await propertyBaseAdapter.getCompanies()
      expect(result).toMatchObject({
        ok: true,
        data: companiesMock,
      })
    })
  })

  describe('getResidences', () => {
    it('returns err if request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/residences`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.getResidences('202-002')
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('unknown')
    })

    it('returns residences', async () => {
      const residencesMock = factory.residence.buildList(3)
      mockServer.use(
        http.get(`${config.propertyBaseService.url}/residences`, () =>
          HttpResponse.json(
            {
              content: residencesMock,
            },
            { status: 200 }
          )
        )
      )

      const result = await propertyBaseAdapter.getResidences('202-002')

      expect(result).toMatchObject({
        ok: true,
        data: residencesMock,
      })
    })
  })

  describe('getProperties', () => {
    it('returns err if request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/properties`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.getProperties('001')

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('unknown')
    })

    it('returns properties', async () => {
      const propertiesMock = factory.property.buildList(3)
      mockServer.use(
        http.get(`${config.propertyBaseService.url}/properties`, () =>
          HttpResponse.json(
            {
              content: propertiesMock,
            },
            { status: 200 }
          )
        )
      )

      const result = await propertyBaseAdapter.getProperties('001')

      expect(result).toMatchObject({
        ok: true,
        data: propertiesMock,
      })
    })

    it('forwards includeAreas as a query parameter', async () => {
      let receivedUrl: URL | undefined
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/properties`,
          ({ request }) => {
            receivedUrl = new URL(request.url)
            return HttpResponse.json({ content: [] }, { status: 200 })
          }
        )
      )

      await propertyBaseAdapter.getProperties('001', undefined, true)

      expect(receivedUrl?.searchParams.get('companyCode')).toBe('001')
      expect(receivedUrl?.searchParams.get('includeAreas')).toBe('true')
    })
  })

  describe('getPropertyDetails', () => {
    it('returns err if request fails', async () => {
      const propertyDetailsMock = factory.propertyDetails.build()

      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/properties/${propertyDetailsMock.id}`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.getPropertyDetails(
        propertyDetailsMock.id
      )

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('unknown')
    })

    it('returns not-found if property is not found', async () => {
      const propertyDetailsMock = factory.propertyDetails.build()

      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/properties/${propertyDetailsMock.id}`,
          () => new HttpResponse(null, { status: 404 })
        )
      )

      const result = await propertyBaseAdapter.getPropertyDetails(
        propertyDetailsMock.id
      )

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('not-found')
    })

    it('returns property', async () => {
      const propertyDetailsMock = factory.property.build()
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/properties/${propertyDetailsMock.id}`,
          () =>
            HttpResponse.json(
              {
                content: propertyDetailsMock,
              },
              { status: 200 }
            )
        )
      )

      const result = await propertyBaseAdapter.getPropertyDetails(
        propertyDetailsMock.id
      )

      expect(result).toMatchObject({
        ok: true,
        data: propertyDetailsMock,
      })
    })
  })

  describe('searchProperties', () => {
    it('returns err if request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/properties/search`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.searchProperties('001')

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('unknown')
    })

    it('returns properties', async () => {
      const propertiesMock = factory.property.buildList(2)
      mockServer.use(
        http.get(`${config.propertyBaseService.url}/properties/search`, () =>
          HttpResponse.json(
            {
              content: propertiesMock,
            },
            { status: 200 }
          )
        )
      )

      const result = await propertyBaseAdapter.searchProperties('KVARTER 1')

      expect(result.ok).toBe(true)
      expect(result).toMatchObject({
        ok: true,
        data: propertiesMock,
      })
    })
  })

  describe('getResidenceByRentalId', () => {
    it('returns err if request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/residences/rental-id/1234`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.getResidenceByRentalId('1234')

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('unknown')
    })

    it('returns not-found if residence is not found', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/residences/rental-id/1234`,
          () => new HttpResponse(null, { status: 404 })
        )
      )

      const result = await propertyBaseAdapter.getResidenceByRentalId('1234')

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('not-found')
    })

    it('returns residence', async () => {
      const residenceDetailsMock = factory.residenceByRentalIdDetails.build()
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/residences/rental-id/1234`,
          () =>
            HttpResponse.json(
              {
                content: residenceDetailsMock,
              },
              { status: 200 }
            )
        )
      )

      const result = await propertyBaseAdapter.getResidenceByRentalId('1234')

      expect(result).toMatchObject({
        ok: true,
        data: residenceDetailsMock,
      })
    })
  })

  describe('getResidenceMedia', () => {
    const url = `${config.propertyBaseService.url}/residences/rental-id/705-025-01-0103/media`

    it('returns the media', async () => {
      const media = {
        images: ['https://pub.mimer.nu/bofaktablad/a_1.jpg'],
        imageLevel: 'shared',
        energyDeclarationUrl: null,
      }
      mockServer.use(http.get(url, () => HttpResponse.json({ content: media })))

      const result =
        await propertyBaseAdapter.getResidenceMedia('705-025-01-0103')

      expect(result).toEqual({ ok: true, data: media })
    })

    it.each([
      [400, 'invalid-rental-id'],
      [503, 'media-unavailable'],
      [500, 'unknown'],
    ])('maps status %i to %s', async (status, err) => {
      mockServer.use(http.get(url, () => new HttpResponse(null, { status })))

      const result =
        await propertyBaseAdapter.getResidenceMedia('705-025-01-0103')

      expect(result).toEqual({ ok: false, err })
    })
  })

  describe('getStaircases', () => {
    it('returns err if request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/staircases`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.getStaircases('002-002')

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('unknown')
    })

    it('returns staircases', async () => {
      const staircasesMock = factory.staircase.buildList(3)
      mockServer.use(
        http.get(`${config.propertyBaseService.url}/staircases`, () =>
          HttpResponse.json(
            {
              content: staircasesMock,
            },
            { status: 200 }
          )
        )
      )

      const result = await propertyBaseAdapter.getStaircases('002-002')

      expect(result).toMatchObject({
        ok: true,
        data: staircasesMock,
      })
    })
  })

  describe('getRooms', () => {
    it('returns err if request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/rooms`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.getRooms('rental-123')

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('unknown')
    })

    it('returns rooms', async () => {
      const roomsMock = factory.room.buildList(3)
      mockServer.use(
        http.get(`${config.propertyBaseService.url}/rooms`, () =>
          HttpResponse.json(
            {
              content: roomsMock,
            },
            { status: 200 }
          )
        )
      )

      const result = await propertyBaseAdapter.getRooms('rental-123')

      expect(result).toMatchObject({
        ok: true,
        data: roomsMock,
      })
    })
  })

  describe('getMaintenanceUnitsByRentalId', () => {
    it('returns maintenance units for a rental property', async () => {
      const maintenanceUnitsMock = factory.maintenanceUnitInfo.buildList(3)

      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/maintenance-units/by-rental-id/1234`,
          () =>
            HttpResponse.json(
              {
                content: maintenanceUnitsMock,
              },
              { status: 200 }
            )
        )
      )

      const result =
        await propertyBaseAdapter.getMaintenanceUnitsForRentalProperty('1234')

      expect(result).toMatchObject({
        ok: true,
        data: maintenanceUnitsMock,
      })
    })

    it('returns err if request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/maintenance-units/by-rental-id/1234`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result =
        await propertyBaseAdapter.getMaintenanceUnitsForRentalProperty('1234')

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('unknown')
    })
  })

  describe('getMaintenanceUnitsByBuildingCode', () => {
    it('returns maintenance units for a building', async () => {
      const maintenanceUnitsMock = factory.maintenanceUnitInfo.buildList(3)

      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/maintenance-units/by-building-code/123-123`,
          () =>
            HttpResponse.json(
              {
                content: maintenanceUnitsMock,
              },
              { status: 200 }
            )
        )
      )

      const result =
        await propertyBaseAdapter.getMaintenanceUnitsByBuildingCode('123-123')

      expect(result).toMatchObject({
        ok: true,
        data: maintenanceUnitsMock,
      })
    })

    it('returns empty array if building code has no maintenance units', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/maintenance-units/by-building-code/123-123`,
          () => new HttpResponse(null, { status: 404 })
        )
      )

      const result =
        await propertyBaseAdapter.getMaintenanceUnitsByBuildingCode('123-123')

      expect(result.ok).toBe(true)
      if (result.ok) expect(result.data).toEqual([])
    })

    it('returns err if request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/maintenance-units/by-building-code/123-123`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result =
        await propertyBaseAdapter.getMaintenanceUnitsByBuildingCode('123-123')

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('unknown')
    })
  })

  describe('getFacilityByRentalId', () => {
    it('returns not-found if facility is not found', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/facilities/by-rental-id/1234`,
          () => HttpResponse.json(null, { status: 404 })
        )
      )

      const result = await propertyBaseAdapter.getFacilityByRentalId('1234')

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('not-found')
    })

    it('returns err if request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/facilities/by-rental-id/1234`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.getFacilityByRentalId('1234')

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('unknown')
    })

    it('returns facility', async () => {
      const facilityMock = factory.facilityDetails.build()
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/facilities/by-rental-id/1234`,
          () => HttpResponse.json({ content: facilityMock }, { status: 200 })
        )
      )

      const result = await propertyBaseAdapter.getFacilityByRentalId('1234')

      expect(result).toMatchObject({
        ok: true,
        data: facilityMock,
      })
    })
  })

  describe('getBuildings', () => {
    it('returns err if request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/buildings`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result =
        await propertyBaseAdapter.getBuildingsByPropertyCode('001-001')

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('unknown')
    })

    it('returns buildings', async () => {
      const buildingsMock = factory.building.buildList(3)
      mockServer.use(
        http.get(`${config.propertyBaseService.url}/buildings`, () =>
          HttpResponse.json(
            {
              content: buildingsMock,
            },
            { status: 200 }
          )
        )
      )

      const result =
        await propertyBaseAdapter.getBuildingsByPropertyCode('001-001')

      expect(result).toMatchObject({
        ok: true,
        data: buildingsMock,
      })
    })
  })

  describe('getMaintenanceUnitsByPropertyCode', () => {
    it('returns maintenance units for a property', async () => {
      const maintenanceUnitsMock = factory.maintenanceUnitInfo.buildList(3)

      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/maintenance-units/by-property-code/1234`,
          () =>
            HttpResponse.json(
              {
                content: maintenanceUnitsMock,
              },
              { status: 200 }
            )
        )
      )

      const result =
        await propertyBaseAdapter.getMaintenanceUnitsByPropertyCode('1234')

      expect(result).toMatchObject({
        ok: true,
        data: maintenanceUnitsMock,
      })
    })

    it('returns err if request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/maintenance-units/by-property-code/1234`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result =
        await propertyBaseAdapter.getMaintenanceUnitsByPropertyCode('1234')

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('unknown')
    })
  })

  describe('getResidenceSummariesByBuildingCode', () => {
    it('returns residence summaries for a building', async () => {
      const residenceSummariesMock = factory.residenceSummary.buildList(3)

      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/residences/summary/by-building-code/202-002`,
          () =>
            HttpResponse.json(
              {
                content: residenceSummariesMock,
              },
              { status: 200 }
            )
        )
      )

      const result =
        await propertyBaseAdapter.getResidenceSummariesByBuildingCode('202-002')

      expect(result).toMatchObject({
        ok: true,
        data: residenceSummariesMock,
      })
    })

    it('returns residence summaries filtered by staircase code', async () => {
      const residenceSummariesMock = factory.residenceSummary.buildList(2)

      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/residences/summary/by-building-code/202-002`,
          () =>
            HttpResponse.json(
              {
                content: residenceSummariesMock,
              },
              { status: 200 }
            )
        )
      )

      const result =
        await propertyBaseAdapter.getResidenceSummariesByBuildingCode(
          '202-002',
          'A1'
        )

      expect(result).toMatchObject({
        ok: true,
        data: residenceSummariesMock,
      })
    })

    it('returns err if request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/residences/summary/by-building-code/202-002`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result =
        await propertyBaseAdapter.getResidenceSummariesByBuildingCode('202-002')

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('unknown')
    })
  })

  describe('getRentalBlocksByRentalId', () => {
    it('returns err if request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/residences/rental-id/1234/rental-blocks`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.getRentalBlocksByRentalId('1234')

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('unknown')
    })

    it('returns not-found if rental ID is not found', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/residences/rental-id/1234/rental-blocks`,
          () => new HttpResponse(null, { status: 404 })
        )
      )

      const result = await propertyBaseAdapter.getRentalBlocksByRentalId('1234')

      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.err).toBe('not-found')
    })

    it('returns rental blocks', async () => {
      const rentalBlocksMock = factory.rentalBlock.buildList(3)
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/residences/rental-id/1234/rental-blocks`,
          () =>
            HttpResponse.json(
              {
                content: rentalBlocksMock,
              },
              { status: 200 }
            )
        )
      )

      const result = await propertyBaseAdapter.getRentalBlocksByRentalId('1234')

      expect(result).toMatchObject({
        ok: true,
        data: rentalBlocksMock,
      })
    })

    it('returns rental blocks with active option', async () => {
      const rentalBlocksMock = factory.rentalBlock.buildList(2)
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/residences/rental-id/1234/rental-blocks`,
          () =>
            HttpResponse.json(
              {
                content: rentalBlocksMock,
              },
              { status: 200 }
            )
        )
      )

      const result = await propertyBaseAdapter.getRentalBlocksByRentalId(
        '1234',
        { active: true }
      )

      expect(result).toMatchObject({
        ok: true,
        data: rentalBlocksMock,
      })
    })
  })

  describe('getKvvAreaByPropertyCode', () => {
    const lookup = {
      kvvArea: {
        id: '11111111-1111-1111-1111-111111111111',
        code: '61141',
        name: 'Distrikt Väst: SKÄLBY',
      },
      costCenter: {
        id: '33333333-3333-3333-3333-333333333333',
        code: '61140',
        name: 'Distrikt Väst',
      },
      responsibleKeycloakUserId: 'kc-user-1',
    }

    it('returns the lookup for a linked property', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/properties/01801/kvv-area`,
          () => HttpResponse.json({ content: lookup }, { status: 200 })
        )
      )

      const result = await propertyBaseAdapter.getKvvAreaByPropertyCode('01801')
      expect(result).toEqual({ ok: true, data: lookup })
    })

    it('returns not-found when the property has no kvv-area link', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/properties/nolink/kvv-area`,
          () =>
            HttpResponse.json(
              { reason: 'Property has no KVV-area' },
              { status: 404 }
            )
        )
      )

      const result =
        await propertyBaseAdapter.getKvvAreaByPropertyCode('nolink')
      expect(result).toEqual({ ok: false, err: 'not-found' })
    })

    it('returns unknown when the request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/properties/01801/kvv-area`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.getKvvAreaByPropertyCode('01801')
      expect(result).toEqual({ ok: false, err: 'unknown' })
    })
  })

  describe('listKvvAreas', () => {
    const area = {
      id: '11111111-1111-1111-1111-111111111111',
      code: '61141',
      name: 'Distrikt Väst: SKÄLBY',
      costCenter: {
        id: '33333333-3333-3333-3333-333333333333',
        code: '61140',
        name: 'Distrikt Väst',
      },
      responsibleKeycloakUserId: 'kc-user-1',
    }

    it('returns every kvv-area when no filter is given', async () => {
      let calledUrl = ''
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/kvv-areas`,
          ({ request }) => {
            calledUrl = request.url
            return HttpResponse.json({ content: [area] }, { status: 200 })
          }
        )
      )

      const result = await propertyBaseAdapter.listKvvAreas()
      expect(result).toEqual({ ok: true, data: [area] })
      expect(calledUrl).not.toContain('responsibleUserId')
    })

    it('passes responsible user ids as repeated query params', async () => {
      let calledUrl = ''
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/kvv-areas`,
          ({ request }) => {
            calledUrl = request.url
            return HttpResponse.json({ content: [area] }, { status: 200 })
          }
        )
      )

      await propertyBaseAdapter.listKvvAreas({
        responsibleUserIds: ['u1', 'u2'],
      })
      expect(calledUrl).toContain('responsibleUserId=u1')
      expect(calledUrl).toContain('responsibleUserId=u2')
    })

    it('returns unknown when the request fails', async () => {
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/kvv-areas`,
          () => new HttpResponse(null, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.listKvvAreas()
      expect(result).toEqual({ ok: false, err: 'unknown' })
    })

    it('returns nothing for an empty responsible filter without calling the service', async () => {
      // An empty array serialises to no query param, which the service reads as
      // "no filter" — "restrict to nobody" must not fail open to "everything".
      let called = false
      mockServer.use(
        http.get(`${config.propertyBaseService.url}/kvv-areas`, () => {
          called = true
          return HttpResponse.json({ content: [area] }, { status: 200 })
        })
      )

      const result = await propertyBaseAdapter.listKvvAreas({
        responsibleUserIds: [],
      })

      expect(result).toEqual({ ok: true, data: [] })
      expect(called).toBe(false)
    })
  })
  describe('analyzeComponentImage', () => {
    const url = `${config.propertyBaseService.url}/components/analyze-image`
    const analysis = {
      componentCategory: 'Vitvaror',
      componentType: 'Kylskåp',
      componentTypeId: null,
      componentSubtype: null,
      manufacturer: null,
      model: null,
      serialNumber: null,
      estimatedAge: null,
      condition: null,
      specifications: null,
      dimensions: null,
      warrantyMonths: null,
      ncsCode: null,
      additionalInformation: null,
      confidence: 0.7,
    }

    it('returns the analysis', async () => {
      mockServer.use(
        http.post(url, () =>
          HttpResponse.json({ content: analysis }, { status: 200 })
        )
      )

      const result = await propertyBaseAdapter.analyzeComponentImage({
        image: 'base64',
      })

      expect(result).toEqual({ ok: true, data: analysis })
    })

    it.each([
      [503, 'ai_provider_unauthorized'],
      [429, 'ai_provider_rate_limited'],
      [504, 'ai_provider_timeout'],
      [502, 'invalid_ai_response'],
      [500, 'analysis_failed'],
    ])('passes the reason through for status %i', async (status, reason) => {
      mockServer.use(
        http.post(url, () =>
          HttpResponse.json({ error: 'some text', reason }, { status })
        )
      )

      const result = await propertyBaseAdapter.analyzeComponentImage({
        image: 'base64',
      })

      expect(result).toEqual({ ok: false, err: reason })
    })

    it('maps 400 to invalid_request', async () => {
      mockServer.use(
        http.post(url, () => HttpResponse.json({}, { status: 400 }))
      )

      const result = await propertyBaseAdapter.analyzeComponentImage({
        image: 'base64',
      })

      expect(result).toEqual({ ok: false, err: 'invalid_request' })
    })

    it('falls back to analysis_failed for an error without a known reason', async () => {
      mockServer.use(
        http.post(url, () =>
          HttpResponse.json({ error: 'boom' }, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.analyzeComponentImage({
        image: 'base64',
      })

      expect(result).toEqual({ ok: false, err: 'analysis_failed' })
    })

    it('returns analysis_failed when the body is not an analysis', async () => {
      mockServer.use(
        http.post(url, () =>
          HttpResponse.json({ content: { confidence: 2 } }, { status: 200 })
        )
      )

      const result = await propertyBaseAdapter.analyzeComponentImage({
        image: 'base64',
      })

      expect(result).toEqual({ ok: false, err: 'analysis_failed' })
    })
  })
})
