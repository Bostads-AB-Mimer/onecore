import { describe, expect, it } from 'vitest'

import { isPersonnummerShaped } from './isPersonnummerShaped'

describe('isPersonnummerShaped', () => {
  it.each([
    '198001011234',
    '19800101-1234',
    '8001011234',
    '800101-1234',
    '800101+1234',
    ' 19800101-1234 ',
  ])('matches %s', (input) => {
    expect(isPersonnummerShaped(input)).toBe(true)
  })

  it.each([
    'P123456',
    '101-001-08-0201/05',
    '12345678901',
    '800101-12345',
    '800101--1234',
    '',
  ])('does not match %s', (input) => {
    expect(isPersonnummerShaped(input)).toBe(false)
  })
})
