import { leasing } from '@onecore/types'
import { logger } from '@onecore/utilities'

import * as tenfastAdapter from '../adapters/tenfast/tenfast-adapter'
import { mapTenfastLeaseToCachedLease } from '../adapters/tenfast/tenfast-lease-search-adapter'
import type { GetLeasesFilters } from '../adapters/tenfast/filters'
import type { TenfastLease } from '../adapters/tenfast/schemas'
import { resolveHomeInsuranceArticleId } from './home-insurance-article'
import { toRentRowListItems } from './lease-rent-rows'
import { isPersonnummerShaped } from '../../../helpers/personnummer'

type LookupResult =
  | { ok: true; data: leasing.v1.LeaseRentRowLookupResponse }
  | { ok: false; err: leasing.v1.LeaseRentRowLookupError }

export type LookupDeps = {
  getLeaseByLeaseId: typeof tenfastAdapter.getLeaseByLeaseId
  getTenantByContactCode: typeof tenfastAdapter.getTenantByContactCode
  getLeasesByTenantId: typeof tenfastAdapter.getLeasesByTenantId
  getArticles: typeof tenfastAdapter.getArticles
  resolveHomeInsuranceArticleId: typeof resolveHomeInsuranceArticleId
}

const defaultDeps: LookupDeps = {
  getLeaseByLeaseId: tenfastAdapter.getLeaseByLeaseId,
  getTenantByContactCode: tenfastAdapter.getTenantByContactCode,
  getLeasesByTenantId: tenfastAdapter.getLeasesByTenantId,
  getArticles: tenfastAdapter.getArticles,
  resolveHomeInsuranceArticleId,
}

// Every status, so archived leases (stage 'archived' is status 'ended') are included
const ALL_STATUSES: GetLeasesFilters = {
  status: [
    'current',
    'upcoming',
    'about-to-end',
    'ended',
    'preliminary-terminated',
    'pending-signature',
    'not-sent',
  ],
}

const toLookupResponse = async (
  kind: 'lease' | 'contact',
  query: string,
  contactName: string | null,
  leases: TenfastLease[],
  deps: LookupDeps
): Promise<leasing.v1.LeaseRentRowLookupResponse> => {
  // Articles only add code and timestamps for display, so a failed lookup
  // still returns the rows, with those fields empty (same as the list).
  const [articles, homeInsuranceArticleId] = await Promise.all([
    deps.getArticles().catch((err: unknown) => {
      logger.warn(
        { err: err instanceof Error ? err.name : 'unknown' },
        'rent-row lookup: could not fetch articles'
      )
      return []
    }),
    deps.resolveHomeInsuranceArticleId(),
  ])

  return {
    kind,
    query,
    contactName,
    leaseCount: leases.length,
    content: toRentRowListItems(
      leases.map(mapTenfastLeaseToCachedLease),
      articles,
      homeInsuranceArticleId
    ),
  }
}

/**
 * Looks up rent rows straight from Tenfast by lease id or, failing that,
 * contact code. A contact returns the rows of all its leases in every status.
 * Never logs the query: it may be a contact code tied to a person. A query
 * shaped like a personnummer is answered not-found without calling Tenfast,
 * whose request logging would otherwise write it to the logs.
 */
export const lookupRentRows = async (
  q: string,
  deps: LookupDeps = defaultDeps
): Promise<LookupResult> => {
  if (isPersonnummerShaped(q)) return { ok: false, err: 'not-found' }

  const query = q.trim().toUpperCase()

  const lease = await deps.getLeaseByLeaseId(query)
  if (lease.ok) {
    return {
      ok: true,
      data: await toLookupResponse('lease', query, null, [lease.data], deps),
    }
  }
  if (lease.err !== 'not-found') {
    logger.error({ outcome: 'lease-lookup-failed' }, 'rent-row lookup failed')
    return { ok: false, err: 'upstream-failed' }
  }

  const tenant = await deps.getTenantByContactCode(query)
  if (!tenant.ok) {
    logger.error({ outcome: 'tenant-lookup-failed' }, 'rent-row lookup failed')
    return { ok: false, err: 'upstream-failed' }
  }
  if (!tenant.data) return { ok: false, err: 'not-found' }

  const leases = await deps.getLeasesByTenantId(tenant.data._id, ALL_STATUSES)
  if (!leases.ok) {
    logger.error({ outcome: 'leases-lookup-failed' }, 'rent-row lookup failed')
    return { ok: false, err: 'upstream-failed' }
  }

  const { name, isCompany, displayName } = tenant.data
  const fullName = [name.first, name.last].filter(Boolean).join(' ')
  // Companies are known by their display name when Tenfast has one
  const contactName =
    (isCompany && displayName ? displayName : fullName) || null

  return {
    ok: true,
    data: await toLookupResponse(
      'contact',
      query,
      contactName,
      leases.data,
      deps
    ),
  }
}
