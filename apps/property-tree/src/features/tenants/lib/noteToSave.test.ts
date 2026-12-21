import { describe, expect, it } from 'vitest'

import { noteToSave } from './noteToSave'

const input = {
  contactCode: 'P123456',
  content: '  Ringde om nycklar  ',
  signature: 'KARLIN',
}

describe('noteToSave', () => {
  it('signs the trimmed note with the signature', () => {
    // Act
    const result = noteToSave(input)

    // Assert
    expect(result).toEqual({
      contactCode: 'P123456',
      content: 'Ringde om nycklar',
      author: 'KARLIN',
    })
  })

  it.each([
    ['there is no signature', { signature: undefined }],
    ['the signature is empty', { signature: '' }],
    ['there is no contact', { contactCode: undefined }],
    ['the text is blank', { content: '   ' }],
  ])('returns null when %s', (_, override) => {
    // Act
    const result = noteToSave({ ...input, ...override })

    // Assert
    expect(result).toBeNull()
  })
})
