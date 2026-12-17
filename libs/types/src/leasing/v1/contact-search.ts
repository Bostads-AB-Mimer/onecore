import { z } from 'zod'

// One hit from the leasing contact search. The roles let a user tell
// contacts with the same name apart without opening each one.
export const ContactSearchHitSchema = z.object({
  contactCode: z.string(),
  // Empty for a protected identity, whose name is never shown.
  fullName: z.string(),
  // Skyddad identitet: lets clients show a label instead of the empty name.
  protectedIdentity: z.boolean(),
  // Holds a current or upcoming housing lease – shown as "Hyresgäst", the
  // same rule as the customer page.
  isTenant: z.boolean(),
  // Stands in the internal parking space queue – shown as "Sökande".
  isParkingSpaceApplicant: z.boolean(),
  // Only a phone number search returns it; keys-portal shows it when present.
  nationalRegistrationNumber: z.string().optional(),
})

export type ContactSearchHit = z.infer<typeof ContactSearchHitSchema>
