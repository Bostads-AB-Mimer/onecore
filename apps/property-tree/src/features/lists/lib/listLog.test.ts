import { describe, expect, it } from 'vitest'

import { describeChange, formatLogDate } from './listLog'

describe('formatLogDate', () => {
  it('shows the time in Swedish time', () => {
    // 13:02 UTC is 14:02 in Sweden in December.
    expect(formatLogDate('2026-12-09T13:02:00.000Z')).toBe('9 dec. 2026 14:02')
  })
})

describe('describeChange', () => {
  it('calls the first recipient added', () => {
    expect(
      describeChange({
        event: 'recipient-changed',
        previousRecipient: null,
        recipient: 'a@exempel.se',
        rowCount: null,
      })
    ).toEqual({ title: 'Mottagare tillagd', detail: 'a@exempel.se' })
  })

  it('shows the address before and after a change', () => {
    expect(
      describeChange({
        event: 'recipient-changed',
        previousRecipient: 'a@exempel.se',
        recipient: 'b@exempel.se',
        rowCount: null,
      })
    ).toEqual({
      title: 'Mottagare ändrad',
      detail: 'a@exempel.se → b@exempel.se',
    })
  })
})

describe('describeChange for a sent list', () => {
  it('shows who it went to and how many rows', () => {
    expect(
      describeChange({
        event: 'sent',
        previousRecipient: null,
        recipient: 'a@exempel.se',
        rowCount: 42,
      })
    ).toEqual({
      title: 'Lista skickad',
      detail: 'Till a@exempel.se · 42 rader',
    })
  })

  it('says rad for a single row', () => {
    expect(
      describeChange({
        event: 'sent',
        previousRecipient: null,
        recipient: 'a@exempel.se',
        rowCount: 1,
      }).detail
    ).toBe('Till a@exempel.se · 1 rad')
  })
})
