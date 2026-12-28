import { booking } from '@onecore/types'
import { dayTypeLetter } from './adapters/rco/format'
import { SlotTimes } from './calendar'
import { addDays, monthOf } from './time'
import { AccessRight, BookingObject, ScheduleSlot } from './types'

const UNLIMITED = 0

type HouseholdResult =
  | { ok: true; householdId: number }
  | { ok: false; reason: booking.BookingErrorReason }

export const pickHousehold = (householdIds: number[]): HouseholdResult => {
  if (householdIds.length === 0) {
    return { ok: false, reason: 'household-not-found' }
  }
  if (householdIds.length > 1) {
    return { ok: false, reason: 'household-ambiguous' }
  }
  return { ok: true, householdId: householdIds[0] }
}

export const bookingWindow = (today: string, horizonDays: number) => ({
  first: today,
  last: addDays(today, horizonDays - 1),
})

export const rightsForObject = (rights: AccessRight[], objectId: number) =>
  rights.filter((right) => right.objectIds.includes(objectId))

export const rightsValidOn = (
  rights: AccessRight[],
  date: string,
  dayType: number
) =>
  rights.filter(
    (right) =>
      !right.blocked &&
      (right.validFrom === null || right.validFrom <= date) &&
      (right.validTo === null || date <= right.validTo) &&
      right.activeDays.includes(dayTypeLetter(dayType))
  )

export const bookableObjectIds = (rights: AccessRight[], today: string) => [
  ...new Set(
    rights
      .filter(
        (right) =>
          !right.blocked && (right.validTo === null || right.validTo >= today)
      )
      .flatMap((right) => right.objectIds)
  ),
]

export const isObjectClosed = (object: BookingObject, date: string) => {
  if (object.closedFrom === null && object.closedTo === null) return false
  const from = object.closedFrom ?? '0000-01-01'
  const to = object.closedTo ?? '9999-12-31'
  return from <= date && date <= to
}

export const effectiveLimit = (
  values: number[][],
  category: number
): number | null => {
  if (category < 1 || values.length === 0) return null
  const limits = values.map((list) => list[category - 1] ?? UNLIMITED)
  if (limits.some((limit) => limit === UNLIMITED)) return null
  return Math.max(...limits)
}

type CountedBooking = {
  date: string
  category: number | null
  endsAt: Date | null
}

export const isUpcoming = (
  booking: { date: string; endsAt: Date | null },
  now: Date,
  today: string
) => (booking.endsAt ? booking.endsAt > now : booking.date >= today)

export type BookingCheck = {
  now: Date
  today: string
  object: BookingObject
  date: string
  dayType: number
  slot: ScheduleSlot | undefined
  times: SlotTimes | null
  rights: AccessRight[]
  slotIsBooked: boolean
  householdBookings: CountedBooking[]
}

export const checkBooking = (
  check: BookingCheck
): booking.BookingErrorReason | null => {
  const { now, today, object, date } = check
  const objectRights = rightsForObject(check.rights, object.id)
  if (objectRights.length === 0) return 'no-access'

  const window = bookingWindow(today, object.horizonDays)
  if (date < window.first || date > window.last) return 'outside-booking-window'

  if (!check.slot || !check.slot.bookable || !check.times) {
    return 'slot-not-bookable'
  }
  if (check.times.startsAt <= now) return 'slot-started'
  if (isObjectClosed(object, date)) return 'object-closed'

  const validRights = rightsValidOn(objectRights, date, check.dayType)
  if (validRights.length === 0) return 'not-allowed-on-date'

  if (check.slotIsBooked) return 'slot-taken'

  const sameCategory = check.householdBookings.filter(
    (b) => b.category === object.category
  )

  const concurrentLimit = effectiveLimit(
    validRights.map((right) => right.concurrentLimits),
    object.category
  )
  if (
    concurrentLimit !== null &&
    sameCategory.filter((b) => isUpcoming(b, now, today)).length >=
      concurrentLimit
  ) {
    return 'concurrent-limit-reached'
  }

  const monthLimit = effectiveLimit(
    validRights.map((right) => right.monthLimits),
    object.category
  )
  if (
    monthLimit !== null &&
    sameCategory.filter((b) => monthOf(b.date) === monthOf(date)).length >=
      monthLimit
  ) {
    return 'month-limit-reached'
  }

  return null
}

type SlotStatusCheck = {
  now: Date
  householdId: number
  slot: ScheduleSlot
  times: SlotTimes
  closed: boolean
  allowed: boolean
  bookedBy: (number | null)[]
}

export const slotStatus = (check: SlotStatusCheck): booking.SlotStatus => {
  if (check.bookedBy.includes(check.householdId)) return 'own'
  if (check.bookedBy.length > 0) return 'taken'
  if (
    !check.slot.bookable ||
    check.times.startsAt <= check.now ||
    check.closed ||
    !check.allowed
  ) {
    return 'unavailable'
  }
  return 'free'
}
