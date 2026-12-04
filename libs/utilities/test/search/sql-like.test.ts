import { escapeLike } from '../../src/search/sql-like'

describe(escapeLike, () => {
  it('escapes the LIKE metacharacters', () => {
    expect(escapeLike('50%_[a]\\')).toBe('50\\%\\_\\[a]\\\\')
  })

  it('leaves ordinary text unchanged', () => {
    expect(escapeLike('anna.berg@exempel.se')).toBe('anna.berg@exempel.se')
  })
})
