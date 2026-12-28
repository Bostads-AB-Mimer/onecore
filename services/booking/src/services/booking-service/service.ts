import { Knex } from 'knex'
import { booking } from '@onecore/types'
import Config from '../../common/config'
import * as rco from './adapters/rco'
import { buildRaStamp } from './adapters/rco/format'
import { Calendar, slotTimes } from './calendar'
import { BookingError } from './errors'
import {
  bookableObjectIds,
  bookingWindow,
  checkBooking,
  isObjectClosed,
  isUpcoming,
  pickHousehold,
  rightsForObject,
  rightsValidOn,
  slotStatus,
} from './rules'
import { addDays, datesBetween, localDate, localTimestamp } from './time'
import { BookingObject, HouseholdBooking } from './types'

type Place = { areaId: number | null; raSystem: number | null }

const distinct = (values: (number | null)[]) => [
  ...new Set(values.filter((value): value is number => value !== null)),
]

const latestDate = (first: string, bookings: HouseholdBooking[]) =>
  bookings.reduce((last, b) => (b.date > last ? b.date : last), first)

const firstOfMonth = (date: string) => `${date.slice(0, 7)}-01`

const resolveHousehold = async (rentalObjectCode: string): Promise<number> => {
  const result = pickHousehold(await rco.getHouseholdIds(rentalObjectCode))
  if (!result.ok) throw new BookingError(result.reason)
  return result.householdId
}

const getObject = async (
  objectId: number,
  conn?: Knex
): Promise<BookingObject> => {
  const [object] = await rco.getObjects([objectId], conn)
  if (!object) throw new BookingError('object-not-found')
  return object
}

const loadCalendar = async (
  places: Place[],
  from: string,
  to: string,
  conn?: Knex
) => {
  const schedule = await rco.getSchedules(
    distinct(places.map((p) => p.areaId)),
    conn
  )
  const specialDays = await rco.getSpecialDays(
    distinct(places.map((p) => p.raSystem)),
    from,
    to,
    conn
  )
  return new Calendar(schedule, specialDays)
}

const bookingTimes = (b: HouseholdBooking, calendar: Calendar) =>
  b.areaId !== null && b.raSystem !== null
    ? calendar.times(b.areaId, b.raSystem, b.date, b.pass)
    : null

export const getBookableObjects = async (
  rentalObjectCode: string,
  now = new Date()
): Promise<booking.BookableObject[]> => {
  const householdId = await resolveHousehold(rentalObjectCode)
  const rights = await rco.getAccessRights(householdId)
  const objects = await rco.getObjects(
    bookableObjectIds(rights, localDate(now))
  )
  return objects
    .map(({ id, name, areaId, areaName, category }) => ({
      id,
      name,
      areaId,
      areaName,
      category,
    }))
    .sort(
      (a, b) =>
        a.areaName.localeCompare(b.areaName, 'sv') ||
        a.name.localeCompare(b.name, 'sv')
    )
}

export const getSlots = async (
  rentalObjectCode: string,
  objectId: number,
  query: booking.GetSlotsQuery,
  now = new Date()
): Promise<booking.Slot[]> => {
  const householdId = await resolveHousehold(rentalObjectCode)
  const [rights, object] = await Promise.all([
    rco.getAccessRights(householdId),
    getObject(objectId),
  ])
  const objectRights = rightsForObject(rights, object.id)
  if (objectRights.length === 0) throw new BookingError('no-access')

  const window = bookingWindow(localDate(now), object.horizonDays)
  const first =
    query.from && query.from > window.first ? query.from : window.first
  const last = query.to && query.to < window.last ? query.to : window.last
  if (first > last) return []

  const [calendar, bookings] = await Promise.all([
    loadCalendar([object], first, last),
    rco.getObjectBookings(object.id, first, last),
  ])

  return datesBetween(first, last).flatMap((date) => {
    const dayType = calendar.dayType(object.raSystem, date)
    const allowed = rightsValidOn(objectRights, date, dayType).length > 0
    const closed = isObjectClosed(object, date)
    return calendar
      .slotsOn(object.areaId, object.raSystem, date)
      .map((slot) => {
        const times = slotTimes(date, slot)
        return {
          date,
          pass: slot.pass,
          startsAt: times.startsAt.toISOString(),
          endsAt: times.endsAt.toISOString(),
          status: slotStatus({
            now,
            householdId,
            slot,
            times,
            closed,
            allowed,
            bookedBy: bookings
              .filter((b) => b.date === date && b.pass === slot.pass)
              .map((b) => b.householdId),
          }),
        }
      })
  })
}

export const getHouseholdBookings = async (
  rentalObjectCode: string,
  now = new Date()
): Promise<booking.Booking[]> => {
  const householdId = await resolveHousehold(rentalObjectCode)
  const today = localDate(now)
  const yesterday = addDays(today, -1)
  const bookings = await rco.getHouseholdBookings(householdId, yesterday)
  const calendar = await loadCalendar(
    bookings,
    yesterday,
    latestDate(yesterday, bookings)
  )

  return bookings
    .flatMap((b) => {
      const times = bookingTimes(b, calendar)
      const upcoming = isUpcoming(
        { date: b.date, endsAt: times?.endsAt ?? null },
        now,
        today
      )
      return upcoming
        ? [
            {
              id: b.id,
              objectId: b.objectId,
              objectName: b.objectName,
              date: b.date,
              pass: b.pass,
              startsAt: times?.startsAt.toISOString() ?? null,
              endsAt: times?.endsAt.toISOString() ?? null,
            },
          ]
        : []
    })
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (a.startsAt ?? '').localeCompare(b.startsAt ?? '') ||
        a.pass - b.pass
    )
}

export const createBooking = async (
  rentalObjectCode: string,
  { objectId, date, pass }: booking.CreateBookingRequest,
  now = new Date()
): Promise<booking.Booking> => {
  const householdId = await resolveHousehold(rentalObjectCode)

  try {
    return await rco.inLockedTransaction(
      [
        `onecore-booking:household:${householdId}`,
        `onecore-booking:slot:${objectId}:${date}:${pass}`,
      ],
      Config.rco.lockTimeoutMs,
      async (trx) => {
        const today = localDate(now)
        const yesterday = addDays(today, -1)
        const countFrom =
          firstOfMonth(date) < yesterday ? firstOfMonth(date) : yesterday

        const rights = await rco.getAccessRights(householdId, trx)
        const object = await getObject(objectId, trx)
        const householdBookings = await rco.getHouseholdBookings(
          householdId,
          countFrom,
          trx
        )
        const objectBookings = await rco.getObjectBookings(
          objectId,
          date,
          date,
          trx
        )
        const calendar = await loadCalendar(
          [object, ...householdBookings],
          countFrom,
          latestDate(date, householdBookings),
          trx
        )

        const slot = calendar.slotOn(object.areaId, object.raSystem, date, pass)
        const times = slot ? slotTimes(date, slot) : null
        const rejection = checkBooking({
          now,
          today,
          object,
          date,
          dayType: calendar.dayType(object.raSystem, date),
          slot,
          times,
          rights,
          slotIsBooked: objectBookings.some((b) => b.pass === pass),
          householdBookings: householdBookings.map((b) => ({
            date: b.date,
            category: b.category,
            endsAt: bookingTimes(b, calendar)?.endsAt ?? null,
          })),
        })
        if (rejection || !times) {
          throw new BookingError(rejection ?? 'slot-not-bookable')
        }

        const id = await rco.insertBooking(
          {
            unit: object.unit,
            objectId,
            householdId,
            date,
            pass,
            raStamp: buildRaStamp(localTimestamp(now), Config.rco.stampUser),
          },
          trx
        )

        const slotRows = await rco.getObjectBookings(objectId, date, date, trx)
        if (slotRows.filter((b) => b.pass === pass).length > 1) {
          throw new BookingError('slot-taken')
        }

        return {
          id,
          objectId,
          objectName: object.name,
          date,
          pass,
          startsAt: times.startsAt.toISOString(),
          endsAt: times.endsAt.toISOString(),
        }
      }
    )
  } catch (err: unknown) {
    if (err instanceof rco.LockNotGrantedError) throw new BookingError('busy')
    throw err
  }
}

export const cancelBooking = async (
  rentalObjectCode: string,
  bookingId: number,
  now = new Date()
): Promise<void> => {
  const householdId = await resolveHousehold(rentalObjectCode)
  const existing = await rco.getBooking(bookingId)
  if (!existing || existing.householdId !== householdId) {
    throw new BookingError('booking-not-found')
  }

  const [object] = await rco.getObjects([existing.objectId])
  const times = object
    ? (await loadCalendar([object], existing.date, existing.date)).times(
        object.areaId,
        object.raSystem,
        existing.date,
        existing.pass
      )
    : null
  const started = times
    ? times.startsAt <= now
    : existing.date <= localDate(now)
  if (started || !rco.isUnstarted(existing)) {
    throw new BookingError('booking-started')
  }

  const deleted = await rco.deleteUnstartedBooking(bookingId, householdId)
  if (deleted === 0) {
    const current = await rco.getBooking(bookingId)
    throw new BookingError(current ? 'booking-started' : 'booking-not-found')
  }
}
