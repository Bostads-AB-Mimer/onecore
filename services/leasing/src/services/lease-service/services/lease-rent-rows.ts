import { LeaseStatus, leasing } from '@onecore/types'
import { z } from 'zod'

import { flattenRecord } from '../helpers/flatten'
import type { CachedLease } from '../../../common/lease-cache'
import type { TenfastArticle } from '../adapters/tenfast/schemas'

type ListItem = leasing.v1.LeaseRentRowListItem
type GetLeasesStatus = z.infer<typeof leasing.v1.GetLeasesStatusSchema>

// Same meaning as the status filter on /leases/by-contact-code.
// 'current' is Tenfast stage 'active' (see calculateLeaseStatus).
const STATUS_TO_LEASE_STATUS: Record<GetLeasesStatus, LeaseStatus> = {
  current: LeaseStatus.Current,
  upcoming: LeaseStatus.Upcoming,
  'about-to-end': LeaseStatus.AboutToEnd,
  ended: LeaseStatus.Ended,
  'pending-signature': LeaseStatus.PendingSignature,
  'preliminary-terminated': LeaseStatus.PreliminaryTerminated,
  'not-sent': LeaseStatus.NotSent,
}

/** Maps the status filter values to lease statuses; null when no filter is set. */
export const toLeaseStatuses = (
  status: GetLeasesStatus[] | undefined
): LeaseStatus[] | null =>
  status?.length ? status.map((s) => STATUS_TO_LEASE_STATUS[s]) : null

// sv-SE formats dates as yyyy-mm-dd. Built once: it is used per lease.
const stockholmDateFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Stockholm',
})

/** Today's date in Stockholm as yyyy-mm-dd. */
export const todayInStockholm = (now: Date = new Date()): string =>
  stockholmDateFormat.format(now)

/**
 * A signed lease whose end date has not passed (an end date of today still
 * counts). Leases not yet signed are not in force.
 */
export const isInForce = (lease: CachedLease, today: string): boolean => {
  if (
    lease.status === LeaseStatus.NotSent ||
    lease.status === LeaseStatus.PendingSignature
  )
    return false
  return !lease.endDate || todayInStockholm(lease.endDate) >= today
}

// The cache's objectTypeCode labels (Bostad, Parkering, Lokal; förråd is
// labelled Lokal, as in Xpand). Anything else counts as other.
const CATEGORY_BY_OBJECT_TYPE: Record<string, leasing.v1.RentalObjectCategory> =
  {
    Bostad: 'residence',
    Parkering: 'parking',
    Lokal: 'commercial',
  }

/**
 * Picks the leases whose rent rows to list. Without a status filter: signed
 * leases that have not ended, archived ones included. With a status filter:
 * the non-archived leases, plus archived ones that have not ended yet (status
 * Ended), narrowed to the statuses.
 */
export const selectLeasesForRentRows = (
  active: CachedLease[],
  archived: CachedLease[],
  statuses: LeaseStatus[] | null,
  today: string
): CachedLease[] => {
  // An archived lease is only in force until its end date, so it needs one
  const archivedNotEnded = archived.filter(
    (l) => l.endDate && todayInStockholm(l.endDate) >= today
  )
  // A lease can be in both lists for a moment (archived or unarchived
  // between two syncs); the active copy wins.
  const activeIds = new Set(active.map((l) => l.leaseId))
  const leases = [
    ...active,
    ...archivedNotEnded.filter((l) => !activeIds.has(l.leaseId)),
  ]
  if (!statuses) return leases.filter((l) => isInForce(l, today))

  const wanted = new Set(statuses)
  return leases.filter((l) => wanted.has(l.status))
}

// Built once: localeCompare with a locale creates a collator on every call,
// and the list compares tens of thousands of rows per request
const swedishCollator = new Intl.Collator('sv', { numeric: true })

/**
 * Flattens cached leases into one list item per rent row, with the article
 * code and timestamps looked up from the article catalog. Rows keep the
 * order they have on the lease; leases are sorted by lease id so rows of the
 * same lease stay together.
 */
export const toRentRowListItems = (
  leases: CachedLease[],
  articles: TenfastArticle[],
  homeInsuranceArticleId: string | null
): ListItem[] => {
  const articleById = new Map(articles.map((a) => [a._id, a]))

  return [...leases]
    .sort((a, b) => swedishCollator.compare(a.leaseId, b.leaseId))
    .flatMap((lease) =>
      lease.rentRows.map((row): ListItem => {
        const articleId = row.articleId || null
        const article = articleId ? articleById.get(articleId) : undefined
        return {
          leaseId: lease.leaseId,
          leaseStatus: lease.status,
          contactCodes: lease.contacts.map((c) => c.contactCode),
          rentalObjectCategory:
            CATEGORY_BY_OBJECT_TYPE[lease.objectTypeCode] ?? 'other',
          address: lease.address ?? null,
          rowId: row.id,
          articleId,
          articleCode: article?.code ?? null,
          label: row.label,
          amount: row.amount,
          vat: row.vat,
          from: row.from ?? null,
          to: row.to ?? null,
          isHomeInsurance:
            articleId !== null && articleId === homeInsuranceArticleId,
          articleCreatedAt: article?.createdAt ?? null,
          articleUpdatedAt: article?.updatedAt ?? null,
          articleFields: article ? flattenRecord(article) : {},
        }
      })
    )
}

const matchesQuery = (item: ListItem, q: string): boolean => {
  const needle = q.toLowerCase()
  return [
    item.leaseId,
    item.rowId,
    item.label,
    item.articleCode ?? '',
    ...item.contactCodes,
  ].some((value) => value.toLowerCase().includes(needle))
}

export const filterRentRowListItems = (
  items: ListItem[],
  params: Pick<leasing.v1.LeaseRentRowsQueryParams, 'q' | 'filter' | 'category'>
): ListItem[] => {
  const categories = params.category?.length ? new Set(params.category) : null
  return items.filter((item) => {
    if (categories && !categories.has(item.rentalObjectCategory)) return false
    if (params.filter === 'homeInsurance' && !item.isHomeInsurance) return false
    if (
      params.filter === 'sameDate' &&
      !(item.from !== null && item.from === item.to)
    )
      return false
    if (params.q && !matchesQuery(item, params.q)) return false
    return true
  })
}

// Same order as the category filter: residence, parking, commercial, other
const CATEGORY_ORDER: Record<leasing.v1.RentalObjectCategory, number> = {
  residence: 0,
  parking: 1,
  commercial: 2,
  other: 3,
}

// The value each sort column compares; null sorts last
const SORT_VALUE: Record<
  leasing.v1.LeaseRentRowSort,
  (item: ListItem) => string | number | null
> = {
  leaseId: (i) => i.leaseId,
  contactCode: (i) => i.contactCodes[0] ?? null,
  // The LeaseStatus enum order: current, upcoming, about to end, ended, ...
  leaseStatus: (i) => i.leaseStatus,
  category: (i) => CATEGORY_ORDER[i.rentalObjectCategory],
  address: (i) => i.address,
  articleCode: (i) => i.articleCode,
  label: (i) => i.label,
  amount: (i) => i.amount,
  vat: (i) => i.vat,
  from: (i) => i.from,
  to: (i) => i.to,
  rowId: (i) => i.rowId,
}

/**
 * Sorts rent rows on one column. Rows without a value come last in both
 * directions, and ties keep their order (lease by lease). Without a sort
 * column the rows are returned as they are.
 */
export const sortRentRowListItems = (
  items: ListItem[],
  sort: leasing.v1.LeaseRentRowSort | undefined,
  dir: 'asc' | 'desc' = 'asc'
): ListItem[] => {
  if (!sort) return items
  const valueOf = SORT_VALUE[sort]
  const sign = dir === 'desc' ? -1 : 1
  // Array.prototype.sort is stable, so ties keep the lease order
  return [...items].sort((a, b) => {
    const x = valueOf(a)
    const y = valueOf(b)
    if (x === y) return 0
    if (x === null) return 1
    if (y === null) return -1
    const order =
      typeof x === 'number' && typeof y === 'number'
        ? x - y
        : swedishCollator.compare(String(x), String(y))
    return order * sign
  })
}
