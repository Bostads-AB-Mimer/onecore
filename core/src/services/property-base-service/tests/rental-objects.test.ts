import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'

import { routes as rentalObjectRoutes } from '../rental-objects'
import * as propertyBaseAdapter from '../../../adapters/property-base-adapter'
import * as leasingAdapter from '../../../adapters/leasing-adapter'
import * as factory from '../../../../test/factories'
import type { components } from '../../../adapters/property-base-adapter/generated/api-types'

type RentalObjectSummary = components['schemas']['RentalObjectSummary']
type RentalObjectSearchResult =
  components['schemas']['RentalObjectSearchResult']
type RentalObjectDetails = components['schemas']['RentalObjectDetails']
type RentalObjectSubtype = components['schemas']['RentalObjectSubtype']

const app = new Koa()
const router = new KoaRouter()
rentalObjectRoutes(router)
app.silent = true
app.use(bodyParser())
app.use(router.routes())

beforeEach(jest.resetAllMocks)

const summary: RentalObjectSummary = {
  rentalId: '104-041-01-0101',
  type: 'residence',
  code: '1101',
  name: 'Lägenhet 1101',
  subtypeCode: '12',
  subtypeName: '3 rum och kök',
  address: 'Josefsgatan 1',
  buildingCode: '04101-B1',
  staircaseCode: '01',
  staircaseName: 'Hus 1 A',
  parkingAreaCode: null,
  propertyCode: '04101',
  propertyName: 'JOSEF 7',
}

const details: RentalObjectDetails = {
  rentalId: '104-041-01-0101',
  baseRent: 7250,
  area: 72.5,
  additionalInfo: null,
  malarEnergiFacilityId: 'ME-123',
}

const subtype: RentalObjectSubtype = {
  type: 'residence',
  code: '12',
  name: '3 rum och kök',
}

describe('GET /rental-objects', () => {
  it('returns 400 when neither propertyCode nor buildingCode is given', async () => {
    const res = await request(app.callback()).get('/rental-objects')
    expect(res.status).toBe(400)
    expect(res.body.errors).toBeDefined()
  })

  it('returns 400 when both propertyCode and buildingCode are given', async () => {
    const res = await request(app.callback()).get(
      '/rental-objects?propertyCode=04101&buildingCode=04101-B1'
    )
    expect(res.status).toBe(400)
  })

  it('returns 200 and forwards the scope and a single exclude as an array', async () => {
    const spy = jest
      .spyOn(propertyBaseAdapter, 'getRentalObjects')
      .mockResolvedValueOnce({ ok: true, data: [summary] })

    const res = await request(app.callback()).get(
      '/rental-objects?propertyCode=04101&exclude=parkingSpace'
    )

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([summary])
    expect(spy).toHaveBeenCalledWith({
      propertyCode: '04101',
      exclude: ['parkingSpace'],
    })
  })

  it('returns 400 when exclude is not a known object type', async () => {
    const res = await request(app.callback()).get(
      '/rental-objects?propertyCode=04101&exclude=garage'
    )
    expect(res.status).toBe(400)
  })

  it('returns 500 when the adapter fails', async () => {
    jest
      .spyOn(propertyBaseAdapter, 'getRentalObjects')
      .mockResolvedValueOnce({ ok: false, err: 'unknown' })

    const res = await request(app.callback()).get(
      '/rental-objects?propertyCode=04101'
    )
    expect(res.status).toBe(500)
  })

  it('returns 400 when the property service rejects the query', async () => {
    jest
      .spyOn(propertyBaseAdapter, 'getRentalObjects')
      .mockResolvedValueOnce({ ok: false, err: 'bad-request' })

    const res = await request(app.callback()).get(
      '/rental-objects?propertyCode=04101'
    )
    expect(res.status).toBe(400)
    expect(res.body.reason).toBe('Invalid query parameters')
  })
})

describe('GET /rental-objects/search', () => {
  const okOnce = (
    rows: RentalObjectSearchResult[] = [summary],
    totalCount = 1
  ) =>
    jest
      .spyOn(propertyBaseAdapter, 'searchRentalObjects')
      .mockResolvedValueOnce({ ok: true, data: { content: rows, totalCount } })

  it('forwards allProperties as the only scope', async () => {
    // Arrange
    const spy = okOnce([summary], 22477)

    // Act
    const res = await request(app.callback()).get(
      '/rental-objects/search?allProperties=true&limit=500'
    )

    // Assert
    expect(res.status).toBe(200)
    expect(res.body.totalCount).toBe(22477)
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ allProperties: true, limit: 500 })
    )
  })

  it('returns 400 without calling the adapter when allProperties is false and no scope is given', async () => {
    // Arrange
    const adapter = jest.spyOn(propertyBaseAdapter, 'searchRentalObjects')

    // Act
    const res = await request(app.callback()).get(
      '/rental-objects/search?allProperties=false'
    )

    // Assert
    expect(res.status).toBe(400)
    expect(adapter).not.toHaveBeenCalled()
  })

  it('returns 400 without calling the adapter when allProperties is combined with another scope', async () => {
    // Arrange
    const adapter = jest.spyOn(propertyBaseAdapter, 'searchRentalObjects')

    // Act
    const res = await request(app.callback()).get(
      '/rental-objects/search?allProperties=true&propertyCodes=04101'
    )

    // Assert
    expect(res.status).toBe(400)
    expect(adapter).not.toHaveBeenCalled()
    expect(res.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          message: 'allProperties cannot be combined with other scopes.',
        }),
      ])
    )
  })

  it.each(['allProperties', 'includeDetails'])(
    'returns 400 when %s is not true or false',
    async (flag) => {
      // Act
      const res = await request(app.callback()).get(
        `/rental-objects/search?propertyCodes=04101&${flag}=yes`
      )

      // Assert
      expect(res.status).toBe(400)
    }
  )

  it('forwards includeDetails and keeps the details on each row', async () => {
    // Arrange
    const searchDetails = { baseRent: 7250, area: 72.5 }
    const spy = okOnce([{ ...summary, details: searchDetails }])

    // Act
    const res = await request(app.callback()).get(
      '/rental-objects/search?propertyCodes=04101&includeDetails=true'
    )

    // Assert
    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([{ ...summary, details: searchDetails }])
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ includeDetails: true })
    )
  })

  it('drops free text and the facility id from the details even if upstream sends them', async () => {
    // Arrange: the full details shape, which the search schema must narrow.
    // Cast because the generated type no longer allows these fields.
    okOnce([{ ...summary, details } as unknown as RentalObjectSearchResult])

    // Act
    const res = await request(app.callback()).get(
      '/rental-objects/search?propertyCodes=04101&includeDetails=true'
    )

    // Assert
    expect(res.status).toBe(200)
    expect(res.body.content[0].details).toEqual({ baseRent: 7250, area: 72.5 })
  })

  describe('includeRentRows', () => {
    const otherObject: RentalObjectSummary = {
      ...summary,
      rentalId: '104-041-01-0102',
    }

    it.each(['true', 'false'])(
      'is not forwarded to the property service (includeRentRows=%s)',
      async (flag) => {
        // Arrange
        const spy = okOnce([summary])
        if (flag === 'true')
          jest
            .spyOn(leasingAdapter, 'getRentRowsByRentalObjectCodes')
            .mockResolvedValueOnce({ ok: true, data: [] })

        // Act
        await request(app.callback()).get(
          `/rental-objects/search?propertyCodes=04101&includeRentRows=${flag}`
        )

        // Assert
        expect(spy.mock.calls[0][0]).not.toHaveProperty('includeRentRows')
      }
    )

    it('gives each object its own rent rows, fetched in one call for the page', async () => {
      // Arrange
      okOnce([summary, otherObject])
      const ownRows = factory.rentalObjectRentRows.build({
        rentalObjectCode: summary.rentalId,
        rows: [factory.rentRow.build({ code: 'HYRAG' })],
      })
      const otherRows = factory.rentalObjectRentRows.build({
        rentalObjectCode: otherObject.rentalId,
        rows: [factory.rentRow.build({ code: 'HYRAGM', vatRate: 0.25 })],
      })
      const leasing = jest
        .spyOn(leasingAdapter, 'getRentRowsByRentalObjectCodes')
        .mockResolvedValueOnce({ ok: true, data: [otherRows, ownRows] })

      // Act
      const res = await request(app.callback()).get(
        '/rental-objects/search?allProperties=true&includeRentRows=true'
      )

      // Assert
      expect(res.status).toBe(200)
      expect(leasing).toHaveBeenCalledTimes(1)
      expect(leasing).toHaveBeenCalledWith([
        summary.rentalId,
        otherObject.rentalId,
      ])
      expect(res.body.content).toEqual([
        { ...summary, rentRows: ownRows.rows },
        { ...otherObject, rentRows: otherRows.rows },
      ])
    })

    it('sends and matches codes trimmed and upper-cased', async () => {
      // Arrange
      okOnce([{ ...summary, rentalId: '104-041-01-010a ' }])
      const rows = factory.rentalObjectRentRows.build({
        rentalObjectCode: '104-041-01-010A',
      })
      const leasing = jest
        .spyOn(leasingAdapter, 'getRentRowsByRentalObjectCodes')
        .mockResolvedValueOnce({ ok: true, data: [rows] })

      // Act
      const res = await request(app.callback()).get(
        '/rental-objects/search?propertyCodes=04101&includeRentRows=true'
      )

      // Assert
      expect(leasing).toHaveBeenCalledWith(['104-041-01-010A'])
      expect(res.body.content[0].rentRows).toEqual(rows.rows)
    })

    it('gives an empty list to an object Tenfast does not have', async () => {
      // Arrange
      okOnce([summary])
      jest
        .spyOn(leasingAdapter, 'getRentRowsByRentalObjectCodes')
        .mockResolvedValueOnce({ ok: true, data: [] })

      // Act
      const res = await request(app.callback()).get(
        '/rental-objects/search?propertyCodes=04101&includeRentRows=true'
      )

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content[0].rentRows).toEqual([])
    })

    it('serves only the listed fields of a rent row even if leasing sends more', async () => {
      // Arrange
      okOnce([summary])
      const row = factory.rentRow.build()
      // Cast because the shared type doesn't allow the extra field.
      const rowWithExtraField = {
        ...row,
        internalArticleId: 'article-1',
      } as unknown as typeof row
      jest
        .spyOn(leasingAdapter, 'getRentRowsByRentalObjectCodes')
        .mockResolvedValueOnce({
          ok: true,
          data: [
            factory.rentalObjectRentRows.build({
              rentalObjectCode: summary.rentalId,
              rows: [rowWithExtraField],
            }),
          ],
        })

      // Act
      const res = await request(app.callback()).get(
        '/rental-objects/search?propertyCodes=04101&includeRentRows=true'
      )

      // Assert
      expect(res.body.content[0].rentRows).toEqual([row])
    })

    it('keeps the details beside the rent rows when both flags are given', async () => {
      // Arrange
      const searchDetails = { baseRent: 7250, area: 72.5 }
      okOnce([{ ...summary, details: searchDetails }])
      const rows = factory.rentalObjectRentRows.build({
        rentalObjectCode: summary.rentalId,
      })
      jest
        .spyOn(leasingAdapter, 'getRentRowsByRentalObjectCodes')
        .mockResolvedValueOnce({ ok: true, data: [rows] })

      // Act
      const res = await request(app.callback()).get(
        '/rental-objects/search?propertyCodes=04101&includeDetails=true&includeRentRows=true'
      )

      // Assert
      expect(res.body.content).toEqual([
        { ...summary, details: searchDetails, rentRows: rows.rows },
      ])
    })

    it('does not call leasing without the flag, and the rows have no rentRows', async () => {
      // Arrange
      okOnce([summary])
      const leasing = jest.spyOn(
        leasingAdapter,
        'getRentRowsByRentalObjectCodes'
      )

      // Act
      const res = await request(app.callback()).get(
        '/rental-objects/search?propertyCodes=04101'
      )

      // Assert
      expect(res.status).toBe(200)
      expect(leasing).not.toHaveBeenCalled()
      expect(res.body.content).toEqual([summary])
    })

    it('does not call leasing for an empty page', async () => {
      // Arrange
      okOnce([], 0)
      const leasing = jest.spyOn(
        leasingAdapter,
        'getRentRowsByRentalObjectCodes'
      )

      // Act
      const res = await request(app.callback()).get(
        '/rental-objects/search?propertyCodes=04101&includeRentRows=true'
      )

      // Assert
      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([])
      expect(leasing).not.toHaveBeenCalled()
    })

    it.each([
      ['unavailable', 503],
      ['bad-request', 500],
      ['unknown', 500],
    ] as const)(
      'fails the whole call when leasing answers %s, rather than serve rows without rent rows',
      async (err, status) => {
        // Arrange
        okOnce([summary])
        jest
          .spyOn(leasingAdapter, 'getRentRowsByRentalObjectCodes')
          .mockResolvedValueOnce({ ok: false, err })

        // Act
        const res = await request(app.callback()).get(
          '/rental-objects/search?propertyCodes=04101&includeRentRows=true'
        )

        // Assert
        expect(res.status).toBe(status)
        expect(res.body.content).toBeUndefined()
      }
    )

    it('returns 400 when includeRentRows is not true or false', async () => {
      // Act
      const res = await request(app.callback()).get(
        '/rental-objects/search?propertyCodes=04101&includeRentRows=yes'
      )

      // Assert
      expect(res.status).toBe(400)
    })
  })

  it('returns the rows and the total count', async () => {
    okOnce([summary], 137)

    const res = await request(app.callback()).get(
      '/rental-objects/search?buildingCodes=04101-B1'
    )

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([summary])
    expect(res.body.totalCount).toBe(137)
  })

  it('rejects more than 200 rental ids without calling upstream', async () => {
    const spy = jest.spyOn(propertyBaseAdapter, 'searchRentalObjects')
    const rentalIds = Array.from({ length: 201 }, (_, i) => `id-${i}`)

    const res = await request(app.callback())
      .get('/rental-objects/search')
      .query({ rentalIds })

    expect(res.status).toBe(400)
    expect(spy).not.toHaveBeenCalled()
  })

  it('normalises a single scope value into an array', async () => {
    const spy = okOnce()

    await request(app.callback()).get(
      '/rental-objects/search?buildingCodes=04101-B1'
    )

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ buildingCodes: ['04101-B1'] })
    )
  })

  it('keeps every repeated scope value', async () => {
    const spy = okOnce()

    await request(app.callback()).get(
      '/rental-objects/search?costCenterIds=cc1&costCenterIds=cc2&propertyCodes=04101'
    )

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        costCenterIds: ['cc1', 'cc2'],
        propertyCodes: ['04101'],
      })
    )
  })

  it('forwards the type, subtype, free-text and paging filters', async () => {
    const spy = okOnce()

    await request(app.callback()).get(
      '/rental-objects/search?propertyCodes=04101&types=residence&types=facility' +
        '&subtypes=residence%3A12&q=josef&page=3&limit=25'
    )

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        types: ['residence', 'facility'],
        subtypes: ['residence:12'],
        q: 'josef',
        page: 3,
        limit: 25,
      })
    )
  })

  it('drops an empty q instead of forwarding it', async () => {
    const spy = okOnce()

    const res = await request(app.callback()).get(
      '/rental-objects/search?buildingCodes=04101-B1&q=%20%20'
    )

    expect(res.status).toBe(200)
    expect(spy.mock.calls[0][0].q).toBeUndefined()
  })

  it('returns 400 when a type is not a known object type', async () => {
    const res = await request(app.callback()).get(
      '/rental-objects/search?propertyCodes=04101&types=garage'
    )
    expect(res.status).toBe(400)
  })

  it('returns 400 when limit exceeds the cap', async () => {
    const res = await request(app.callback()).get(
      '/rental-objects/search?propertyCodes=04101&limit=501'
    )
    expect(res.status).toBe(400)
  })

  it('returns 400 when page is not a positive integer', async () => {
    const res = await request(app.callback()).get(
      '/rental-objects/search?propertyCodes=04101&page=0'
    )
    expect(res.status).toBe(400)
  })

  // Core rejects a scopeless search itself rather than spending a round trip
  // on it, and says which rule failed.
  it('returns 400 without calling the adapter when no scope is given', async () => {
    const adapter = jest.spyOn(propertyBaseAdapter, 'searchRentalObjects')

    const res = await request(app.callback()).get('/rental-objects/search')

    expect(res.status).toBe(400)
    expect(adapter).not.toHaveBeenCalled()
    expect(res.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          message: 'Provide at least one scope to search within.',
        }),
      ])
    )
  })

  // An upstream 400 therefore means something core does NOT validate — a
  // malformed uuid, or more rentalIds than the property service accepts — so
  // it must not be reported as a scope error.
  it('returns 400 when the property service rejects the parameters', async () => {
    jest
      .spyOn(propertyBaseAdapter, 'searchRentalObjects')
      .mockResolvedValueOnce({ ok: false, err: 'bad-request' })

    const res = await request(app.callback()).get(
      '/rental-objects/search?costCenterIds=not-a-uuid'
    )

    expect(res.status).toBe(400)
    expect(res.body.reason).toBe('Invalid query parameters')
  })

  it('returns 500 when the adapter fails', async () => {
    jest
      .spyOn(propertyBaseAdapter, 'searchRentalObjects')
      .mockResolvedValueOnce({ ok: false, err: 'unknown' })

    const res = await request(app.callback()).get(
      '/rental-objects/search?propertyCodes=04101'
    )
    expect(res.status).toBe(500)
  })

  it('returns 500 when an upstream row does not match the schema', async () => {
    const broken = {
      ...summary,
      rentalId: undefined,
    } as unknown as RentalObjectSummary
    okOnce([broken])

    const res = await request(app.callback()).get(
      '/rental-objects/search?propertyCodes=04101'
    )
    expect(res.status).toBe(500)
  })
})

describe('GET /rental-objects/details', () => {
  it('returns 400 when no scope is given', async () => {
    const res = await request(app.callback()).get('/rental-objects/details')
    expect(res.status).toBe(400)
    expect(res.body.errors).toBeDefined()
  })

  it('returns the details and normalises a single scope value', async () => {
    const spy = jest
      .spyOn(propertyBaseAdapter, 'getRentalObjectDetails')
      .mockResolvedValueOnce({ ok: true, data: [details] })

    const res = await request(app.callback()).get(
      '/rental-objects/details?staircaseCodes=04101-B1-01'
    )

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([details])
    expect(spy).toHaveBeenCalledWith({ staircaseCodes: ['04101-B1-01'] })
  })

  it('accepts every scope the search accepts', async () => {
    const spy = jest
      .spyOn(propertyBaseAdapter, 'getRentalObjectDetails')
      .mockResolvedValueOnce({ ok: true, data: [] })

    await request(app.callback()).get(
      '/rental-objects/details?costCenterIds=cc1&kvvAreaIds=kvv1&marketAreaCodes=MO1' +
        '&propertyCodes=04101&buildingCodes=04101-B1&staircaseCodes=04101-B1-01' +
        '&parkingAreaCodes=041-717-00&rentalIds=104-041-01-0101'
    )

    expect(spy).toHaveBeenCalledWith({
      costCenterIds: ['cc1'],
      kvvAreaIds: ['kvv1'],
      marketAreaCodes: ['MO1'],
      propertyCodes: ['04101'],
      buildingCodes: ['04101-B1'],
      staircaseCodes: ['04101-B1-01'],
      parkingAreaCodes: ['041-717-00'],
      rentalIds: ['104-041-01-0101'],
    })
  })

  it('returns 400 when the property service rejects the scope', async () => {
    jest
      .spyOn(propertyBaseAdapter, 'getRentalObjectDetails')
      .mockResolvedValueOnce({ ok: false, err: 'bad-request' })

    const res = await request(app.callback()).get(
      '/rental-objects/details?propertyCodes=04101'
    )
    expect(res.status).toBe(400)
  })

  it('returns 500 when the adapter fails', async () => {
    jest
      .spyOn(propertyBaseAdapter, 'getRentalObjectDetails')
      .mockResolvedValueOnce({ ok: false, err: 'unknown' })

    const res = await request(app.callback()).get(
      '/rental-objects/details?propertyCodes=04101'
    )
    expect(res.status).toBe(500)
  })
})

describe('GET /rental-object-subtypes', () => {
  it('returns 200 with the subtypes', async () => {
    jest
      .spyOn(propertyBaseAdapter, 'listRentalObjectSubtypes')
      .mockResolvedValueOnce({ ok: true, data: [subtype] })

    const res = await request(app.callback()).get('/rental-object-subtypes')
    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([subtype])
  })

  it('returns 500 when the adapter fails', async () => {
    jest
      .spyOn(propertyBaseAdapter, 'listRentalObjectSubtypes')
      .mockResolvedValueOnce({ ok: false, err: 'unknown' })

    const res = await request(app.callback()).get('/rental-object-subtypes')
    expect(res.status).toBe(500)
  })
})
