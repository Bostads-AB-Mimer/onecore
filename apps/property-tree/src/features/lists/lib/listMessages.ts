import { ListsApiError } from '@/services/api/core/listsApiError'

export { ListsApiError }

const GENERIC = 'Något gick fel. Försök igen om en stund.'
const LIST_UNAVAILABLE =
  'Listan kunde inte hämtas just nu. Försök igen om en stund.'

// Fixed texts per reason; the server's own text is never shown.
const MESSAGES: Record<string, string> = {
  'recipient-changed':
    'Mottagaren har ändrats. Kontrollera adressen och försök igen.',
  'no-recipient': 'Ingen mottagare vald.',
  'invalid-email': 'Ange en giltig e-postadress.',
  'list-unavailable': LIST_UNAVAILABLE,
  'parking-spaces-unavailable': LIST_UNAVAILABLE,
}

export const listErrorMessage = (error: unknown): string =>
  (error instanceof ListsApiError && error.reason && MESSAGES[error.reason]) ||
  GENERIC

// sv-SE formats a date as yyyy-mm-dd.
const swedishDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Stockholm',
})

/** Today's date in Sweden (yyyy-mm-dd), matching the date core puts on the list. */
export const swedishToday = (now: Date = new Date()) => swedishDay.format(now)
