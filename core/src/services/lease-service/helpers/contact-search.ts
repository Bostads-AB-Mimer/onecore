import { leasing } from '@onecore/types'
import type { Contact } from '@onecore/contacts/domain'
import { logger } from '@onecore/utilities'

import { contactsAdapter } from '../../../adapters/contacts-adapter'
import { errorLogFields } from '../../../utils/error-log'
import {
  ContactSearchAddress,
  ContactSearchResult,
} from '../schemas/contact-search'
import { codeKey } from './lease-tenants'

export type ContactSearchDeps = {
  contacts: Pick<typeof contactsAdapter, 'getByContactCodeBatch'>
}

const defaultDeps: ContactSearchDeps = { contacts: contactsAdapter }

/**
 * The address shown in the search hit, or null. A protected identity never
 * gets an address here, even if the contacts service would return one.
 */
const toSearchAddress = (contact: Contact): ContactSearchAddress | null => {
  if (contact.protectedIdentity) return null
  // The contacts service returns at most one address: the current
  // invoice address (fakturaadress) from Xpand.
  const [address] = contact.addresses
  if (!address) return null
  return {
    street: address.street,
    postalCode: address.zipCode,
    city: address.city,
  }
}

/**
 * Adds each hit's address from the contacts service — the only source
 * allowed to decide what of a contact may be shown. All addresses are
 * fetched in one batch. If the contacts service fails, the hits are still
 * returned, without addresses, so the search keeps working.
 */
export const addAddressesToSearchHits = async (
  hits: leasing.v1.ContactSearchHit[],
  overrides: Partial<ContactSearchDeps> = {}
): Promise<ContactSearchResult[]> => {
  const deps = { ...defaultDeps, ...overrides }
  const addressByCode = new Map<string, ContactSearchAddress | null>()

  if (hits.length > 0) {
    try {
      const result = await deps.contacts.getByContactCodeBatch(
        hits.map((hit) => hit.contactCode.trim()),
        { includeAddress: true }
      )

      if (result.ok) {
        for (const contact of result.data) {
          addressByCode.set(
            codeKey(contact.contactCode),
            toSearchAddress(contact)
          )
        }

        // The codes come from the leasing search, so every contact is
        // expected to exist in the contacts service too.
        const missingCodes = hits
          .map((hit) => hit.contactCode.trim())
          .filter((code) => !addressByCode.has(codeKey(code)))
        if (missingCodes.length > 0) {
          logger.error(
            { contactCodes: missingCodes },
            'addAddressesToSearchHits.contactsNotFound'
          )
        }
      } else {
        logger.error(
          { status: result.statusCode, error: result.err },
          'addAddressesToSearchHits.contactLookupFailed'
        )
      }
    } catch (err: unknown) {
      logger.error(
        errorLogFields(err),
        'addAddressesToSearchHits.contactLookupThrew'
      )
    }
  }

  return hits.map((hit) => ({
    ...hit,
    // Withheld when either source marks the contact as protected.
    address: hit.protectedIdentity
      ? null
      : (addressByCode.get(codeKey(hit.contactCode)) ?? null),
  }))
}
