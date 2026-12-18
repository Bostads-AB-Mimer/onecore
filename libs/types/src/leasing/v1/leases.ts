import z from 'zod'

export const GetLeasesStatusSchema = z.enum([
  'current',
  'upcoming',
  'about-to-end',
  'ended',
  'pending-signature',
  'preliminary-terminated',
  'not-sent',
])

export const FilterLeasesQueryParamsSchema = z.object({
  status: z
    .string()
    .nonempty()
    .describe(
      `Comma-separated list of statuses to include leases by. Valid values are ${GetLeasesStatusSchema.options.join(', ')}. Default is all statuses.`
    )
    .refine(
      (value) =>
        value
          .split(',')
          .every((v) => GetLeasesStatusSchema.safeParse(v.trim()).success),
      {
        message: `Status must be one or more of ${GetLeasesStatusSchema.options.join(', ')}`,
      }
    )
    .transform((value) =>
      value
        .split(',')
        .map((v) => v.trim() as z.infer<typeof GetLeasesStatusSchema>)
    )
    .optional(),
})

export const GetLeasesOptionsSchema = FilterLeasesQueryParamsSchema

export const GetLeasesByContactCodeOptionsSchema =
  GetLeasesOptionsSchema.extend({
    includeSubletLeases: z
      .enum(['true', 'false'])
      .default('false')
      .describe(
        'Also return leases where the contact is the current sublet tenant (andrahandshyresgäst).'
      )
      .transform((value) => value === 'true'),
  })

export const PreliminaryTerminateLeaseRequestSchema = z.object({
  contactCode: z.string(),
  lastDebitDate: z.string().datetime(),
  desiredMoveDate: z.string().datetime(),
  reason: z.string().trim().min(1).max(60).default('Uppsägning av hyresgäst'),
})

export const PreliminaryTerminateLeaseResponseSchema = z.object({
  message: z.string(),
})

export const AddLeaseHomeInsuranceRequestSchema = z.object({
  from: z.coerce.date(),
  monthlyAmount: z.number(),
  // Later price changes. Each one ends the previous row the day before and
  // starts a new row with the new amount.
  priceChanges: z
    .array(
      z.object({
        from: z.coerce.date(),
        monthlyAmount: z.number(),
      })
    )
    .optional(),
})

export const CancelLeaseHomeInsuranceRequestSchema = z.object({
  endDate: z.coerce.date(),
})
