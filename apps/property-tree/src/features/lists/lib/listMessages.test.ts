import { describe, expect, it } from 'vitest'

import { ApiError } from '@/services/api/core/apiError'

import { listErrorMessage, swedishToday } from './listMessages'

const failure = (status: number, reason?: string, text = 'Server text') =>
  new ApiError(status, text, reason)

describe('listErrorMessage', () => {
  it('says the recipient changed when a colleague saved another one', () => {
    expect(listErrorMessage(failure(409, 'recipient-changed'))).toBe(
      'Mottagaren har ändrats. Kontrollera adressen och försök igen.'
    )
  })

  it('says no recipient is chosen', () => {
    expect(listErrorMessage(failure(409, 'no-recipient'))).toBe(
      'Ingen mottagare vald.'
    )
  })

  it('says the address is not valid', () => {
    expect(listErrorMessage(failure(400, 'invalid-email'))).toBe(
      'Ange en giltig e-postadress.'
    )
  })

  it('says it is unclear whether the list was sent when sending failed', () => {
    expect(listErrorMessage(failure(500, 'send-failed'))).toBe(
      'Det är oklart om listan skickades. Kontrollera med mottagaren innan du skickar igen.'
    )
  })

  it('never shows the server text for anything else', () => {
    expect(
      listErrorMessage(failure(500, 'parking-spaces-unavailable', 'Boom'))
    ).toBe('Något gick fel. Försök igen om en stund.')
    expect(listErrorMessage(failure(500, undefined, 'Boom'))).toBe(
      'Något gick fel. Försök igen om en stund.'
    )
    expect(listErrorMessage(new Error('TypeError: x is undefined'))).toBe(
      'Något gick fel. Försök igen om en stund.'
    )
  })
})

describe('swedishToday', () => {
  it('gives the Swedish date just after midnight, not the UTC date', () => {
    expect(swedishToday(new Date('2026-12-08T23:30:00Z'))).toBe('2026-12-09')
  })
})
