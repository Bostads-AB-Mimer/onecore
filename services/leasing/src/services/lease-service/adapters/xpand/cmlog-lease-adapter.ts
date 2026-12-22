import { Knex } from 'knex'
import { logger } from '@onecore/utilities'
import { LeaseType, type LeaseChange } from '@onecore/types'

import { xpandDb } from './xpandDb'
import { cmlogRowsSince } from './cmlog-rows'

// `LeaseChange.timestamp` is sourced from cmlog.logtime — used by
// sync-leases to checkpoint after each successful sync so the next run
// resumes at the right place.
export type { LeaseChange }

const UNDERTECKNAT_CREATE_PATTERN =
  /Värdet i fältet 'Undertecknat' ändrat från '' till '\d{4}-\d{2}-\d{2}'/

// Xpand writes the lease status in parentheses at the end of the header line.
const MAKULERAT_HEADER_PATTERN = /\(Makulerat\)\s*$/

const UPPSAGT_PATCH_PATTERN =
  /Värdet i fältet 'Uppsagt datum' ändrat från '' till '\d{4}-\d{2}-\d{2}'/

const MAKULERAT_PATCH_PATTERN =
  /Värdet i fältet 'Makulerat datum' ändrat från '' till '\d{4}-\d{2}-\d{2}'/

const LAST_DEBIT_DATE_CHANGED_PATTERN =
  /Värdet i fältet 'Sista debiteringsdatum' ändrat från '\d{4}-\d{2}-\d{2}' till '\d{4}-\d{2}-\d{2}'/

const ENDED_HEADER_PATTERN = /\((Uppsagt|Upphört)\)\s*$/

// Extracts the pre-M original leaseId from the rename line present in Makulerat logmemos.
const KONTRAKTSNUMMER_RENAME_PATTERN =
  /Värdet i fältet 'Kontraktsnummer' ändrat från '(\S+)' till '\S+'/

// Xpand contract types to sync. Core then keeps only residences and storage
// rooms, so a parking space of any of these types is still left out.
export const SYNCED_CONTRACT_TYPES = [
  LeaseType.HousingContract,
  LeaseType.CommercialTenantContract,
  LeaseType.GarageContract,
  LeaseType.CooperativeTenancyContract,
] as const

export type SyncedContractType = (typeof SYNCED_CONTRACT_TYPES)[number]

/**
 * Queries cmlog for lease changes since the given timestamp.
 *
 * Only rows whose logmemo starts with "Hyreskontrakt " are returned.
 * If no timestamp is provided, returns all matching rows. With a contract type,
 * only rows that mention it are read.
 */
export const cmlogLeaseChanges = (
  db: Knex,
  since: Date | null,
  contractType?: SyncedContractType
) =>
  cmlogRowsSince(db, since, [
    contractType ? `Hyreskontrakt %${contractType}%` : 'Hyreskontrakt %',
  ])

/**
 * Parses cmlog rows into LeaseChange entries, one per matching row.
 *
 * Extracts leaseId from the first token after "Hyreskontrakt ", contact code
 * (P-prefixed or other known prefixes), and derives rentalObjectId by stripping
 * the /XX suffix from the leaseId.
 *
 * Classifies action as:
 * - 'create'    — Undertecknat field set from empty to a date, unless the
 *                 header status is "(Makulerat)"; such a row gives no create
 *                 and falls through to the terminate and void checks.
 * - 'terminate' — Uppsagt datum field set from empty to a date, or Sista
 *                 debiteringsdatum changed from one date to another while the
 *                 header status is "(Uppsagt)" or "(Upphört)"
 * - 'void'      — Makulerat datum field set from empty to a date; the emitted
 *                 leaseId is overridden with the pre-M original parsed from the
 *                 Kontraktsnummer rename line in the same memo. Rows missing
 *                 the rename line are skipped with a warning.
 *
 * Only rows of the given contract types are included, by default all of
 * SYNCED_CONTRACT_TYPES. A create, terminate or void of another type is logged
 * and skipped. Events are emitted in the order they appear in `rows` (callers pass
 * them chronologically). Multiple events for the same leaseId are all emitted —
 * downstream sync replays them in order so Tenfast converges on the same final
 * state as xpand, even when a lease was created and later terminated/voided
 * within a single sync window.
 */
export const parseLeaseChanges = (
  rows: { logmemo: string; logtime: Date }[],
  contractTypes: readonly SyncedContractType[] = SYNCED_CONTRACT_TYPES
): LeaseChange[] => {
  const changes: LeaseChange[] = []

  for (const row of rows) {
    const firstLine = row.logmemo.split('\n')[0]

    const leaseIdMatch = firstLine.match(/^Hyreskontrakt (\S+),/)
    if (!leaseIdMatch) continue
    const leaseId = leaseIdMatch[1]

    const contactCodeMatch = firstLine.match(/,\s*([A-ZÖ]\d+),/)
    if (!contactCodeMatch) continue
    const contactCode = contactCodeMatch[1]

    const isUndertecknat = UNDERTECKNAT_CREATE_PATTERN.test(row.logmemo)
    const isVoidedHeader = MAKULERAT_HEADER_PATTERN.test(firstLine)
    if (isUndertecknat && isVoidedHeader) {
      logger.info(
        { leaseId, logmemo: row.logmemo },
        'parseLeaseChanges: Undertecknat on a voided lease, skipping create'
      )
    }

    let action: 'create' | 'terminate' | 'void'
    if (isUndertecknat && !isVoidedHeader) action = 'create'
    else if (UPPSAGT_PATCH_PATTERN.test(row.logmemo)) action = 'terminate'
    else if (MAKULERAT_PATCH_PATTERN.test(row.logmemo)) action = 'void'
    else if (
      LAST_DEBIT_DATE_CHANGED_PATTERN.test(row.logmemo) &&
      ENDED_HEADER_PATTERN.test(firstLine)
    )
      action = 'terminate'
    else continue

    if (!contractTypes.some((type) => firstLine.includes(type))) {
      logger.info(
        { leaseId, action, header: firstLine },
        'parseLeaseChanges: contract type is not synced, skipping'
      )
      continue
    }

    let effectiveLeaseId = leaseId
    if (action === 'void') {
      const renameMatch = row.logmemo.match(KONTRAKTSNUMMER_RENAME_PATTERN)
      if (!renameMatch) {
        logger.warn(
          { leaseId, logmemo: row.logmemo },
          'parseLeaseChanges: Makulerat row missing Kontraktsnummer rename line, skipping'
        )
        continue
      }
      effectiveLeaseId = renameMatch[1]
    }

    const slashIndex = effectiveLeaseId.lastIndexOf('/')
    const rentalObjectId =
      slashIndex !== -1
        ? effectiveLeaseId.substring(0, slashIndex)
        : effectiveLeaseId

    changes.push({
      leaseId: effectiveLeaseId,
      contactCode,
      rentalObjectId,
      action,
      timestamp: row.logtime,
    })
  }

  return changes
}

/**
 * Fetches and parses lease changes from cmlog, of one contract type if given.
 */
export const getLeaseChanges = async (
  since: Date | null,
  contractType?: SyncedContractType
): Promise<LeaseChange[]> => {
  const rows = await cmlogLeaseChanges(xpandDb, since, contractType)

  const changes = parseLeaseChanges(
    rows,
    contractType ? [contractType] : undefined
  )

  logger.info(
    { count: changes.length, leaseIds: changes.map((c) => c.leaseId) },
    'cmlog lease changes since last sync'
  )

  return changes
}
