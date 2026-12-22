import {
  buildRaStamp,
  dayTypeLetter,
  fromRcoDate,
  isUnsetRcoDate,
  parseLimitList,
  parseNumberList,
  parseOptions,
  positiveIntegerOption,
  slotMinutes,
  toRcoDate,
} from '../adapters/rco/format'

describe('RCO dates', () => {
  it('converts between ISO and RCO dates', () => {
    expect(toRcoDate('2026-12-01')).toBe('20261201')
    expect(fromRcoDate('20261201')).toBe('2026-12-01')
  })

  it('treats 0 and empty values as no date', () => {
    expect(fromRcoDate('0')).toBeNull()
    expect(fromRcoDate('')).toBeNull()
    expect(fromRcoDate(null)).toBeNull()
  })

  it('ignores values that are not eight digits', () => {
    expect(fromRcoDate('2026-12-01')).toBeNull()
  })

  it('tells unset dates apart from unreadable ones', () => {
    expect(isUnsetRcoDate('0')).toBe(true)
    expect(isUnsetRcoDate(' ')).toBe(true)
    expect(isUnsetRcoDate(null)).toBe(true)
    expect(isUnsetRcoDate('2026-12-01')).toBe(false)
  })
})

describe('parseNumberList', () => {
  it('reads comma lists with a trailing comma', () => {
    expect(parseNumberList('13,12,187,188,')).toEqual([13, 12, 187, 188])
    expect(parseNumberList('8,0,0,0,0,0,')).toEqual([8, 0, 0, 0, 0, 0])
  })

  it('returns an empty list for missing values', () => {
    expect(parseNumberList(null)).toEqual([])
  })
})

describe('parseLimitList', () => {
  it('keeps every position so categories stay in place', () => {
    expect(parseLimitList('8,,3,0,0,0,').slice(0, 6)).toEqual([
      8, 0, 3, 0, 0, 0,
    ])
  })
})

describe('parseOptions', () => {
  it('reads option strings separated by the currency sign', () => {
    const options = parseOptions(
      '¤wDayBookCount=31¤bName=Tvättstuga¤wStopDateBegin=20241014¤wStopDateEnd='
    )
    expect(positiveIntegerOption(options, 'wDayBookCount')).toBe(31)
    expect(options.get('bName')).toBe('Tvättstuga')
    expect(options.get('wStopDateBegin')).toBe('20241014')
    expect(options.get('wStopDateEnd')).toBe('')
  })

  it('ignores options that are missing or not positive', () => {
    const options = parseOptions('¤wDayBookCount=0')
    expect(positiveIntegerOption(options, 'wDayBookCount')).toBeNull()
    expect(positiveIntegerOption(options, 'missing')).toBeNull()
  })
})

describe('slotMinutes', () => {
  it('returns minutes since midnight', () => {
    expect(slotMinutes(7, 0, 10, 0)).toEqual({ start: 420, end: 600 })
  })

  it('moves an end time past midnight to the next day', () => {
    expect(slotMinutes(22, 0, 2, 0)).toEqual({ start: 1320, end: 1560 })
    expect(slotMinutes(20, 0, 0, 0)).toEqual({ start: 1200, end: 1440 })
  })
})

describe('day types and stamps', () => {
  it('maps day numbers to Activedays letters', () => {
    expect(dayTypeLetter(1)).toBe('A')
    expect(dayTypeLetter(7)).toBe('G')
    expect(dayTypeLetter(12)).toBe('L')
  })

  it('builds an RaStamp with the same creator and changer', () => {
    expect(buildRaStamp('20261201120000', 'ONECORE')).toBe(
      '/20261201120000/ONECORE/20261201120000/ONECORE'
    )
  })
})
