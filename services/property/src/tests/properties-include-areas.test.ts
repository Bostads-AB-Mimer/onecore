import request from 'supertest'

import app from '../app'
import * as propertyAdapter from '../adapters/property-adapter'
import * as kvvAreaAdapter from '../adapters/kvv-area-adapter'
import {
  PropertyRowFactory,
  PropertyRowWithAreaRefsFactory,
} from './factories/property-row'

afterEach(() => {
  jest.restoreAllMocks()
})

const KVV_AREA_ID = '11111111-1111-1111-1111-111111111111'
const COST_CENTER_ID = '33333333-3333-3333-3333-333333333333'

describe('GET /properties includeAreas', () => {
  it('returns the plain property rows when the flag is left out', async () => {
    const row = PropertyRowFactory.build()
    const getProperties = jest
      .spyOn(propertyAdapter, 'getProperties')
      .mockResolvedValue([row])
    const withAreaRefs = jest.spyOn(
      propertyAdapter,
      'getPropertiesWithAreaRefs'
    )
    const kvvLookup = jest.spyOn(kvvAreaAdapter, 'getKvvAreasByPropertyCodes')

    const res = await request(app.callback())
      .get('/properties')
      .query({ companyCode: '001' })

    expect(res.status).toBe(200)
    expect(getProperties).toHaveBeenCalledWith('001', undefined)
    expect(withAreaRefs).not.toHaveBeenCalled()
    expect(kvvLookup).not.toHaveBeenCalled()
    expect(res.body.content[0]).not.toHaveProperty('areas')
    expect(res.body.content[0].acquisitionDate).toBe('1998-05-04T00:00:00.000Z')
    expect(res.body.content[0]).toHaveProperty('registrationDate', null)
  })

  it('treats includeAreas=false like the flag left out', async () => {
    jest.spyOn(propertyAdapter, 'getProperties').mockResolvedValue([])
    const withAreaRefs = jest.spyOn(
      propertyAdapter,
      'getPropertiesWithAreaRefs'
    )

    const res = await request(app.callback())
      .get('/properties')
      .query({ companyCode: '001', includeAreas: 'false' })

    expect(res.status).toBe(200)
    expect(withAreaRefs).not.toHaveBeenCalled()
  })

  it('adds every area level, with both dates kept, when includeAreas=true', async () => {
    const row = PropertyRowWithAreaRefsFactory.build({ code: '01801' })
    jest
      .spyOn(propertyAdapter, 'getPropertiesWithAreaRefs')
      .mockResolvedValue([row])
    const kvvLookup = jest
      .spyOn(kvvAreaAdapter, 'getKvvAreasByPropertyCodes')
      .mockResolvedValue(
        new Map([
          [
            '01801',
            {
              kvvArea: { id: KVV_AREA_ID, code: '61141', name: 'SKÄLBY' },
              costCenter: {
                id: COST_CENTER_ID,
                code: '61140',
                name: 'Distrikt Väst',
              },
              responsibleKeycloakUserId: 'kc-user-1',
            },
          ],
        ])
      )

    const res = await request(app.callback())
      .get('/properties')
      .query({ companyCode: '001', tract: 'BÄVERN', includeAreas: 'true' })

    expect(res.status).toBe(200)
    expect(kvvLookup).toHaveBeenCalledWith(['01801'])
    const [property] = res.body.content
    expect(property.areas).toEqual({
      costCenter: { id: COST_CENTER_ID, code: '61140', name: 'Distrikt Väst' },
      kvvArea: { id: KVV_AREA_ID, code: '61141', name: 'SKÄLBY' },
      marketArea: { id: '_MARKETAREA1', code: 'MA1', name: 'Centrum' },
      cityDistrict: { id: '_CITYDISTRICT1', code: 'SD1', name: 'Skälby' },
    })
    expect(property.acquisitionDate).toBe('1998-05-04T00:00:00.000Z')
    expect(property).toHaveProperty('registrationDate', null)
    expect(property).not.toHaveProperty('district')
    expect(JSON.stringify(res.body)).not.toContain('kc-user-1')
  })

  it('rejects a value other than true or false with 400', async () => {
    const getProperties = jest.spyOn(propertyAdapter, 'getProperties')

    const res = await request(app.callback())
      .get('/properties')
      .query({ companyCode: '001', includeAreas: 'foo' })

    expect(res.status).toBe(400)
    expect(getProperties).not.toHaveBeenCalled()
  })

  it('returns 500 when a lookup fails', async () => {
    jest
      .spyOn(propertyAdapter, 'getPropertiesWithAreaRefs')
      .mockResolvedValue([PropertyRowWithAreaRefsFactory.build()])
    jest
      .spyOn(kvvAreaAdapter, 'getKvvAreasByPropertyCodes')
      .mockRejectedValue(new Error('db down'))

    const res = await request(app.callback())
      .get('/properties')
      .query({ companyCode: '001', includeAreas: 'true' })

    expect(res.status).toBe(500)
  })
})
