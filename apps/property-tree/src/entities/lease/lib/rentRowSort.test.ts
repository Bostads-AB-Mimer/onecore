import { describe, expect, it } from 'vitest'

import { nextRentRowSort } from './rentRowSort'

describe('nextRentRowSort', () => {
  it('sorts a new column ascending', () => {
    // Act
    const next = nextRentRowSort({ sort: undefined, dir: 'asc' }, 'amount')

    // Assert
    expect(next).toEqual({ sort: 'amount', dir: 'asc' })
  })

  it('turns the sorted column to descending, then back to ascending', () => {
    // Act
    const once = nextRentRowSort({ sort: 'amount', dir: 'asc' }, 'amount')
    const twice = nextRentRowSort(once, 'amount')

    // Assert
    expect(once).toEqual({ sort: 'amount', dir: 'desc' })
    expect(twice).toEqual({ sort: 'amount', dir: 'asc' })
  })

  it('starts ascending on another column even when the current is descending', () => {
    // Act
    const next = nextRentRowSort({ sort: 'amount', dir: 'desc' }, 'to')

    // Assert
    expect(next).toEqual({ sort: 'to', dir: 'asc' })
  })
})
