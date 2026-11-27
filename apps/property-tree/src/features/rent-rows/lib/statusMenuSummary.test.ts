import { describe, expect, it } from 'vitest'

import { statusMenuSummary } from './statusMenuSummary'

const options = [
  { label: 'Gällande', value: 'current' },
  { label: 'Kommande', value: 'upcoming' },
  { label: 'Uppsagd', value: 'about-to-end' },
  { label: 'Upphört', value: 'ended' },
] as const

describe('statusMenuSummary', () => {
  it('says Standard when nothing is chosen', () => {
    expect(statusMenuSummary(options, [])).toBe('Standard')
  })

  it('names one or two statuses in the menu order', () => {
    expect(statusMenuSummary(options, ['upcoming', 'current'])).toBe(
      'Gällande, Kommande'
    )
  })

  it('names two and counts the rest', () => {
    expect(
      statusMenuSummary(options, ['ended', 'current', 'about-to-end'])
    ).toBe('Gällande, Uppsagd +1')
  })

  it('says Alla when every status is chosen', () => {
    expect(
      statusMenuSummary(options, [
        'current',
        'upcoming',
        'about-to-end',
        'ended',
      ])
    ).toBe('Alla')
  })
})
