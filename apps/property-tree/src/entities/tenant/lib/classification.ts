import type { ContactSearchResult } from '@/services/api/core/tenantService'
import type { Tenant } from '@/services/types'

export function isOrganization(tenant: Pick<Tenant, 'contactCode'>) {
  return tenant.contactCode.startsWith('F')
}

// The one place the role labels are written, shared by the customer page
// and the customer search.
function formatRoles({
  isTenant,
  isSubletTenant,
  isParkingSpaceApplicant,
}: {
  isTenant: boolean
  isSubletTenant: boolean
  isParkingSpaceApplicant: boolean
}) {
  const roles: string[] = []
  if (isTenant) roles.push('Hyresgäst')
  if (isSubletTenant) roles.push('Andrahandshyresgäst')
  if (isParkingSpaceApplicant) roles.push('Sökande')
  return roles.length > 0 ? roles.join(', ') : '-'
}

export function getTenantRoles(
  tenant: Pick<Tenant, 'isTenant'> &
    Partial<Pick<Tenant, 'parkingSpaceWaitingList'>>,
  { isSubletTenant = false }: { isSubletTenant?: boolean } = {}
) {
  return formatRoles({
    isTenant: tenant.isTenant,
    isSubletTenant,
    isParkingSpaceApplicant: Boolean(tenant.parkingSpaceWaitingList),
  })
}

export function getContactSearchRoles(
  hit: Pick<ContactSearchResult, 'isTenant' | 'isParkingSpaceApplicant'>
) {
  return formatRoles({
    isTenant: hit.isTenant,
    // The search does not look at sublets.
    isSubletTenant: false,
    isParkingSpaceApplicant: hit.isParkingSpaceApplicant,
  })
}
