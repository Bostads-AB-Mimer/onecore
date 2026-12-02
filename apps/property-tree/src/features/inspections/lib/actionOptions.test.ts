import { describe, expect, it } from 'vitest'

import { buildActionOptions } from './actionOptions'

describe('buildActionOptions', () => {
  it('offers the available actions by name', () => {
    expect(buildActionOptions(['Byte', 'Reparation'], [])).toEqual([
      { value: 'Byte', label: 'Byte' },
      { value: 'Reparation', label: 'Reparation' },
    ])
  })

  it('keeps a selected legacy code after the available actions, with its label', () => {
    expect(buildActionOptions(['Byte'], ['painting'])).toEqual([
      { value: 'Byte', label: 'Byte' },
      { value: 'painting', label: 'Målning' },
    ])
  })

  it('offers nothing while the list is not loaded and nothing is selected', () => {
    expect(buildActionOptions(undefined, [])).toEqual([])
  })

  it('keeps a selected action the type no longer offers', () => {
    expect(buildActionOptions([], ['Slipning'])).toEqual([
      { value: 'Slipning', label: 'Slipning' },
    ])
  })
})
