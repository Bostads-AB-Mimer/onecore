import { Lease } from '@onecore/types'

export const findActiveHousingContract = (
  housingContracts: Lease[],
  rentalObjectCode: string,
  now: Date = new Date()
): Lease | undefined =>
  housingContracts.find(
    (lease) =>
      (!lease.leaseEndDate || new Date(lease.leaseEndDate) > now) &&
      lease.rentalPropertyId === rentalObjectCode
  )
