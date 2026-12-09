import request from 'supertest'

import app from '../app'
import * as residenceAdapter from '../adapters/residence-adapter'

afterEach(() => {
  jest.restoreAllMocks()
})

describe('GET /residences/rental-blocks/for-rental-ids', () => {
  it('returns the blocks of the given rental ids ending on or after the day', async () => {
    const spy = jest
      .spyOn(residenceAdapter, 'getRentalBlocksForRentalIds')
      .mockResolvedValue([
        {
          rentalId: '706-706-00-0005',
          fromDate: new Date('2012-04-26T00:00:00Z'),
          toDate: null,
          blockReason: 'SERVITUT',
        },
      ])

    const res = await request(app.callback()).get(
      '/residences/rental-blocks/for-rental-ids?rentalId=706-706-00-0005&rentalId=706-706-00-0006&endedOnOrAfter=2026-09-01'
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
    expect(spy).toHaveBeenCalledWith(
      ['706-706-00-0005', '706-706-00-0006'],
      new Date('2026-09-01T00:00:00.000Z')
    )
  })

  it('accepts a single rental id', async () => {
    const spy = jest
      .spyOn(residenceAdapter, 'getRentalBlocksForRentalIds')
      .mockResolvedValue([])

    const res = await request(app.callback()).get(
      '/residences/rental-blocks/for-rental-ids?rentalId=706-706-00-0005&endedOnOrAfter=2026-09-01'
    )

    expect(res.status).toBe(200)
    expect(spy).toHaveBeenCalledWith(
      ['706-706-00-0005'],
      new Date('2026-09-01T00:00:00.000Z')
    )
  })

  it('answers 400 without rental ids', async () => {
    const spy = jest.spyOn(residenceAdapter, 'getRentalBlocksForRentalIds')

    const res = await request(app.callback()).get(
      '/residences/rental-blocks/for-rental-ids?endedOnOrAfter=2026-09-01'
    )

    expect(res.status).toBe(400)
    expect(spy).not.toHaveBeenCalled()
  })

  it('answers 400 without a valid day', async () => {
    const spy = jest.spyOn(residenceAdapter, 'getRentalBlocksForRentalIds')

    const missing = await request(app.callback()).get(
      '/residences/rental-blocks/for-rental-ids?rentalId=706-706-00-0005'
    )
    const invalid = await request(app.callback()).get(
      '/residences/rental-blocks/for-rental-ids?rentalId=706-706-00-0005&endedOnOrAfter=igår'
    )

    expect(missing.status).toBe(400)
    expect(invalid.status).toBe(400)
    expect(spy).not.toHaveBeenCalled()
  })

  it('answers 500 when the lookup fails', async () => {
    jest
      .spyOn(residenceAdapter, 'getRentalBlocksForRentalIds')
      .mockRejectedValue(new Error('db'))

    const res = await request(app.callback()).get(
      '/residences/rental-blocks/for-rental-ids?rentalId=706-706-00-0005&endedOnOrAfter=2026-09-01'
    )

    expect(res.status).toBe(500)
  })
})
