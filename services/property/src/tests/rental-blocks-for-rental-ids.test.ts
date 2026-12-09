import request from 'supertest'

import app from '../app'
import * as residenceAdapter from '../adapters/residence-adapter'

afterEach(() => {
  jest.restoreAllMocks()
})

describe('GET /residences/rental-blocks/active', () => {
  it('returns the active blocks of the given rental ids', async () => {
    const spy = jest
      .spyOn(residenceAdapter, 'getActiveRentalBlocksForRentalIds')
      .mockResolvedValue([
        {
          rentalId: '706-706-00-0005',
          fromDate: new Date('2012-04-26T00:00:00Z'),
          toDate: null,
          blockReason: 'SERVITUT',
        },
      ])

    const res = await request(app.callback()).get(
      '/residences/rental-blocks/active?rentalId=706-706-00-0005&rentalId=706-706-00-0006'
    )

    expect(res.status).toBe(200)
    expect(res.body.content).toEqual([
      {
        rentalId: '706-706-00-0005',
        fromDate: '2012-04-26T00:00:00.000Z',
        toDate: null,
        blockReason: 'SERVITUT',
      },
    ])
    expect(spy).toHaveBeenCalledWith(['706-706-00-0005', '706-706-00-0006'])
  })

  it('accepts a single rental id', async () => {
    const spy = jest
      .spyOn(residenceAdapter, 'getActiveRentalBlocksForRentalIds')
      .mockResolvedValue([])

    const res = await request(app.callback()).get(
      '/residences/rental-blocks/active?rentalId=706-706-00-0005'
    )

    expect(res.status).toBe(200)
    expect(spy).toHaveBeenCalledWith(['706-706-00-0005'])
  })

  it('answers 400 without rental ids', async () => {
    const spy = jest.spyOn(
      residenceAdapter,
      'getActiveRentalBlocksForRentalIds'
    )

    const res = await request(app.callback()).get(
      '/residences/rental-blocks/active'
    )

    expect(res.status).toBe(400)
    expect(spy).not.toHaveBeenCalled()
  })

  it('answers 500 when the lookup fails', async () => {
    jest
      .spyOn(residenceAdapter, 'getActiveRentalBlocksForRentalIds')
      .mockRejectedValue(new Error('db'))

    const res = await request(app.callback()).get(
      '/residences/rental-blocks/active?rentalId=706-706-00-0005'
    )

    expect(res.status).toBe(500)
  })
})
