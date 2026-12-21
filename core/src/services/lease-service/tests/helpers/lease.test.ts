import {
  getHomeInsuranceNewestMonthlyAmount,
  getHomeInsuranceOfferMonthlyAmount,
} from '../../helpers/lease'

describe(getHomeInsuranceOfferMonthlyAmount, () => {
  it.each([
    [1, 69],
    [2, 80],
    [3, 93],
    [4, 114],
    [5, 125],
    [9, 125],
  ])(
    'returns the 2026 price for %i rooms when the insurance starts on 2026-12-31',
    (roomCount, price) => {
      // Arrange
      const startDate = new Date(2026, 11, 31)

      // Act
      const result = getHomeInsuranceOfferMonthlyAmount(roomCount, startDate)

      // Assert
      expect(result).toBe(price)
    }
  )

  it.each([
    [1, 70],
    [2, 81],
    [3, 94],
    [4, 115],
    [5, 126],
    [9, 126],
  ])(
    'returns the 2027 price for %i rooms when the insurance starts on 2027-01-01',
    (roomCount, price) => {
      // Arrange
      const startDate = new Date(2027, 0, 1)

      // Act
      const result = getHomeInsuranceOfferMonthlyAmount(roomCount, startDate)

      // Assert
      expect(result).toBe(price)
    }
  )

  it('prices from the Swedish day, so Swedish midnight on 1 January gets the 2027 price', () => {
    // Arrange
    const startDate = new Date('2026-12-31T23:00:00Z')

    // Act
    const result = getHomeInsuranceOfferMonthlyAmount(4, startDate)

    // Assert
    expect(result).toBe(115)
  })

  it.each([null, 0])('returns null for %p rooms', (roomCount) => {
    // Act
    const result = getHomeInsuranceOfferMonthlyAmount(
      roomCount,
      new Date(2027, 0, 1)
    )

    // Assert
    expect(result).toBeNull()
  })
})

describe(getHomeInsuranceNewestMonthlyAmount, () => {
  it.each([
    [1, 70],
    [4, 115],
    [5, 126],
    [9, 126],
  ])('returns the 2027 price for %i rooms', (roomCount, price) => {
    // Act
    const result = getHomeInsuranceNewestMonthlyAmount(roomCount)

    // Assert
    expect(result).toBe(price)
  })

  it.each([null, 0])('returns null for %p rooms', (roomCount) => {
    // Act
    const result = getHomeInsuranceNewestMonthlyAmount(roomCount)

    // Assert
    expect(result).toBeNull()
  })
})
