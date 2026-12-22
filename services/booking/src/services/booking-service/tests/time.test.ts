import {
  addDays,
  datesBetween,
  isoWeekday,
  localDate,
  localTimestamp,
  localToInstant,
} from '../time'

describe('localToInstant', () => {
  it('converts Stockholm winter time to UTC', () => {
    expect(localToInstant('2026-12-01', 7 * 60).toISOString()).toBe(
      '2026-12-01T06:00:00.000Z'
    )
  })

  it('converts Stockholm summer time to UTC', () => {
    expect(localToInstant('2026-07-01', 7 * 60).toISOString()).toBe(
      '2026-07-01T05:00:00.000Z'
    )
  })

  it('rolls past midnight into the next day', () => {
    expect(localToInstant('2026-12-01', 26 * 60).toISOString()).toBe(
      '2026-12-02T01:00:00.000Z'
    )
  })
})

describe('localDate and localTimestamp', () => {
  it('uses the Stockholm date, not the UTC date', () => {
    const instant = new Date('2026-12-01T23:30:00.000Z')
    expect(localDate(instant)).toBe('2026-12-02')
    expect(localTimestamp(instant)).toBe('20261202003000')
  })
})

describe('date arithmetic', () => {
  it('adds days across month ends', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
  })

  it('numbers weekdays Monday 1 to Sunday 7', () => {
    expect(isoWeekday('2026-11-30')).toBe(1)
    expect(isoWeekday('2026-12-06')).toBe(7)
  })

  it('lists every date in a range', () => {
    expect(datesBetween('2026-12-30', '2027-01-01')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ])
  })
})
