import { Calendar } from '../calendar'
import { ScheduleSlot } from '../types'

const slot = (
  dayNumber: number,
  pass: number,
  start: number
): ScheduleSlot => ({
  areaId: 4,
  dayNumber,
  pass,
  start: start * 60,
  end: (start + 3) * 60,
  bookable: true,
})

describe('Calendar', () => {
  const calendar = new Calendar(
    [slot(1, 1, 10), slot(1, 0, 7), slot(8, 0, 9)],
    [{ raSystem: 3, date: '2026-12-07', dayNumber: 8 }]
  )

  it('uses the weekday when no special day applies', () => {
    expect(calendar.dayType(3, '2026-11-30')).toBe(1)
    expect(calendar.slotsOn(4, 3, '2026-11-30').map((s) => s.pass)).toEqual([
      0, 1,
    ])
  })

  it('uses the special day type for its own system only', () => {
    expect(calendar.dayType(3, '2026-12-07')).toBe(8)
    expect(calendar.dayType(5, '2026-12-07')).toBe(1)
    expect(calendar.slotsOn(4, 3, '2026-12-07').map((s) => s.start)).toEqual([
      9 * 60,
    ])
  })

  it('returns pass times as instants', () => {
    expect(calendar.times(4, 3, '2026-11-30', 1)).toEqual({
      startsAt: new Date('2026-11-30T09:00:00.000Z'),
      endsAt: new Date('2026-11-30T12:00:00.000Z'),
    })
    expect(calendar.times(4, 3, '2026-11-30', 5)).toBeNull()
  })
})
