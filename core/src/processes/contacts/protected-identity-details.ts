import { logger } from '@onecore/utilities'
import { ContactLookup } from './sync-invoice-recipient'
import { REDACTED } from './protected-tenants'
import { getPrimaryEmail } from '../../scripts/sync-contacts/payload'

/**
 * What became of a protected identity's details:
 * - `shown`: filled in from the contacts service (a tenant or invoice
 *   recipient, already anonymised in Xpand)
 * - `withheld`: the contacts service redacts the contact as well
 * - `unavailable`: the contacts service could not be asked, so the details
 *   stay hidden (fails closed)
 */
export type ProtectedIdentityDetails = 'shown' | 'withheld' | 'unavailable'

/** The fields leasing's legacy Contact/Tenant model hides for a protected identity. */
type LegacyIdentity = {
  contactCode: string
  protectedIdentity: boolean
  firstName: string
  lastName: string
  fullName: string
  nationalRegistrationNumber: string
  birthDate: Date
  emailAddress?: string
}

/**
 * Fills in the identity fields and e-mail address leasing hides for every
 * protected identity, taking them from the contacts service — the only source
 * allowed to decide what of a protected identity may be shown. Pass
 * `tenantAwareContactLookup` so redaction is lifted for tenants (checked
 * against Tenfast) and invoice recipients, whose data in Xpand is already
 * anonymised.
 *
 * A protected identity gets `protectedIdentityDetails` so clients can tell
 * withheld details from a failed lookup. Fails closed: if the contacts
 * service fails, or redacts the contact itself, the identity fields and
 * e-mail address are returned as leasing sent them — left out, or 'redacted'
 * when CONTACT_DETAILS__MODE is not 'real'.
 */
export const withProtectedIdentityDetails = async <T extends LegacyIdentity>(
  contacts: ContactLookup,
  legacy: T
): Promise<
  T & {
    emailAddress?: string
    protectedIdentityDetails?: ProtectedIdentityDetails
  }
> => {
  if (!legacy.protectedIdentity) return legacy

  const result = await contacts
    .getByContactCode(legacy.contactCode)
    .catch((err: unknown): undefined => {
      logger.error(
        { contactCode: legacy.contactCode, err },
        'withProtectedIdentityDetails.contactLookupThrew'
      )
      return undefined
    })

  if (!result) return { ...legacy, protectedIdentityDetails: 'unavailable' }

  if (!result.ok) {
    // Leasing found the contact, so a 404 here means the two disagree — worth
    // a warning, but not a failure of this request.
    if (result.err === 'not-found') {
      logger.warn(
        { contactCode: legacy.contactCode },
        'withProtectedIdentityDetails.contactNotFound'
      )
    } else {
      logger.error(
        { contactCode: legacy.contactCode, err: result.err },
        'withProtectedIdentityDetails.contactLookupFailed'
      )
    }
    return { ...legacy, protectedIdentityDetails: 'unavailable' }
  }

  const contact = result.data
  if (contact.type !== 'individual' || contact.personal.fullName === REDACTED) {
    return { ...legacy, protectedIdentityDetails: 'withheld' }
  }

  const { personal } = contact
  return {
    ...legacy,
    protectedIdentityDetails: 'shown',
    firstName: personal.firstName ?? legacy.firstName,
    lastName: personal.lastName ?? legacy.lastName,
    fullName: personal.fullName,
    nationalRegistrationNumber:
      personal.nationalId ?? legacy.nationalRegistrationNumber,
    birthDate: personal.birthDate
      ? new Date(personal.birthDate)
      : legacy.birthDate,
    // The contacts service has already applied CONTACT_DETAILS__MODE to it.
    emailAddress: getPrimaryEmail(contact),
  }
}
