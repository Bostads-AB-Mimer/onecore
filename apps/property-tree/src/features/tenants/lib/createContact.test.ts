import { describe, expect, it } from 'vitest'

import { createContactFormSchema } from './createContact'

// Skatteverket's published test personnummer, not a real person
const validInput = {
  withApplicationProfile: true,
  waitingLists: [],
  nationalId: '19121212-1212',
  firstName: 'Test',
  lastName: 'Testsson',
  street: 'Testgatan 1',
  zipCode: '72211',
  city: 'Västerås',
  emailAddress: 'test@example.com',
  phoneNumber: '0701234567',
  applicationProfile: {
    numAdults: '1',
    numChildren: '0',
    housingType: 'RENTAL',
    landlord: 'Testvärden AB',
    housingReference: {},
  },
}

const messageAt = (input: unknown, path: string) => {
  const result = createContactFormSchema.safeParse(input)
  return result.error?.issues.find((issue) => issue.path.join('.') === path)
    ?.message
}

describe('createContactFormSchema', () => {
  it.each([
    [
      'numAdults is not a number',
      { numAdults: 'abc' },
      'applicationProfile.numAdults',
      'Ange antal vuxna',
    ],
    [
      'housingType is missing',
      { housingType: undefined },
      'applicationProfile.housingType',
      'Välj boendeform',
    ],
    [
      'landlord is empty for a rental',
      { landlord: '' },
      'applicationProfile.landlord',
      'Ange hyresvärd',
    ],
  ])('keeps the Swedish message when %s', (_label, profile, path, message) => {
    // Arrange
    const input = {
      ...validInput,
      applicationProfile: { ...validInput.applicationProfile, ...profile },
    }

    // Act
    const actual = messageAt(input, path)

    // Assert
    expect(actual).toBe(message)
  })
})
