import { booking } from '@onecore/types'

const STATUS_BY_REASON: Record<booking.BookingErrorReason, number> = {
  'household-not-found': 404,
  'household-ambiguous': 409,
  'object-not-found': 404,
  'booking-not-found': 404,
  'no-access': 403,
  'not-allowed-on-date': 403,
  'outside-booking-window': 422,
  'slot-not-bookable': 422,
  'slot-started': 422,
  'object-closed': 422,
  'slot-taken': 409,
  'concurrent-limit-reached': 422,
  'month-limit-reached': 422,
  'booking-started': 409,
  busy: 503,
}

const MESSAGE_BY_REASON: Record<booking.BookingErrorReason, string> = {
  'household-not-found': 'No booking household found for the rental object',
  'household-ambiguous':
    'More than one booking household matches the rental object',
  'object-not-found': 'The bookable object does not exist',
  'booking-not-found': 'The booking does not exist for this household',
  'no-access': 'The household has no right to book this object',
  'not-allowed-on-date': 'The household may not book this object on that date',
  'outside-booking-window': 'The date is outside the booking window',
  'slot-not-bookable': 'The pass does not exist or is not bookable that day',
  'slot-started': 'The pass has already started',
  'object-closed': 'The object is closed for booking that date',
  'slot-taken': 'The pass is already booked',
  'concurrent-limit-reached':
    'The household already has the maximum number of upcoming bookings',
  'month-limit-reached':
    'The household has reached its booking limit for that month',
  'booking-started': 'The booking has started and can no longer be cancelled',
  busy: 'The booking system is busy, try again',
}

export class BookingError extends Error {
  readonly reason: booking.BookingErrorReason
  readonly status: number

  constructor(reason: booking.BookingErrorReason) {
    super(MESSAGE_BY_REASON[reason])
    this.name = 'BookingError'
    this.reason = reason
    this.status = STATUS_BY_REASON[reason]
  }

  toResponse(): booking.BookingErrorResponse {
    return { reason: this.reason, message: this.message }
  }
}
