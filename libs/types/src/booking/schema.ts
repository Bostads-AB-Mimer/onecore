import { z } from 'zod'

export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a date in YYYY-MM-DD format')
  .refine(
    (value) =>
      !Number.isNaN(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value,
    'Expected an existing calendar date'
  )

export const BookableObjectSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  areaId: z.number().int(),
  areaName: z.string(),
  category: z.number().int(),
})

export const SlotStatusSchema = z.enum(['free', 'own', 'taken', 'unavailable'])

export const SlotSchema = z.object({
  date: IsoDateSchema,
  pass: z.number().int(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  status: SlotStatusSchema,
})

export const BookingSchema = z.object({
  id: z.number().int(),
  objectId: z.number().int(),
  objectName: z.string(),
  date: IsoDateSchema,
  pass: z.number().int(),
  startsAt: z.string().datetime().nullable(),
  endsAt: z.string().datetime().nullable(),
})

export const RentalObjectCodeSchema = z
  .string()
  .regex(
    /^\d{3}-\d{2}[\d\p{L}]-\d{2}-\d{4}$/u,
    'Expected a rental object code like 123-456-78-0001'
  )

export const CreateBookingRequestSchema = z.object({
  objectId: z.number().int().positive(),
  date: IsoDateSchema,
  pass: z.number().int().min(0),
})

export const GetSlotsQuerySchema = z.object({
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
})

export const BookingErrorReasonSchema = z.enum([
  'household-not-found',
  'household-ambiguous',
  'object-not-found',
  'booking-not-found',
  'no-access',
  'not-allowed-on-date',
  'outside-booking-window',
  'slot-not-bookable',
  'slot-started',
  'object-closed',
  'slot-taken',
  'concurrent-limit-reached',
  'month-limit-reached',
  'booking-started',
  'busy',
])

export const BookingErrorResponseSchema = z.object({
  reason: BookingErrorReasonSchema,
  message: z.string(),
})
