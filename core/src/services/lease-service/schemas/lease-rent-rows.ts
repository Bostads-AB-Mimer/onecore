import { leasing } from '@onecore/types'
import z from 'zod'

// A rent row as core answers it: leasing's row with the names and personal
// identity numbers (organisation numbers for companies) of its contacts,
// from the contacts service only. A contact with a protected identity, or one
// the contacts service has no record of, is left out of both lists.
// nationalIds is empty on a lease not yet signed.
export const LeaseRentRowWithContactsSchema =
  leasing.v1.LeaseRentRowListItemSchema.extend({
    contactNames: z.array(z.string()),
    nationalIds: z.array(z.string()),
  })

export const LeaseRentRowsWithContactsResponseSchema =
  leasing.v1.LeaseRentRowsResponseSchema.extend({
    content: z.array(LeaseRentRowWithContactsSchema),
    _meta: leasing.v1.LeaseRentRowsResponseSchema.shape._meta.extend({
      // True when the contacts service could not be asked: every name and
      // personal identity number is then blank, not just protected ones.
      contactsUnavailable: z.boolean(),
    }),
  })

export const LeaseRentRowLookupWithContactsResponseSchema =
  leasing.v1.LeaseRentRowLookupResponseSchema.extend({
    // The looked-up contact's name, for a contact lookup. Null for a lease
    // lookup, a protected identity or when the contacts service failed.
    contactName: z.string().nullable(),
    contactsUnavailable: z.boolean(),
    content: z.array(LeaseRentRowWithContactsSchema),
  })

export type LeaseRentRowWithContacts = z.infer<
  typeof LeaseRentRowWithContactsSchema
>
export type LeaseRentRowsWithContactsResponse = z.infer<
  typeof LeaseRentRowsWithContactsResponseSchema
>
export type LeaseRentRowLookupWithContactsResponse = z.infer<
  typeof LeaseRentRowLookupWithContactsResponseSchema
>
