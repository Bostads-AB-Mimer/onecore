// UI Components
export { TenantCard } from './ui/TenantCard'
export { TenantContactActions } from './ui/TenantContactActions'
export { TenantLeaseCard } from './ui/TenantLeaseCard'
export { TenantPersonalInfo } from './ui/TenantPersonalInfo'

// Formatting utilities
export {
  formatContactSearchAddress,
  formatContactSearchDetails,
  formatContactSearchName,
  formatTenantAddress,
  formatTenantName,
} from './lib/formatting'

// Lease contact utilities
export {
  getLeaseContactTitle,
  hasSubletTenant,
  isSubletTenant,
  isSubletTenantOnLeases,
  sortLeaseContacts,
} from './lib/leaseContacts'

// Phone number utilities
export { findMainPhoneNumber } from './lib/phoneNumbers'

// Classification utilities
export {
  getContactSearchRoles,
  getTenantRoles,
  isOrganization,
} from './lib/classification'
export {
  getContactRoleTitle,
  getIncomingRelationSummary,
  RELATED_CONTACT_GROUP_LABELS,
  RELATED_CONTACT_GROUP_ORDER,
} from './lib/relations'

// Hooks
export { useRelatedContacts } from './hooks/useRelatedContacts'
export { useTenant } from './hooks/useTenant'
export { useTenantComments } from './hooks/useTenantComments'
export { useTenantCommunication } from './hooks/useTenantCommunication'
export { useTenantInvoices } from './hooks/useTenantInvoices'
export type { TenantSearchResult } from './hooks/useTenantSearch'
export { useTenantSearch } from './hooks/useTenantSearch'
