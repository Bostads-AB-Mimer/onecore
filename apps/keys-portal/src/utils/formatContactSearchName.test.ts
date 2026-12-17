import { describe, it, expect } from 'vitest'

import { formatContactSearchName } from '@/utils/formatContactSearchName'

describe('formatContactSearchName', () => {
  it('returns the name', () => {
    expect(
      formatContactSearchName({
        fullName: 'Anna Andersson',
        protectedIdentity: false,
      })
    ).toBe('Anna Andersson')
  })

  it('labels a protected identity instead of showing its empty name', () => {
    expect(
      formatContactSearchName({ fullName: '', protectedIdentity: true })
    ).toBe('Skyddad identitet')
  })

  it('falls back when the name is empty or missing', () => {
    expect(
      formatContactSearchName({ fullName: '', protectedIdentity: false })
    ).toBe('Okänt namn')
    expect(
      formatContactSearchName({ fullName: null, protectedIdentity: false })
    ).toBe('Okänt namn')
  })
})
