import { ContactSearchData } from './types'

/**
 * The name of a contact search hit. A protected identity comes back with an
 * empty name, which must not render as a blank row.
 */
export const formatContactSearchName = (contact: ContactSearchData) =>
  contact.protectedIdentity
    ? 'Skyddad identitet'
    : contact.fullName?.trim() || contact.contactCode
