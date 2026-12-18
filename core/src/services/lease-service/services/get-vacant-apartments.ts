import {
  ListingStatus,
  RentalObjectAvailabilityInfo,
  leasing,
  property,
} from '@onecore/types'
import { determineVacantFrom, logger } from '@onecore/utilities'

import * as leasingAdapter from '../../../adapters/leasing-adapter'
import * as propertyBaseAdapter from '../../../adapters/property-base-adapter'
import { AdapterResult } from '../../../adapters/types'
import { governingBlock } from '../helpers/rental-blocks'

type Block = property.RentalBlock

// A listing at these stages means the apartment is already being let:
// published now, or publishing is over and it sits in visning/erbjudande.
// A scheduled listing (Active, publishedFrom still ahead) is the exception:
// it isn't published yet, so its apartment stays for the Schemalagda tab.
const LETTING_IN_PROGRESS = [ListingStatus.Active, ListingStatus.Expired]

/** Active with a publishedFrom after now: published later, not live yet.
 * Same rule as leasing's live check (PublishedFrom <= now), inverted. */
export const isScheduledListing = (
  listing: leasing.ListingRecord | null | undefined,
  now: Date = new Date()
): boolean =>
  !!listing &&
  listing.status === ListingStatus.Active &&
  !!listing.publishedFrom &&
  new Date(listing.publishedFrom) > now

// Tenure types (Xpand hyresobjektstyp, mirrored as Tenfast category) that never
// go through this queue: övernattning, Västerås Stad's stock and student flats.
export const EXCLUDED_TENURE_TYPES = new Set(['NATT', 'BLOCK', 'AVS', 'STUD'])

export type VacantApartmentSources = {
  availability: RentalObjectAvailabilityInfo
  residence: property.ResidenceBatchItem
  blocks: Block[]
  summary: leasing.RentalObjectListingSummary
}

/** Pure merge of the sources into one row; null when the row is out. */
export const toVacantApartment = ({
  availability,
  residence,
  blocks,
  summary,
}: VacantApartmentSources): leasing.VacantApartment | null => {
  if (EXCLUDED_TENURE_TYPES.has(availability.rentalTenureType?.id)) return null
  // No rent configured means it is not let through this process (e.g. SÄLEN).
  if (!availability.rent.amount) return null

  const listing = summary.currentListing
  // A scheduled listing was already set up to publish, so the block and
  // vacancy checks below don't take it off the Schemalagda tab.
  const scheduled = isScheduledListing(listing)
  if (listing && !scheduled && LETTING_IN_PROGRESS.includes(listing.status))
    return null

  // An open-ended block, started or not, has no date to let from.
  const block = governingBlock(blocks)
  if (!scheduled && block && block.toDate === null) return null

  // Same rule as parking spaces and the listing page: the day after the
  // block ends, or the leases' date if later. None means the leases hold the
  // apartment until further notice (or can't be read), so it isn't vacant.
  const vacantFrom = determineVacantFrom(
    availability.vacantFrom,
    block?.fromDate,
    block?.toDate
  )
  if (!scheduled && !vacantFrom) return null

  return {
    rentalObjectCode: availability.rentalObjectCode,
    address: residence.address,
    apartmentNumber: residence.apartmentNumber,
    propertyCode: residence.property?.code ?? null,
    propertyName: residence.property?.name ?? null,
    buildingCode: residence.building?.code ?? null,
    constructionYear: residence.building?.constructionYear ?? null,
    marketAreaCode: residence.marketArea?.code ?? null,
    marketAreaName: residence.marketArea?.name ?? null,
    district: residence.district ?? null,
    residenceTypeName: residence.residenceType?.name ?? null,
    roomCount: residence.residenceType?.roomCount ?? null,
    floor: residence.floor,
    elevator: residence.elevator,
    area: residence.area,
    rent: availability.rent.amount,
    rentalTenureType: availability.rentalTenureType ?? null,
    rentalTags: availability.rentalTags ?? [],
    vacantFrom: vacantFrom ?? null,
    block: block
      ? {
          fromDate: block.fromDate,
          toDate: block.toDate,
          reason: block.blockReason,
        }
      : null,
    listing,
    closedListingsSinceLastLease: summary.closedListingsSinceLastLease,
  }
}

export type GetVacantApartmentsError =
  | 'get-availabilities-failed'
  | 'get-residences-failed'
  | 'get-rental-blocks-failed'
  | 'get-listing-summaries-failed'

/** Apartments for the "Publicera" and "Schemalagda" steps; see toVacantApartment for the rules.
 * Codes Tenfast knows but property does not are logged and dropped. */
export const getVacantApartments = async (): Promise<
  AdapterResult<leasing.VacantApartment[], GetVacantApartmentsError>
> => {
  const availabilities =
    await leasingAdapter.getVacantRentalObjectAvailabilities('apartment')
  if (!availabilities.ok) {
    return { ok: false, err: 'get-availabilities-failed' }
  }
  if (availabilities.data.length === 0) return { ok: true, data: [] }

  const codes = availabilities.data.map((a) => a.rentalObjectCode)
  const [residences, blocks, summaries] = await Promise.all([
    propertyBaseAdapter.getResidencesBatch(codes),
    propertyBaseAdapter.getRentalBlocksBatch(codes),
    leasingAdapter.getListingSummariesByRentalObjectCodes({
      rentalObjects: availabilities.data.map((a) => ({
        rentalObjectCode: a.rentalObjectCode,
        listingHistorySince: a.listingHistorySince ?? null,
      })),
      listingCategory: 'APARTMENT',
    }),
  ])
  if (!residences.ok) return { ok: false, err: 'get-residences-failed' }
  if (!blocks.ok) return { ok: false, err: 'get-rental-blocks-failed' }
  if (!summaries.ok) return { ok: false, err: 'get-listing-summaries-failed' }

  const residenceByCode = new Map(residences.data.map((r) => [r.rentalId, r]))
  const summaryByCode = new Map(
    summaries.data.map((s) => [s.rentalObjectCode, s])
  )
  const blocksByCode = new Map<string, Block[]>()
  for (const block of blocks.data) {
    const list = blocksByCode.get(block.rentalId) ?? []
    list.push(block)
    blocksByCode.set(block.rentalId, list)
  }

  const rows: leasing.VacantApartment[] = []
  const unknown: string[] = []
  for (const availability of availabilities.data) {
    const code = availability.rentalObjectCode
    const residence = residenceByCode.get(code)
    const summary = summaryByCode.get(code)
    if (!residence || !summary) {
      unknown.push(code)
      continue
    }
    const row = toVacantApartment({
      availability,
      residence,
      blocks: blocksByCode.get(code) ?? [],
      summary,
    })
    if (row) rows.push(row)
  }

  if (unknown.length > 0) {
    logger.warn(
      { count: unknown.length, sample: unknown.slice(0, 10) },
      'Vacant apartments in Tenfast without property or listing data were skipped'
    )
  }

  rows.sort((a, b) => a.rentalObjectCode.localeCompare(b.rentalObjectCode))
  return { ok: true, data: rows }
}
