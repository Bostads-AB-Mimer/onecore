import { z } from 'zod'
import {
  BookableObjectSchema,
  BookingErrorReasonSchema,
  BookingErrorResponseSchema,
  BookingSchema,
  CreateBookingRequestSchema,
  GetSlotsQuerySchema,
  SlotSchema,
  SlotStatusSchema,
} from './schema'

export type BookableObject = z.infer<typeof BookableObjectSchema>
export type SlotStatus = z.infer<typeof SlotStatusSchema>
export type Slot = z.infer<typeof SlotSchema>
export type Booking = z.infer<typeof BookingSchema>
export type CreateBookingRequest = z.infer<typeof CreateBookingRequestSchema>
export type GetSlotsQuery = z.infer<typeof GetSlotsQuerySchema>
export type BookingErrorReason = z.infer<typeof BookingErrorReasonSchema>
export type BookingErrorResponse = z.infer<typeof BookingErrorResponseSchema>
