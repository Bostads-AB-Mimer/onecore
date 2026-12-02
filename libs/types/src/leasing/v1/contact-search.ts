import { z } from 'zod'

// One hit from the leasing contact search. The roles let a user tell
// contacts with the same name apart without opening each one.
export const ContactSearchHitSchema = z.object({
  contactCode: z.string(),
  fullName: z.string(),
  // Holds (or has held) a lease as lease holder – shown as "Hyresgäst".
  isTenant: z.boolean(),
  // Stands in the internal parking space queue – shown as "Sökande".
  isParkingSpaceApplicant: z.boolean(),
  // Only a phone number search returns it; keys-portal shows it when present.
  nationalRegistrationNumber: z.string().optional(),
})

export type ContactSearchHit = z.infer<typeof ContactSearchHitSchema>
