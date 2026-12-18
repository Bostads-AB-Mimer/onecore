import { leasing, Tenant } from '@onecore/types'

import { AdapterResult } from '../../../adapters/types'

export const isTenantAllowedToRentAParkingSpaceInThisResidentialArea = (
  residentialAreaCode: string,
  tenant: Tenant
) => {
  if (
    tenant.upcomingHousingContract &&
    tenant.upcomingHousingContract.residentialArea?.code === residentialAreaCode
  ) {
    return true
  }

  if (
    tenant.currentHousingContract &&
    tenant.currentHousingContract.residentialArea?.code === residentialAreaCode
  ) {
    return true
  }
}

/**
 * Decide VAT for a parking space lease from the tenant lookup. A tenant with
 * a current or upcoming housing contract in the parking space's residential
 * area gets it without VAT, everyone else with VAT. Only the two outcomes
 * that mean "no housing contract" count as such. Any other lookup failure
 * returns an error, so a technical failure never turns into VAT.
 */
export const decideParkingSpaceVat = (
  residentialAreaCode: string,
  tenantResult: AdapterResult<Tenant, string>
): AdapterResult<leasing.v1.ParkingSpaceVatDecision, 'get-tenant-failed'> => {
  if (tenantResult.ok) {
    return isTenantAllowedToRentAParkingSpaceInThisResidentialArea(
      residentialAreaCode,
      tenantResult.data
    )
      ? {
          ok: true,
          data: { includeVAT: false, reason: 'housing-contract-in-area' },
        }
      : {
          ok: true,
          data: { includeVAT: true, reason: 'no-housing-contract-in-area' },
        }
  }

  switch (tenantResult.err) {
    case 'no-valid-housing-contract':
      return {
        ok: true,
        data: { includeVAT: true, reason: 'no-housing-contract-in-area' },
      }
    case 'contact-not-tenant':
      return { ok: true, data: { includeVAT: true, reason: 'not-a-tenant' } }
    default:
      return { ok: false, err: 'get-tenant-failed' }
  }
}

/**
 * Monthly home insurance price per room count, by the date each price list
 * starts. The first list also covers every date before it. Add a new list
 * here when the price changes; dates are local Swedish dates (yyyy-MM-dd).
 *
 * prices[0] is 1 room, prices[1] 2 rooms ... prices[4] 5 rooms and larger.
 */
const HOME_INSURANCE_PRICE_LISTS: { from: string; prices: number[] }[] = [
  { from: '2026-01-01', prices: [69, 80, 93, 114, 125] },
  { from: '2027-01-01', prices: [70, 81, 94, 115, 126] },
]

const MAX_ROOM_COUNT = 8

function toLocalDateString(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function priceForRoomCount(prices: number[], roomCount: number | null) {
  if (roomCount == null || roomCount < 1 || roomCount > MAX_ROOM_COUNT) {
    return null
  }
  return prices[Math.min(roomCount, prices.length) - 1] ?? null
}

/**
 * The monthly price that applies on `date` (default today).
 */
export function getHomeInsuranceOfferMonthlyAmount(
  roomCount: number | null,
  date: Date = new Date()
): number | null {
  const day = toLocalDateString(date)
  const list =
    [...HOME_INSURANCE_PRICE_LISTS].reverse().find((l) => l.from <= day) ??
    HOME_INSURANCE_PRICE_LISTS[0]
  return priceForRoomCount(list.prices, roomCount)
}

/**
 * The price that applies from `from`, plus every later price change, so an
 * insurance that starts before a price change gets one row per price.
 */
export function getHomeInsurancePricePeriods(
  roomCount: number | null,
  from: Date
): {
  monthlyAmount: number
  priceChanges: { from: Date; monthlyAmount: number }[]
} | null {
  const monthlyAmount = getHomeInsuranceOfferMonthlyAmount(roomCount, from)
  if (monthlyAmount == null) return null

  const day = toLocalDateString(from)
  const priceChanges: { from: Date; monthlyAmount: number }[] = []
  let current = monthlyAmount
  for (const list of HOME_INSURANCE_PRICE_LISTS.filter((l) => l.from > day)) {
    const amount = priceForRoomCount(list.prices, roomCount) as number
    if (amount === current) continue // same price, no new row needed
    const [y, m, d] = list.from.split('-').map(Number)
    priceChanges.push({ from: new Date(y, m - 1, d), monthlyAmount: amount })
    current = amount
  }

  return { monthlyAmount, priceChanges }
}
