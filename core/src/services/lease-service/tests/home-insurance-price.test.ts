import {
  getHomeInsuranceOfferMonthlyAmount,
  getHomeInsurancePricePeriods,
} from '../helpers/lease'

const day = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

describe('getHomeInsuranceOfferMonthlyAmount', () => {
  it.each([
    [1, 69],
    [2, 80],
    [3, 93],
    [4, 114],
    [5, 125],
    [8, 125],
  ])('2026: %i rooms costs %i kr', (rooms, price) => {
    expect(getHomeInsuranceOfferMonthlyAmount(rooms, day('2026-12-31'))).toBe(
      price
    )
  })

  it.each([
    [1, 70],
    [2, 81],
    [3, 94],
    [4, 115],
    [5, 126],
    [8, 126],
  ])('from 2027-01-01: %i rooms costs %i kr', (rooms, price) => {
    expect(getHomeInsuranceOfferMonthlyAmount(rooms, day('2027-01-01'))).toBe(
      price
    )
  })

  it('uses the first price list for dates before it', () => {
    expect(getHomeInsuranceOfferMonthlyAmount(1, day('2025-06-01'))).toBe(69)
  })

  it.each([null, 0, 9])('has no price for %p rooms', (rooms) => {
    expect(
      getHomeInsuranceOfferMonthlyAmount(rooms, day('2027-01-01'))
    ).toBeNull()
  })
})

describe('getHomeInsurancePricePeriods', () => {
  it('adds the 2027 price change for a start in 2026', () => {
    const result = getHomeInsurancePricePeriods(2, day('2026-12-17'))

    expect(result?.monthlyAmount).toBe(80)
    expect(result?.priceChanges).toEqual([
      { from: day('2027-01-01'), monthlyAmount: 81 },
    ])
  })

  it('has no price change for a start on or after 2027-01-01', () => {
    expect(getHomeInsurancePricePeriods(5, day('2027-01-01'))).toEqual({
      monthlyAmount: 126,
      priceChanges: [],
    })
  })

  it('returns null when the room count has no price', () => {
    expect(getHomeInsurancePricePeriods(null, day('2026-12-17'))).toBeNull()
  })
})
