import { describe, expect, it } from 'vitest'

import { LIST_CARDS } from './listDefinitions'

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
