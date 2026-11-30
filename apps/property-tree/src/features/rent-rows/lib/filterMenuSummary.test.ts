import { describe, expect, it } from 'vitest'

import { filterMenuSummary } from './filterMenuSummary'

const options = [
  { label: 'Gällande', value: 'current' },
  { label: 'Kommande', value: 'upcoming' },
  { label: 'Uppsagd', value: 'about-to-end' },
  { label: 'Upphört', value: 'ended' },
] as const

describe('filterMenuSummary', () => {
  it('shows the empty label when nothing is chosen', () => {
    expect(filterMenuSummary(options, [], 'Standard')).toBe('Standard')
  })

  it('names one or two statuses in the menu order', () => {
    expect(
      filterMenuSummary(options, ['upcoming', 'current'], 'Standard')
    ).toBe('Gällande, Kommande')
  })

  it('names two and counts the rest', () => {
    expect(
      filterMenuSummary(
        options,
        ['ended', 'current', 'about-to-end'],
        'Standard'
      )
    ).toBe('Gällande, Uppsagd +1')
  })

  it('says Alla when every status is chosen', () => {
    expect(
      filterMenuSummary(
        options,
        ['current', 'upcoming', 'about-to-end', 'ended'],
        'Standard'
      )
    ).toBe('Alla')
  })
})
