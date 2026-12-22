import { slotTimes } from '../calendar'
import {
  bookableObjectIds,
  BookingCheck,
  checkBooking,
  effectiveLimit,
  isObjectClosed,
  pickHousehold,
  slotStatus,
} from '../rules'
import { AccessRight, BookingObject, ScheduleSlot } from '../types'

const now = new Date('2026-12-01T09:00:00.000Z')
const today = '2026-12-01'

const object: BookingObject = {
  id: 12,
  name: 'Tvätt 1',
  unit: 8449,
  raSystem: 3,
  category: 1,
  areaId: 4,
  areaName: 'Tvättstuga',
  horizonDays: 31,
  closedFrom: null,
  closedTo: null,
}

const right: AccessRight = {
  objectIds: [12, 13],
  activeDays: 'ABCDEFGHIJKL',
  blocked: false,
  validFrom: null,
  validTo: null,
  monthLimits: [8, 0, 0, 0, 0, 0],
  concurrentLimits: [2, 0, 0, 0, 0, 0],
}

const slot: ScheduleSlot = {
  areaId: 4,
  dayNumber: 3,
  pass: 1,
  start: 10 * 60,
  end: 13 * 60,
  bookable: true,
}

const check = (overrides: Partial<BookingCheck> = {}): BookingCheck => ({
  now,
  today,
  object,
  date: '2026-12-02',
  dayType: 3,
  slot,
  times: slotTimes('2026-12-02', slot),
  rights: [right],
  slotIsBooked: false,
  householdBookings: [],
  ...overrides,
})

describe('pickHousehold', () => {
  it('reports a missing household', () => {
    expect(pickHousehold([])).toEqual({
      ok: false,
      reason: 'household-not-found',
    })
  })

  it('uses the only match', () => {
    expect(pickHousehold([5])).toEqual({ ok: true, householdId: 5 })
  })

  it('refuses to guess between several matches', () => {
    expect(pickHousehold([5, 6])).toEqual({
      ok: false,
      reason: 'household-ambiguous',
    })
  })
})

describe('effectiveLimit', () => {
  it('uses the category position in the list', () => {
    expect(effectiveLimit([[8, 3, 0, 0, 0, 0]], 2)).toBe(3)
  })

  it('treats zero as unlimited and lets it win', () => {
    expect(effectiveLimit([[2], [0]], 1)).toBeNull()
  })

  it('uses the most generous limit across rights', () => {
    expect(effectiveLimit([[2], [4]], 1)).toBe(4)
  })

  it('has no limit for category 0', () => {
    expect(effectiveLimit([[2]], 0)).toBeNull()
  })
})

describe('bookableObjectIds', () => {
  it('skips blocked and expired rights and removes duplicates', () => {
    expect(
      bookableObjectIds(
        [
          right,
          { ...right, objectIds: [12, 99], blocked: true },
          { ...right, objectIds: [50], validTo: '2026-11-30' },
          { ...right, objectIds: [13, 14] },
        ],
        today
      )
    ).toEqual([12, 13, 14])
  })
})

describe('isObjectClosed', () => {
  it('closes the object between the stop dates', () => {
    const closed = {
      ...object,
      closedFrom: '2026-12-10',
      closedTo: '2026-12-12',
    }
    expect(isObjectClosed(closed, '2026-12-09')).toBe(false)
    expect(isObjectClosed(closed, '2026-12-10')).toBe(true)
    expect(isObjectClosed(closed, '2026-12-13')).toBe(false)
  })
})

describe('checkBooking', () => {
  it('accepts a free pass within the rules', () => {
    expect(checkBooking(check())).toBeNull()
  })

  it('rejects an object the household has no right to', () => {
    expect(
      checkBooking(check({ rights: [{ ...right, objectIds: [13] }] }))
    ).toBe('no-access')
  })

  it('rejects dates outside the booking window', () => {
    expect(checkBooking(check({ date: '2026-11-30' }))).toBe(
      'outside-booking-window'
    )
    expect(checkBooking(check({ date: '2027-01-01' }))).toBe(
      'outside-booking-window'
    )
  })

  it('rejects passes that do not exist or are not bookable', () => {
    expect(checkBooking(check({ slot: undefined, times: null }))).toBe(
      'slot-not-bookable'
    )
    expect(checkBooking(check({ slot: { ...slot, bookable: false } }))).toBe(
      'slot-not-bookable'
    )
  })

  it('rejects a pass that has started', () => {
    expect(
      checkBooking(
        check({
          date: today,
          dayType: 2,
          times: slotTimes(today, { ...slot, start: 9 * 60 }),
        })
      )
    ).toBe('slot-started')
  })

  it('rejects a closed object', () => {
    expect(
      checkBooking(
        check({
          object: { ...object, closedFrom: '2026-12-01', closedTo: null },
        })
      )
    ).toBe('object-closed')
  })

  it('rejects a day type the right does not cover', () => {
    expect(
      checkBooking(check({ rights: [{ ...right, activeDays: 'ABDEFG' }] }))
    ).toBe('not-allowed-on-date')
  })

  it('rejects a right that is blocked or not yet valid', () => {
    expect(checkBooking(check({ rights: [{ ...right, blocked: true }] }))).toBe(
      'not-allowed-on-date'
    )
    expect(
      checkBooking(check({ rights: [{ ...right, validFrom: '2026-12-03' }] }))
    ).toBe('not-allowed-on-date')
  })

  it('rejects a pass that is already booked', () => {
    expect(checkBooking(check({ slotIsBooked: true }))).toBe('slot-taken')
  })

  it('counts upcoming bookings in the same category', () => {
    const upcoming = {
      date: '2026-12-05',
      category: 1,
      endsAt: new Date('2026-12-05T12:00:00.000Z'),
    }
    expect(
      checkBooking(check({ householdBookings: [upcoming, upcoming] }))
    ).toBe('concurrent-limit-reached')
    expect(
      checkBooking(
        check({ householdBookings: [upcoming, { ...upcoming, category: 3 }] })
      )
    ).toBeNull()
  })

  it('does not count bookings that have ended towards the concurrent limit', () => {
    const ended = {
      date: today,
      category: 1,
      endsAt: new Date('2026-12-01T08:00:00.000Z'),
    }
    expect(
      checkBooking(check({ householdBookings: [ended, ended] }))
    ).toBeNull()
  })

  it('counts every booking in the month towards the month limit', () => {
    const past = {
      date: '2026-12-01',
      category: 1,
      endsAt: new Date('2026-12-01T08:00:00.000Z'),
    }
    expect(
      checkBooking(check({ householdBookings: Array(8).fill(past) }))
    ).toBe('month-limit-reached')
    expect(
      checkBooking(
        check({
          householdBookings: Array(8).fill({ ...past, date: '2026-11-28' }),
        })
      )
    ).toBeNull()
  })
})

describe('slotStatus', () => {
  const base = {
    now,
    householdId: 7,
    slot,
    times: slotTimes('2026-12-02', slot),
    closed: false,
    allowed: true,
    bookedBy: [],
  }

  it('marks own, taken, unavailable and free passes', () => {
    expect(slotStatus({ ...base, bookedBy: [7] })).toBe('own')
    expect(slotStatus({ ...base, bookedBy: [8] })).toBe('taken')
    expect(slotStatus({ ...base, closed: true })).toBe('unavailable')
    expect(slotStatus({ ...base, allowed: false })).toBe('unavailable')
    expect(slotStatus(base)).toBe('free')
  })
})
