import { describe, expect, it } from 'vitest'

import { recipientStatusLabel } from './communicationLabels'

describe('recipientStatusLabel', () => {
  it('labels a logged call as an attempt, not as delivered', () => {
    expect(recipientStatusLabel('delivered', 'call')).toBe('Uppringningsförsök')
  })

  it('keeps the normal label for other channels', () => {
    expect(recipientStatusLabel('delivered', 'sms')).toBe('Levererat')
    expect(recipientStatusLabel('delivered', 'my-pages')).toBe('Levererat')
  })

  it('keeps the normal label for a call in another status', () => {
    expect(recipientStatusLabel('failed', 'call')).toBe('Misslyckades')
  })
})
