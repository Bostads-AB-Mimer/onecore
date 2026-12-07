import type { Contact } from '@/services/types'

/**
 * The name of a contact search hit. A protected identity comes back with an
 * empty name, which must not render as a blank row.
 */
export function formatContactSearchName(
  contact: Pick<Contact, 'fullName' | 'protectedIdentity'>
): string {
  if (contact.protectedIdentity) return 'Skyddad identitet'
  return contact.fullName?.trim() || 'Okänt namn'
}
