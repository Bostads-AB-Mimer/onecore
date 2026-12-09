import { describe, expect, it } from 'vitest'

import { listErrorMessage, ListsApiError, swedishToday } from './listMessages'

describe('listErrorMessage', () => {
  it('says the recipient changed when a colleague saved another one', () => {
    expect(listErrorMessage(new ListsApiError(409, 'recipient-changed'))).toBe(
      'Mottagaren har ändrats. Kontrollera adressen och försök igen.'
    )
  })

  it('says no recipient is chosen', () => {
    expect(listErrorMessage(new ListsApiError(409, 'no-recipient'))).toBe(
      'Ingen mottagare vald.'
    )
  })

  it('says the address is not valid', () => {
    expect(listErrorMessage(new ListsApiError(400, 'invalid-email'))).toBe(
      'Ange en giltig e-postadress.'
    )
  })

  it.each(['list-unavailable', 'parking-spaces-unavailable'])(
    'says the list could not be read (%s)',
    (reason) => {
      expect(listErrorMessage(new ListsApiError(500, reason))).toBe(
        'Listan kunde inte hämtas just nu. Försök igen om en stund.'
      )
    }
  )

  it('never shows the server text for anything else', () => {
    expect(
      listErrorMessage(new ListsApiError(500, 'send-failed', 'Could not send'))
    ).toBe('Något gick fel. Försök igen om en stund.')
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
