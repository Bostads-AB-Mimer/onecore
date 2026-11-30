import { describe, expect, it } from 'vitest'

import { rentRowPeriodState, todayInStockholm } from './rentRowPeriodState'

const TODAY = '2026-11-27'

describe('rentRowPeriodState', () => {
  it('is ongoing from Fr.o.m. through T.o.m., both days included', () => {
    expect(
      rentRowPeriodState({ from: '2026-11-27', to: '2026-11-30' }, TODAY)
    ).toBe('ongoing')
    expect(
      rentRowPeriodState({ from: '2026-11-01', to: '2026-11-27' }, TODAY)
    ).toBe('ongoing')
  })

  it('is ongoing without T.o.m. or without Fr.o.m.', () => {
    expect(rentRowPeriodState({ from: '2021-04-01', to: null }, TODAY)).toBe(
      'ongoing'
    )
    expect(rentRowPeriodState({ from: null, to: '2027-01-01' }, TODAY)).toBe(
      'ongoing'
    )
  })

  it('is ended after T.o.m. and upcoming before Fr.o.m.', () => {
    expect(
      rentRowPeriodState({ from: '2026-06-15', to: '2026-08-31' }, TODAY)
    ).toBe('ended')
    expect(rentRowPeriodState({ from: '2026-12-01', to: null }, TODAY)).toBe(
      'upcoming'
    )
  })

  it('is sameDate when Fr.o.m. equals T.o.m., whenever that day is', () => {
    expect(
      rentRowPeriodState({ from: '2026-12-01', to: '2026-12-01' }, TODAY)
    ).toBe('sameDate')
    expect(
      rentRowPeriodState({ from: '2026-01-01', to: '2026-01-01' }, TODAY)
    ).toBe('sameDate')
  })
})

describe('todayInStockholm', () => {
  it('gives the Swedish date, also when UTC is still on the day before', () => {
    // 23:30 UTC on 26 November is 00:30 on 27 November in Sweden
    expect(todayInStockholm(new Date('2026-11-26T23:30:00Z'))).toBe(
      '2026-11-27'
    )
  })
})
