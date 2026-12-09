import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

import config from '../../../common/config'
import * as propertyBaseAdapter from '../../property-base-adapter'

const mockServer = setupServer()
const url = `${config.propertyBaseService.url}/kvv-areas/61150/rental-objects`

describe(propertyBaseAdapter.getRentalIdsInKvvArea, () => {
  beforeAll(() => mockServer.listen())
  afterEach(() => mockServer.resetHandlers())
  afterAll(() => mockServer.close())

  it('asks for the parking spaces in the area and returns their rental ids', async () => {
    let type: string | null = null
    mockServer.use(
      http.get(url, ({ request }) => {
        type = new URL(request.url).searchParams.get('type')
        return HttpResponse.json({ content: ['211-901-00-0005'] })
      })
    )

    const result = await propertyBaseAdapter.getRentalIdsInKvvArea('61150')

    expect(type).toBe('parking-space')
    expect(result).toEqual({ ok: true, data: ['211-901-00-0005'] })
  })

  it('gives kvv-area-not-found when the service answers 404', async () => {
    mockServer.use(
      http.get(url, () =>
        HttpResponse.json({ code: 'KVV_AREA_NOT_FOUND' }, { status: 404 })
      )
    )

    const result = await propertyBaseAdapter.getRentalIdsInKvvArea('61150')

    expect(result).toEqual({ ok: false, err: 'kvv-area-not-found' })
  })

  it('gives unknown when the service answers 500', async () => {
    mockServer.use(http.get(url, () => new HttpResponse(null, { status: 500 })))

    const result = await propertyBaseAdapter.getRentalIdsInKvvArea('61150')

    expect(result).toEqual({ ok: false, err: 'unknown' })
  })
})
