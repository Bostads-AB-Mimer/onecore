import { describe, expect, it } from 'vitest'

import { formatContactSearchName } from './contactSearchName'

describe('formatContactSearchName', () => {
  it('returns the name', () => {
    expect(
      formatContactSearchName({
        contactCode: 'P123456',
        fullName: 'Anna Andersson',
        protectedIdentity: false,
      })
    ).toBe('Anna Andersson')
  })

  it('labels a protected identity instead of showing its empty name', () => {
    expect(
      formatContactSearchName({
        contactCode: 'P123456',
        fullName: '',
        protectedIdentity: true,
      })
    ).toBe('Skyddad identitet')
  })

  it('falls back to the contact code when the name is empty', () => {
    expect(
      formatContactSearchName({
        contactCode: 'P123456',
        fullName: '',
        protectedIdentity: false,
      })
    ).toBe('P123456')
  })
})
