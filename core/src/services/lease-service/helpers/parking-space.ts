import * as leasingAdapter from '../../../adapters/leasing-adapter'

type ParkingSpaceByCodeError = Extract<
  Awaited<ReturnType<typeof leasingAdapter.getParkingSpaceByCode>>,
  { ok: false }
>['err']

// The status core answers with when looking up a parking space by code fails.
// 'unavailable' means leasing could not fetch its rent and vacancy date, so
// the caller can try again later.
export const statusByParkingSpaceError: Record<
  ParkingSpaceByCodeError,
  number
> = {
  'not-found': 404,
  unavailable: 503,
  unknown: 500,
}
