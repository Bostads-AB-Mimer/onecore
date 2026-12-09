import { ApiError } from '@/services/api/core/apiError'
import type { ListErrorReason } from '@/services/api/core/listsService'

const GENERIC = 'Något gick fel. Försök igen om en stund.'

// Fixed texts per reason; the server's own text is never shown.
const MESSAGES: Partial<Record<ListErrorReason, string>> = {
  'recipient-changed':
    'Mottagaren har ändrats. Kontrollera adressen och försök igen.',
  'no-recipient': 'Ingen mottagare vald.',
  'invalid-email': 'Ange en giltig e-postadress.',
  // The e-mail service failed or didn't answer: the list may have gone out.
  'send-failed':
    'Det är oklart om listan skickades. Kontrollera med mottagaren innan du skickar igen.',
}

const isListErrorReason = (code: string): code is ListErrorReason =>
  code in MESSAGES

export const listErrorMessage = (error: unknown): string =>
  (error instanceof ApiError &&
    error.code &&
    isListErrorReason(error.code) &&
    MESSAGES[error.code]) ||
  GENERIC

// sv-SE formats a date as yyyy-mm-dd.
const swedishDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Stockholm',
})

/** Today's date in Sweden (yyyy-mm-dd), matching the date core puts on the list. */
export const swedishToday = (now: Date = new Date()) => swedishDay.format(now)
