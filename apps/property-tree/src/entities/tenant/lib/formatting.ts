import type { ContactSearchResult } from '@/services/api/core/tenantService'
import type { Tenant } from '@/services/types'

import { getContactSearchRoles } from './classification'

export function formatTenantAddress(address: NonNullable<Tenant['address']>) {
  const street = address.street
    ? `${address.street} ${address.number}`
    : address.number
  return `${street}, ${address.postalCode} ${address.city}`
}

export function formatTenantName(tenant: {
  firstName?: string | null
  lastName?: string | null
  fullName?: string | null
}) {
  return tenant.firstName && tenant.lastName
    ? `${tenant.firstName} ${tenant.lastName}`
    : tenant.fullName || '-'
}

const PROTECTED_IDENTITY_LABEL = 'Skyddad identitet'

// The name of a search hit. A protected identity comes back with an empty
// name, which must not render as a blank row.
export function formatContactSearchName(
  hit: Pick<ContactSearchResult, 'fullName' | 'protectedIdentity'>
) {
  if (hit.protectedIdentity) return PROTECTED_IDENTITY_LABEL
  return hit.fullName.trim() || '-'
}

// One line for a search hit, e.g. "Testgatan 1, 72345 Västerås". Any part
// can be missing in Xpand, so only the parts that exist are shown.
export function formatContactSearchAddress(
  address: ContactSearchResult['address']
) {
  if (!address) return '-'
  const postalTown = [address.postalCode, address.city]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ')
  const line = [address.street?.trim(), postalTown].filter(Boolean).join(', ')
  return line || '-'
}

// Address and roles on one line, e.g. "Testgatan 1, 72345 Västerås · Hyresgäst",
// so contacts with the same name can be told apart. Undefined when neither
// exists, so the caller can leave the line out.
export function formatContactSearchDetails(
  hit: Pick<
    ContactSearchResult,
    'address' | 'isTenant' | 'isParkingSpaceApplicant'
  >
) {
  const details = [
    formatContactSearchAddress(hit.address),
    getContactSearchRoles(hit),
    // Both formatters return '-' for a missing value.
  ].filter((part) => part !== '-')
  return details.length > 0 ? details.join(' · ') : undefined
}
