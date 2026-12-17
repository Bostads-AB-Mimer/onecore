import { describe, expect, it } from 'vitest'

import { formatChangedBy } from './formatChangedBy'

describe('formatChangedBy', () => {
  it('names who changed the recipient and when, in Swedish time', () => {
    expect(formatChangedBy('Adam Z', '2026-12-08T13:02:00.000Z')).toMatch(
      /^Ändrad av Adam Z, 8 dec\.? 2026 14:02$/
    )
  })

  it('gives only when, if nobody is named', () => {
    expect(formatChangedBy(null, '2026-12-08T13:02:00.000Z')).toMatch(
      /^Ändrad 8 dec\.? 2026 14:02$/
    )
  })

  it('gives nothing when it is not known when', () => {
    expect(formatChangedBy('Adam Z', null)).toBeNull()
  })
})
