import { describe, expect, it } from 'vitest'

import { LIST_CARDS, LIST_GROUPS, listFilename } from './listDefinitions'

describe('LIST_CARDS', () => {
  it('shows Securitas first, then the two student lists', () => {
    expect(LIST_CARDS.map((list) => list.id)).toEqual([
      'securitas',
      'student-apartments',
      'student-parking',
    ])
  })

  it('names the student lists after who gets them', () => {
    expect(LIST_CARDS.map((list) => list.title)).toEqual([
      'Securitas',
      'Bostads Västerås – Vakanta studentlägenheter',
      'Bostads Västerås – Vakanta bilplatser studentområde',
    ])
  })

  it('saves each list under the file name core gives it', () => {
    expect(LIST_CARDS.map((list) => list.fileStem)).toEqual([
      'Lediga bilplatser',
      'Studentlagenheter',
      'Studentbilplatser',
    ])
  })
})

describe('LIST_GROUPS', () => {
  it('groups the lists by recipient, Securitas first', () => {
    expect(
      LIST_GROUPS.map(({ group, lists }) => [group, lists.map((l) => l.name)])
    ).toEqual([
      ['Securitas', ['Lediga bilplatser']],
      [
        'Bostads Västerås',
        ['Vakanta studentlägenheter', 'Vakanta bilplatser studentområde'],
      ],
    ])
  })
})

describe('listFilename', () => {
  it('names the file with the Swedish date, as core does', () => {
    // 23:30 UTC on 21 Dec is already 22 Dec in Sweden.
    expect(listFilename(LIST_CARDS[0], new Date('2026-12-21T23:30:00Z'))).toBe(
      'Lediga bilplatser 2026-12-22.xlsx'
    )
  })
})
