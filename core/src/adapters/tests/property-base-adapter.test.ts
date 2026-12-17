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

  describe('component hierarchy updates refused by property', () => {
    const id = '00000000-0000-0000-0000-000000000001'
    const message =
      'Type has 12 models under it; a type in a SURFACE category cannot have models. Move or delete them first'

    const refuse = (path: string, body: Record<string, string>) =>
      mockServer.use(
        http.put(`${config.propertyBaseService.url}/${path}/${id}`, () =>
          HttpResponse.json(body, { status: 409 })
        )
      )

    it("returns property's message with a category conflict", async () => {
      refuse('component-categories', { error: message })

      const result = await propertyBaseAdapter.updateComponentCategory(id, {
        type: 'SURFACE',
      })
      expect(result).toEqual({ ok: false, err: 'conflict', message })
    })

    it("returns property's message with a type conflict", async () => {
      refuse('component-types', { error: message })

      const result = await propertyBaseAdapter.updateComponentType(id, {
        categoryId: id,
      })
      expect(result).toEqual({ ok: false, err: 'conflict', message })
    })

    it("returns property's message with a subtype conflict", async () => {
      refuse('component-subtypes', { error: message })

      const result = await propertyBaseAdapter.updateComponentSubtype(id, {
        typeId: id,
      })
      expect(result).toEqual({ ok: false, err: 'conflict', message })
    })

    it("returns property's message with a rejected type update", async () => {
      const reason = 'A surface code requires a category of type SURFACE'
      mockServer.use(
        http.put(
          `${config.propertyBaseService.url}/component-types/${id}`,
          () => HttpResponse.json({ error: reason }, { status: 400 })
        )
      )

      const result = await propertyBaseAdapter.updateComponentType(id, {
        code: 'WALL',
      })
      expect(result).toEqual({
        ok: false,
        err: 'bad_request',
        message: reason,
      })
    })

    it("returns property's message with a rejected subtype update", async () => {
      const reason = 'Invalid typeId: component type does not exist'
      mockServer.use(
        http.put(
          `${config.propertyBaseService.url}/component-subtypes/${id}`,
          () => HttpResponse.json({ error: reason }, { status: 400 })
        )
      )

      const result = await propertyBaseAdapter.updateComponentSubtype(id, {
        typeId: id,
      })
      expect(result).toEqual({
        ok: false,
        err: 'bad_request',
        message: reason,
      })
    })

    it('leaves the message out when property sends none', async () => {
      refuse('component-subtypes', {})

      const result = await propertyBaseAdapter.updateComponentSubtype(id, {
        typeId: id,
      })
      expect(result).toEqual({ ok: false, err: 'conflict' })
    })
  })

  describe('component events', () => {
    const componentId = '00000000-0000-0000-0004-000000000001'
    const eventsUrl = `${config.propertyBaseService.url}/components/${componentId}/events`
    const body = {
      eventType: 'REPAIRED' as const,
      occurredAt: '2026-10-28',
      sourceType: 'WORK_ORDER' as const,
      sourceId: 'od-1',
      actor: 'jdoe',
    }

    it.each([201, 200])(
      'passes on status %i from property with the event',
      async (status) => {
        const event = factory.componentEvent.build()
        mockServer.use(
          http.post(eventsUrl, () =>
            HttpResponse.json({ content: event }, { status })
          )
        )

        const result = await propertyBaseAdapter.createComponentEvent(
          componentId,
          body
        )
        expect(result).toEqual({ ok: true, data: event, statusCode: status })
      }
    )

    it('returns not_found when the component does not exist', async () => {
      mockServer.use(
        http.post(eventsUrl, () =>
          HttpResponse.json({ error: 'Component not found' }, { status: 404 })
        )
      )

      const result = await propertyBaseAdapter.createComponentEvent(
        componentId,
        body
      )
      expect(result).toEqual({ ok: false, err: 'not_found' })
    })

    it("returns property's message when it refuses the event", async () => {
      const reason = 'Invalid relatedComponentId: component does not exist'
      mockServer.use(
        http.post(eventsUrl, () =>
          HttpResponse.json({ error: reason }, { status: 400 })
        )
      )

      const result = await propertyBaseAdapter.createComponentEvent(
        componentId,
        body
      )
      expect(result).toEqual({
        ok: false,
        err: 'bad_request',
        message: reason,
      })
    })

    it('returns upstream_error when property fails', async () => {
      mockServer.use(
        http.post(eventsUrl, () =>
          HttpResponse.json({ error: 'boom' }, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.createComponentEvent(
        componentId,
        body
      )
      expect(result).toEqual({ ok: false, err: 'upstream_error' })
    })

    it("returns the component's events", async () => {
      const events = factory.componentEvent.buildList(2)
      mockServer.use(
        http.get(eventsUrl, () => HttpResponse.json({ content: events }))
      )

      const result = await propertyBaseAdapter.getComponentEvents(componentId)
      expect(result).toEqual({ ok: true, data: events })
    })

    it('returns not_found when listing events of an unknown component', async () => {
      mockServer.use(
        http.get(eventsUrl, () =>
          HttpResponse.json({ error: 'Component not found' }, { status: 404 })
        )
      )

      const result = await propertyBaseAdapter.getComponentEvents(componentId)
      expect(result).toEqual({ ok: false, err: 'not_found' })
    })

    it('returns upstream_error when listing events fails', async () => {
      mockServer.use(
        http.get(eventsUrl, () =>
          HttpResponse.json({ error: 'boom' }, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.getComponentEvents(componentId)
      expect(result).toEqual({ ok: false, err: 'upstream_error' })
    })

    it("returns property's message when it refuses to list events", async () => {
      const reason = 'Invalid UUID format'
      mockServer.use(
        http.get(eventsUrl, () =>
          HttpResponse.json({ error: reason }, { status: 400 })
        )
      )

      const result = await propertyBaseAdapter.getComponentEvents(componentId)
      expect(result).toEqual({ ok: false, err: 'bad_request', message: reason })
    })

    it("returns property's message when it refuses a source query", async () => {
      const reason = 'Invalid query'
      mockServer.use(
        http.get(`${config.propertyBaseService.url}/component-events`, () =>
          HttpResponse.json({ error: reason }, { status: 400 })
        )
      )

      const result = await propertyBaseAdapter.getComponentEventsBySource(
        'WORK_ORDER',
        'od-1'
      )
      expect(result).toEqual({ ok: false, err: 'bad_request', message: reason })
    })

    it('returns upstream_error when listing by source fails', async () => {
      mockServer.use(
        http.get(`${config.propertyBaseService.url}/component-events`, () =>
          HttpResponse.json({ error: 'boom' }, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.getComponentEventsBySource(
        'WORK_ORDER',
        'od-1'
      )
      expect(result).toEqual({ ok: false, err: 'upstream_error' })
    })

    it('forwards sourceType and sourceId when listing by source', async () => {
      const events = factory.componentEvent.buildList(1)
      let query: URLSearchParams | undefined
      mockServer.use(
        http.get(
          `${config.propertyBaseService.url}/component-events`,
          ({ request }) => {
            query = new URL(request.url).searchParams
            return HttpResponse.json({ content: events })
          }
        )
      )

      const result = await propertyBaseAdapter.getComponentEventsBySource(
        'INSPECTION',
        'abc-123'
      )
      expect(result).toEqual({ ok: true, data: events })
      expect(query?.get('sourceType')).toBe('INSPECTION')
      expect(query?.get('sourceId')).toBe('abc-123')
    })
  })

  describe('renewComponent', () => {
    const componentId = '00000000-0000-0000-0004-000000000001'
    const renewalsUrl = `${config.propertyBaseService.url}/components/${componentId}/renewals`
    const installationId = '00000000-0000-0000-0007-000000000001'
    const body = {
      occurredAt: '2026-11-20',
      sourceType: 'WORK_ORDER' as const,
      sourceId: 'od-1',
      actor: 'jdoe',
      ncsCode: 'S 1002-Y',
      subtypeId: null,
    }

    it.each([201, 200])(
      'passes on status %i from property with the event and installation id',
      async (status) => {
        const event = factory.componentEvent.build({ eventType: 'REPLACED' })
        let sent: unknown
        mockServer.use(
          http.post(renewalsUrl, async ({ request }) => {
            sent = await request.json()
            return HttpResponse.json(
              { content: { event, installationId } },
              { status }
            )
          })
        )

        const result = await propertyBaseAdapter.renewComponent(
          componentId,
          body
        )
        expect(result).toEqual({
          ok: true,
          data: { event, installationId },
          statusCode: status,
        })
        expect(sent).toEqual(body)
      }
    )

    it('returns not_found when the component does not exist', async () => {
      mockServer.use(
        http.post(renewalsUrl, () =>
          HttpResponse.json({ error: 'Component not found' }, { status: 404 })
        )
      )

      const result = await propertyBaseAdapter.renewComponent(componentId, body)
      expect(result).toEqual({ ok: false, err: 'not_found' })
    })

    it("returns property's message when it refuses the renewal", async () => {
      const reason = 'subtype-other-type'
      mockServer.use(
        http.post(renewalsUrl, () =>
          HttpResponse.json({ error: reason }, { status: 400 })
        )
      )

      const result = await propertyBaseAdapter.renewComponent(componentId, body)
      expect(result).toEqual({
        ok: false,
        err: 'bad_request',
        message: reason,
      })
    })

    it('returns upstream_error when property fails', async () => {
      mockServer.use(
        http.post(renewalsUrl, () =>
          HttpResponse.json({ error: 'boom' }, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.renewComponent(componentId, body)
      expect(result).toEqual({ ok: false, err: 'upstream_error' })
    })

    it("returns conflict with property's message when a replacement is already recorded", async () => {
      const reason =
        'conflicting-event: a replacement is already recorded on the component for this work order'
      mockServer.use(
        http.post(renewalsUrl, () =>
          HttpResponse.json({ error: reason }, { status: 409 })
        )
      )

      const result = await propertyBaseAdapter.renewComponent(componentId, body)
      expect(result).toEqual({ ok: false, err: 'conflict', message: reason })
    })
  })

  describe('replaceComponent', () => {
    const componentId = '00000000-0000-0000-0004-000000000001'
    const newComponentId = '00000000-0000-0000-0004-000000000002'
    const replacementsUrl = `${config.propertyBaseService.url}/components/${componentId}/replacements`
    const installationId = '00000000-0000-0000-0007-000000000001'
    const body = {
      installationDate: '2026-12-01',
      sourceType: 'WORK_ORDER' as const,
      sourceId: 'od-1',
      actor: 'jdoe',
      modelId: '00000000-0000-0000-0003-000000000002',
      serialNumber: 'SN-NEW-1',
    }

    it.each([201, 200])(
      'passes on status %i from property with the replacement',
      async (status) => {
        const content = {
          component: factory.component.build({ id: newComponentId }),
          installationId,
          events: {
            replaced: factory.componentEvent.build({
              eventType: 'REPLACED',
              componentId,
              relatedComponentId: newComponentId,
              occurredAt: '2026-12-01',
            }),
            installed: factory.componentEvent.build({
              eventType: 'INSTALLED',
              componentId: newComponentId,
              relatedComponentId: componentId,
              occurredAt: '2026-12-01',
            }),
          },
          alreadyApplied: status === 200,
        }
        let sent: unknown
        mockServer.use(
          http.post(replacementsUrl, async ({ request }) => {
            sent = await request.json()
            return HttpResponse.json({ content }, { status })
          })
        )

        const result = await propertyBaseAdapter.replaceComponent(
          componentId,
          body
        )
        expect(result).toEqual({ ok: true, data: content, statusCode: status })
        expect(sent).toEqual(body)
      }
    )

    it.each([
      [400, 'date-before-installation'],
      [404, 'no-active-installation'],
      [404, 'model-not-found'],
      [404, 'component-not-found'],
      [409, 'conflicting-event'],
    ])(
      'maps a %i with code %s to that code and passes the reason on',
      async (status, code) => {
        const reason = `Refused: ${code}`
        mockServer.use(
          http.post(replacementsUrl, () =>
            HttpResponse.json({ error: code, reason }, { status })
          )
        )

        const result = await propertyBaseAdapter.replaceComponent(
          componentId,
          body
        )
        expect(result).toEqual({
          ok: false,
          err: code,
          statusCode: status,
          message: reason,
        })
      }
    )

    it('maps a 400 from body validation without a code to validation-error', async () => {
      mockServer.use(
        http.post(replacementsUrl, () =>
          HttpResponse.json(
            {
              status: 'error with request body',
              data: [{ path: ['modelId'], message: 'Required' }],
            },
            { status: 400 }
          )
        )
      )

      const result = await propertyBaseAdapter.replaceComponent(
        componentId,
        body
      )
      expect(result).toMatchObject({ ok: false, err: 'validation-error' })
    })

    it('maps a 404 without a code to internal-error', async () => {
      mockServer.use(
        http.post(
          replacementsUrl,
          () => new HttpResponse(null, { status: 404 })
        )
      )

      const result = await propertyBaseAdapter.replaceComponent(
        componentId,
        body
      )
      expect(result).toMatchObject({ ok: false, err: 'internal-error' })
    })

    it('maps a 500 from property to internal-error', async () => {
      mockServer.use(
        http.post(replacementsUrl, () =>
          HttpResponse.json(
            { error: 'internal-error', reason: 'boom' },
            { status: 500 }
          )
        )
      )

      const result = await propertyBaseAdapter.replaceComponent(
        componentId,
        body
      )
      expect(result).toMatchObject({ ok: false, err: 'internal-error' })
    })

    it('maps a network error to internal-error', async () => {
      mockServer.use(http.post(replacementsUrl, () => HttpResponse.error()))

      const result = await propertyBaseAdapter.replaceComponent(
        componentId,
        body
      )
      expect(result).toMatchObject({ ok: false, err: 'internal-error' })
    })
  })

  describe('getComponentActions', () => {
    const actionsUrl = `${config.propertyBaseService.url}/component-actions`
    const kylId = '00000000-0000-0000-0004-000000000011'
    const doorId = '00000000-0000-0000-0004-000000000012'

    it('returns the action lists and sends the ids comma-separated', async () => {
      const content = [
        {
          componentId: kylId,
          actions: ['Byte', 'Installation', 'Reparation'],
          actionOutcomes: [
            { name: 'Byte', outcome: 'REPLACED' },
            { name: 'Installation', outcome: 'REPLACED' },
            { name: 'Reparation', outcome: 'REPAIRED' },
          ],
        },
        { componentId: doorId, actions: [], actionOutcomes: [] },
      ]
      let query: URLSearchParams | undefined
      mockServer.use(
        http.get(actionsUrl, ({ request }) => {
          query = new URL(request.url).searchParams
          return HttpResponse.json({ content })
        })
      )

      const result = await propertyBaseAdapter.getComponentActions([
        kylId,
        doorId,
      ])
      expect(result).toEqual({ ok: true, data: content })
      expect(query?.get('componentIds')).toBe(`${kylId},${doorId}`)
    })

    it("returns property's message when it refuses the ids", async () => {
      const reason = 'Invalid UUID format'
      mockServer.use(
        http.get(actionsUrl, () =>
          HttpResponse.json({ error: reason }, { status: 400 })
        )
      )

      const result = await propertyBaseAdapter.getComponentActions([kylId])
      expect(result).toEqual({ ok: false, err: 'bad_request', message: reason })
    })

    it('returns upstream_error when property fails', async () => {
      mockServer.use(
        http.get(actionsUrl, () =>
          HttpResponse.json({ error: 'boom' }, { status: 500 })
        )
      )

      const result = await propertyBaseAdapter.getComponentActions([kylId])
      expect(result).toEqual({ ok: false, err: 'upstream_error' })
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
