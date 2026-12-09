import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

import config from '../../../common/config'
import * as propertyBaseAdapter from '../../property-base-adapter'

const mockServer = setupServer()
const url = `${config.propertyBaseService.url}/residences/rental-blocks/active`

const activeBlock = {
  rentalId: '104-014-01-0305',
  fromDate: '2026-10-06T00:00:00.000Z',
  toDate: '2026-11-30T00:00:00.000Z',
  blockReason: 'REPARATION',
}

describe(propertyBaseAdapter.getActiveRentalBlocksForRentalIds, () => {
  beforeAll(() => mockServer.listen())
  afterEach(() => mockServer.resetHandlers())
  afterAll(() => mockServer.close())

  it('asks for the blocks of the given rental ids', async () => {
    let asked: string[] = []
    mockServer.use(
      http.get(url, ({ request }) => {
        asked = new URL(request.url).searchParams.getAll('rentalId')
        return HttpResponse.json({ content: [activeBlock] })
      })
    )

    const result = await propertyBaseAdapter.getActiveRentalBlocksForRentalIds([
      '104-014-01-0305',
      '104-012-01-0301',
    ])

    expect(asked).toEqual(['104-014-01-0305', '104-012-01-0301'])
    expect(result).toEqual({ ok: true, data: [activeBlock] })
  })

  it('asks in parts of at most 500 ids and joins the answers', async () => {
    const asked: number[] = []
    mockServer.use(
      http.get(url, ({ request }) => {
        asked.push(new URL(request.url).searchParams.getAll('rentalId').length)
        return HttpResponse.json({ content: [activeBlock] })
      })
    )
    const ids = Array.from({ length: 501 }, (_, i) => `id-${i}`)

    const result =
      await propertyBaseAdapter.getActiveRentalBlocksForRentalIds(ids)

    expect(asked.sort((a, b) => a - b)).toEqual([1, 500])
    expect(result).toEqual({ ok: true, data: [activeBlock, activeBlock] })
  })

  it('gives no blocks without asking when there are no ids', async () => {
    let called = false
    mockServer.use(
      http.get(url, () => {
        called = true
        return HttpResponse.json({ content: [] })
      })
    )

    const result = await propertyBaseAdapter.getActiveRentalBlocksForRentalIds(
      []
    )

    expect(called).toBe(false)
    expect(result).toEqual({ ok: true, data: [] })
  })

  it('gives unknown when the service answers 500', async () => {
    mockServer.use(http.get(url, () => new HttpResponse(null, { status: 500 })))

    const result = await propertyBaseAdapter.getActiveRentalBlocksForRentalIds([
      '104-014-01-0305',
    ])

    expect(result).toEqual({ ok: false, err: 'unknown' })
  })
})
