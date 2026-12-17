import { describe, expect, it } from 'vitest'

import { deferralFormSchema } from './invoiceDeferral'

describe('deferralFormSchema', () => {
  it('keeps the Swedish message when endDate is missing', () => {
    // Act
    const result = deferralFormSchema.safeParse({ reason: 'Sjukdom' })

    // Assert
    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ['endDate'],
        message: 'Välj ett förfallodatum',
      }),
    ])
  })
})
