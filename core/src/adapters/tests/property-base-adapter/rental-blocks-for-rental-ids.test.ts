import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

import config from '../../../common/config'
import * as propertyBaseAdapter from '../../property-base-adapter'

const mockServer = setupServer()
const url = `${config.propertyBaseService.url}/residences/rental-blocks/for-rental-ids`

const rentalBlock = {
  rentalId: '104-014-01-0305',
  fromDate: '2026-10-06T00:00:00.000Z',
  toDate: '2026-11-30T00:00:00.000Z',
  blockReason: 'REPARATION',
}

describe(propertyBaseAdapter.getRentalBlocksForRentalIds, () => {
  beforeAll(() => mockServer.listen())
  afterEach(() => mockServer.resetHandlers())
  afterAll(() => mockServer.close())

  it('asks for the blocks of the given rental ids ending on or after the day', async () => {
    let asked: string[] = []
    let day: string | null = null
    mockServer.use(
      http.get(url, ({ request }) => {
        const params = new URL(request.url).searchParams
        asked = params.getAll('rentalId')
        day = params.get('endedOnOrAfter')
        return HttpResponse.json({ content: [rentalBlock] })
      })
    )

    const result = await propertyBaseAdapter.getRentalBlocksForRentalIds(
      ['104-014-01-0305', '104-012-01-0301'],
      '2026-09-01'
    )

    expect(asked).toEqual(['104-014-01-0305', '104-012-01-0301'])
    expect(day).toBe('2026-09-01')
    expect(result).toEqual({ ok: true, data: [rentalBlock] })
  })

  it('asks in parts of at most 200 ids and joins the answers', async () => {
    const asked: number[] = []
    mockServer.use(
      http.get(url, ({ request }) => {
        asked.push(new URL(request.url).searchParams.getAll('rentalId').length)
        return HttpResponse.json({ content: [rentalBlock] })
      })
    )
    const ids = Array.from({ length: 201 }, (_, i) => `id-${i}`)

    const result = await propertyBaseAdapter.getRentalBlocksForRentalIds(
      ids,
      '2026-09-01'
    )

    expect(asked.sort((a, b) => a - b)).toEqual([1, 200])
    expect(result).toEqual({ ok: true, data: [rentalBlock, rentalBlock] })
  })

  it('gives no blocks without asking when there are no ids', async () => {
    let called = false
    mockServer.use(
      http.get(url, () => {
        called = true
        return HttpResponse.json({ content: [] })
      })
    )

    const result = await propertyBaseAdapter.getRentalBlocksForRentalIds(
      [],
      '2026-09-01'
    )

    expect(called).toBe(false)
    expect(result).toEqual({ ok: true, data: [] })
  })

  it('gives unknown when the service answers 500', async () => {
    mockServer.use(http.get(url, () => new HttpResponse(null, { status: 500 })))

    const result = await propertyBaseAdapter.getRentalBlocksForRentalIds(
      ['104-014-01-0305'],
      '2026-09-01'
    )

    expect(result).toEqual({ ok: false, err: 'unknown' })
  })
})
