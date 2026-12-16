import * as factory from '../../../../../test/factories'
import { findActiveHousingContract } from '../active-lease'

describe(findActiveHousingContract, () => {
  const rentalObjectCode = '123-456-789'
  const now = new Date('2026-06-15T12:00:00.000Z')

  it('returns the lease on the rental object when it has no end date', () => {
    // Arrange
    const lease = factory.lease.build({
      rentalPropertyId: rentalObjectCode,
      leaseEndDate: undefined,
    })

    // Act
    const result = findActiveHousingContract([lease], rentalObjectCode, now)

    // Assert
    expect(result).toBe(lease)
  })

  it('returns undefined when the lease ended yesterday', () => {
    // Arrange
    const lease = factory.lease.build({
      rentalPropertyId: rentalObjectCode,
      leaseEndDate: new Date('2026-06-14T12:00:00.000Z'),
    })

    // Act
    const result = findActiveHousingContract([lease], rentalObjectCode, now)

    // Assert
    expect(result).toBeUndefined()
  })

  it('returns undefined when the active lease is on another rental object', () => {
    // Arrange
    const lease = factory.lease.build({
      rentalPropertyId: '999-999-999',
      leaseEndDate: undefined,
    })

    // Act
    const result = findActiveHousingContract([lease], rentalObjectCode, now)

    // Assert
    expect(result).toBeUndefined()
  })
})
