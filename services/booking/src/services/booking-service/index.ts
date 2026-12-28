import KoaRouter from '@koa/router'
import { Context } from 'koa'
import { z } from 'zod'
import {
  generateRouteMetadata,
  logger,
  makeSuccessResponseBody,
} from '@onecore/utilities'
import { booking } from '@onecore/types'
import { registerSchema } from '../../middlewares/swagger-middleware'
import {
  parseRequestBody,
  validationErrorBody,
} from '../../middlewares/parse-request-body'
import { BookingError } from './errors'
import * as service from './service'

const HouseholdParamsSchema = z.object({
  rentalObjectCode: booking.RentalObjectCodeSchema,
})

const SlotsParamsSchema = HouseholdParamsSchema.extend({
  objectId: z.coerce.number().int().positive(),
})

const BookingParamsSchema = HouseholdParamsSchema.extend({
  bookingId: z.coerce.number().int().positive(),
})

const handle = async <T>(
  ctx: Context,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  input: unknown,
  action: (parsed: T) => Promise<void>
) => {
  let parsed: T
  try {
    parsed = schema.parse(input)
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      ctx.status = 400
      ctx.body = validationErrorBody(err)
      return
    }
    throw err
  }

  try {
    await action(parsed)
  } catch (err: unknown) {
    if (!(err instanceof BookingError)) throw err
    ctx.status = err.status
    ctx.body = err.toResponse()
    if (err.reason === 'busy') {
      logger.warn({ reason: err.reason }, 'bookingService.rejected')
    } else {
      logger.info({ reason: err.reason }, 'bookingService.rejected')
    }
  }
}

export const routes = (router: KoaRouter) => {
  registerSchema('BookableObject', booking.BookableObjectSchema)
  registerSchema('Slot', booking.SlotSchema)
  registerSchema('Booking', booking.BookingSchema)
  registerSchema('CreateBookingRequest', booking.CreateBookingRequestSchema)
  registerSchema('BookingErrorResponse', booking.BookingErrorResponseSchema)

  /**
   * @swagger
   * /households/{rentalObjectCode}/bookable-objects:
   *   get:
   *     tags:
   *       - Booking
   *     summary: List the objects a household may book
   *     parameters:
   *       - in: path
   *         name: rentalObjectCode
   *         required: true
   *         schema:
   *           type: string
   *     responses:
   *       200:
   *         description: Objects the household has a booking right to
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/BookableObject'
   *       400:
   *         description: Invalid rental object code
   *       404:
   *         description: No booking household for the rental object (household-not-found)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/BookingErrorResponse'
   *       409:
   *         description: Several households match the rental object (household-ambiguous)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/BookingErrorResponse'
   */
  router.get('/households/:rentalObjectCode/bookable-objects', (ctx) =>
    handle(ctx, HouseholdParamsSchema, ctx.params, async (params) => {
      const objects = await service.getBookableObjects(params.rentalObjectCode)
      ctx.status = 200
      ctx.body = makeSuccessResponseBody(objects, generateRouteMetadata(ctx))
    })
  )

  /**
   * @swagger
   * /households/{rentalObjectCode}/bookable-objects/{objectId}/slots:
   *   get:
   *     tags:
   *       - Booking
   *     summary: List the passes of an object within the booking window
   *     parameters:
   *       - in: path
   *         name: rentalObjectCode
   *         required: true
   *         schema:
   *           type: string
   *       - in: path
   *         name: objectId
   *         required: true
   *         schema:
   *           type: integer
   *       - in: query
   *         name: from
   *         schema:
   *           type: string
   *           format: date
   *       - in: query
   *         name: to
   *         schema:
   *           type: string
   *           format: date
   *     responses:
   *       200:
   *         description: Passes with their status for the household
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/Slot'
   *       400:
   *         description: Invalid parameters
   *       403:
   *         description: The household has no right to the object (no-access)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/BookingErrorResponse'
   *       404:
   *         description: Household or object not found (household-not-found, object-not-found)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/BookingErrorResponse'
   *       409:
   *         description: Several households match the rental object (household-ambiguous)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/BookingErrorResponse'
   */
  router.get(
    '/households/:rentalObjectCode/bookable-objects/:objectId/slots',
    (ctx) =>
      handle(
        ctx,
        z.object({
          params: SlotsParamsSchema,
          query: booking.GetSlotsQuerySchema,
        }),
        { params: ctx.params, query: ctx.query },
        async ({ params, query }) => {
          const slots = await service.getSlots(
            params.rentalObjectCode,
            params.objectId,
            query
          )
          ctx.status = 200
          ctx.body = makeSuccessResponseBody(
            slots,
            generateRouteMetadata(ctx, ['from', 'to'])
          )
        }
      )
  )

  /**
   * @swagger
   * /households/{rentalObjectCode}/bookings:
   *   get:
   *     tags:
   *       - Booking
   *     summary: List the household's upcoming bookings
   *     parameters:
   *       - in: path
   *         name: rentalObjectCode
   *         required: true
   *         schema:
   *           type: string
   *     responses:
   *       200:
   *         description: Bookings that have not ended yet
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/Booking'
   *       400:
   *         description: Invalid rental object code
   *       404:
   *         description: No booking household for the rental object (household-not-found)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/BookingErrorResponse'
   *       409:
   *         description: Several households match the rental object (household-ambiguous)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/BookingErrorResponse'
   *   post:
   *     tags:
   *       - Booking
   *     summary: Book a pass for the household
   *     parameters:
   *       - in: path
   *         name: rentalObjectCode
   *         required: true
   *         schema:
   *           type: string
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/CreateBookingRequest'
   *     responses:
   *       201:
   *         description: The booking was created
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 content:
   *                   $ref: '#/components/schemas/Booking'
   *       400:
   *         description: Invalid request body
   *       403:
   *         description: No right to book the object, or not on that date (no-access, not-allowed-on-date)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/BookingErrorResponse'
   *       404:
   *         description: Household or object not found (household-not-found, object-not-found)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/BookingErrorResponse'
   *       409:
   *         description: The pass is already booked, or the household is ambiguous (slot-taken, household-ambiguous)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/BookingErrorResponse'
   *       422:
   *         description: A booking rule rejected the pass (outside-booking-window, slot-not-bookable, slot-started, object-closed, concurrent-limit-reached, month-limit-reached)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/BookingErrorResponse'
   *       503:
   *         description: Another booking for the same household or pass is in progress (busy)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/BookingErrorResponse'
   */
  router.get('/households/:rentalObjectCode/bookings', (ctx) =>
    handle(ctx, HouseholdParamsSchema, ctx.params, async (params) => {
      const bookings = await service.getHouseholdBookings(
        params.rentalObjectCode
      )
      ctx.status = 200
      ctx.body = makeSuccessResponseBody(bookings, generateRouteMetadata(ctx))
    })
  )

  router.post(
    '/households/:rentalObjectCode/bookings',
    parseRequestBody(booking.CreateBookingRequestSchema),
    (ctx) =>
      handle(
        ctx,
        z.object({
          params: HouseholdParamsSchema,
          body: booking.CreateBookingRequestSchema,
        }),
        { params: ctx.params, body: ctx.request.body },
        async ({ params, body }) => {
          const created = await service.createBooking(
            params.rentalObjectCode,
            body
          )
          ctx.status = 201
          ctx.body = makeSuccessResponseBody(
            created,
            generateRouteMetadata(ctx)
          )
        }
      )
  )

  /**
   * @swagger
   * /households/{rentalObjectCode}/bookings/{bookingId}:
   *   delete:
   *     tags:
   *       - Booking
   *     summary: Cancel one of the household's bookings before it starts
   *     parameters:
   *       - in: path
   *         name: rentalObjectCode
   *         required: true
   *         schema:
   *           type: string
   *       - in: path
   *         name: bookingId
   *         required: true
   *         schema:
   *           type: integer
   *     responses:
   *       204:
   *         description: The booking was cancelled
   *       400:
   *         description: Invalid parameters
   *       404:
   *         description: Household or booking not found (household-not-found, booking-not-found)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/BookingErrorResponse'
   *       409:
   *         description: The booking has started, or the household is ambiguous (booking-started, household-ambiguous)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/BookingErrorResponse'
   */
  router.delete('/households/:rentalObjectCode/bookings/:bookingId', (ctx) =>
    handle(ctx, BookingParamsSchema, ctx.params, async (params) => {
      await service.cancelBooking(params.rentalObjectCode, params.bookingId)
      ctx.status = 204
    })
  )
}
