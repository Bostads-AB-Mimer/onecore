import { LISTING_STATUS_ACTIVE } from './useUpdateListing'
import type { VacantApartment } from './useVacantApartments'

/** Scheduled: published (Active) with a Publicera från still ahead, so not
 * live yet. Same rule as core and leasing's live check, inverted. */
export const isScheduled = (
  apartment: VacantApartment,
  now: Date = new Date()
): boolean => {
  const listing = apartment.listing
  return (
    listing?.status === LISTING_STATUS_ACTIVE &&
    !!listing.publishedFrom &&
    new Date(listing.publishedFrom) > now
  )
}

const publishedFromTime = (apartment: VacantApartment) =>
  apartment.listing?.publishedFrom
    ? new Date(apartment.listing.publishedFrom).getTime()
    : 0

/** The one vacant-apartments list split into the two Bostad tabs: Publicera
 * (no listing or a draft) and Schemalagda, the latter soonest first, then by
 * address. A row that is neither scheduled nor vacant (a cancelled listing
 * whose apartment is no longer vacant) goes on neither. */
export const splitVacantApartments = (
  rows: VacantApartment[],
  now: Date = new Date()
): { toPublish: VacantApartment[]; scheduled: VacantApartment[] } => {
  const toPublish: VacantApartment[] = []
  const scheduled: VacantApartment[] = []
  for (const row of rows) {
    if (isScheduled(row, now)) scheduled.push(row)
    else if (row.vacant) toPublish.push(row)
  }
  scheduled.sort(
    (a, b) =>
      publishedFromTime(a) - publishedFromTime(b) ||
      (a.address?.street ?? '').localeCompare(b.address?.street ?? '', 'sv')
  )
  return { toPublish, scheduled }
}
