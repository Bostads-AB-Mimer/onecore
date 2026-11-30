import type { Contact } from '@onecore/contacts/domain'
import { LeaseStatus, leasing } from '@onecore/types'

import {
  ContactFor,
  ContactLookupDeps,
  lookUpContactsFailClosed,
} from '../../../utils/contact-lookup'
import type { LeaseRentRowWithContacts } from '../schemas/lease-rent-rows'

const contactName = (contact: Contact): string =>
  contact.type === 'organisation'
    ? contact.organisation.name
    : contact.personal.fullName

const contactNationalId = (contact: Contact): string | null =>
  contact.type === 'organisation'
    ? contact.organisation.organisationNumber
    : contact.personal.nationalId

// The tenants of a lease not yet signed have not agreed to anything, so
// their personal identity numbers are not shown.
const hidesNationalIds = (status: LeaseStatus): boolean =>
  status === LeaseStatus.NotSent || status === LeaseStatus.PendingSignature

/**
 * Looks up the contacts of the rows, plus any other codes, in the contacts
 * service in one batch. Fails closed (see lookUpContactsFailClosed): names
 * and personal identity numbers never come from the leasing system.
 */
export const lookUpRentRowContacts = (
  rows: leasing.v1.LeaseRentRowListItem[],
  otherContactCodes: string[] = [],
  deps?: ContactLookupDeps
): Promise<ContactFor> =>
  lookUpContactsFailClosed(
    [...rows.flatMap((row) => row.contactCodes), ...otherContactCodes],
    undefined,
    'lease-rent-rows',
    deps
  )

/** The row with its contacts' names and personal identity numbers. */
export const toRentRowWithContacts = (
  row: leasing.v1.LeaseRentRowListItem,
  contactFor: ContactFor
): LeaseRentRowWithContacts => {
  const contacts = row.contactCodes
    .map((code) => contactFor(code))
    .filter((contact): contact is Contact => contact !== undefined)

  return {
    ...row,
    contactNames: contacts.map(contactName).filter(Boolean),
    nationalIds: hidesNationalIds(row.leaseStatus)
      ? []
      : contacts
          .map(contactNationalId)
          .filter((id): id is string => Boolean(id)),
  }
}

/** The looked-up contact's name, or null when it is not shown. */
export const lookedUpContactName = (
  code: string,
  contactFor: ContactFor
): string | null => {
  const contact = contactFor(code)
  return contact ? contactName(contact) || null : null
}
