import { leasing } from '@onecore/types'
import { z } from 'zod'

export const ContactSearchAddressSchema = z.object({
  street: z.string().nullable(),
  postalCode: z.string().nullable(),
  city: z.string().nullable(),
})

// A contact search hit with its address, so a user can tell contacts with
// the same name apart. The address is null for a protected identity, for a
// contact the contacts service has no address for, and when the contacts
// service could not be reached.
export const ContactSearchResultSchema =
  leasing.v1.ContactSearchHitSchema.extend({
    address: ContactSearchAddressSchema.nullable(),
  })

export type ContactSearchAddress = z.infer<typeof ContactSearchAddressSchema>
export type ContactSearchResult = z.infer<typeof ContactSearchResultSchema>
