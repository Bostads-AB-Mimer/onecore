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

// Monthly home insurance prices for 1, 2, 3, 4 and 5+ rooms, newest first.
// From 2027: Länsförsäkringar's yearly price + 2 %, per month, rounded.
const HOME_INSURANCE_MONTHLY_PRICES: {
  validFrom?: string // yyyy-mm-dd; unset on the oldest prices
  byRoomCount: number[]
}[] = [
  { validFrom: '2027-01-01', byRoomCount: [70, 81, 94, 115, 126] },
  { byRoomCount: [69, 80, 93, 114, 125] },
]

// yyyy-mm-dd in Sweden. Built once: creating an Intl.DateTimeFormat is slow.
const swedishDayFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Stockholm',
})

/**
 * The monthly price of a home insurance starting on `startDate`, from the
 * prices in force on that date.
 */
export function getHomeInsuranceOfferMonthlyAmount(
  roomCount: number | null,
  startDate: Date
): number | null {
  if (roomCount == null || roomCount < 1) return null

  // The Swedish day, as leasing writes the row's start date: core runs in UTC
  const day = swedishDayFormat.format(startDate)
  const prices = HOME_INSURANCE_MONTHLY_PRICES.find(
    ({ validFrom }) => validFrom == null || validFrom <= day
  )

  return prices?.byRoomCount[Math.min(roomCount, 5) - 1] ?? null
}

/**
 * The monthly price from the newest prices, also before they are in force,
 * so a December offer shows what the insurance costs from January.
 */
export function getHomeInsuranceNewestMonthlyAmount(
  roomCount: number | null
): number | null {
  if (roomCount == null || roomCount < 1) return null

  return (
    HOME_INSURANCE_MONTHLY_PRICES[0]?.byRoomCount[Math.min(roomCount, 5) - 1] ??
    null
  )
}
