import {
  TenfastInvoiceRow,
  TenfastLease,
  TenfastTenant,
  YearMonthDayString,
} from '../adapters/tenfast/schemas'
import { isRentRowInForceOn } from '../adapters/tenfast/tenfast-rental-object-helpers'
import { toSwedishDay } from '../helpers/swedish-day'

// The rows that bill the insurance. Negative rows are Xpand refunds, and a row
// ending before it starts (left by old cancels) is never in force.
const validInsuranceRows = (hyror: TenfastInvoiceRow[], articleId: string) =>
  hyror.filter(
    (row) =>
      row.article === articleId &&
      row.amount >= 0 &&
      !(row.from && row.to && row.to < row.from)
  )

// The row with the greatest (or, with pickLowest, the lowest) key. The first
// one wins a tie.
const pickBy = (
  rows: TenfastInvoiceRow[],
  key: (row: TenfastInvoiceRow) => string,
  pickLowest = false
): TenfastInvoiceRow | undefined =>
  rows.reduce<TenfastInvoiceRow | undefined>((picked, row) => {
    if (!picked) return row
    const better = pickLowest ? key(row) < key(picked) : key(row) > key(picked)
    return better ? row : picked
  }, undefined)

// The day after a yyyy-mm-dd day, counted in UTC so no time zone moves it
const nextDay = (day: string): string => {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

// The row that ends the day before the given row starts
const rowBefore = (row: TenfastInvoiceRow, valid: TenfastInvoiceRow[]) => {
  const start = row.from
  if (!start) return undefined
  return valid.find(
    (candidate) => !!candidate.to && nextDay(candidate.to) === start
  )
}

// The row that starts the day after the given row ends
const rowAfter = (row: TenfastInvoiceRow, valid: TenfastInvoiceRow[]) => {
  const end = row.to
  if (!end) return undefined
  return valid.find((candidate) => candidate.from === nextDay(end))
}

/**
 * The insurance row that matters now: the latest started row in force today,
 * else the next to start, else the one that ended last. Days are Swedish days.
 */
export const selectCurrentHomeInsuranceRow = (
  hyror: TenfastInvoiceRow[],
  articleId: string,
  today: string = toSwedishDay(new Date())
): TenfastInvoiceRow | undefined => {
  const valid = validInsuranceRows(hyror, articleId)

  const inForce = valid.filter((row) => isRentRowInForceOn(row, today))
  const upcoming = valid.filter((row) => !!row.from && row.from > today)
  const found =
    inForce.length > 0
      ? pickBy(inForce, (row) => row.from ?? '')
      : pickBy(upcoming, (row) => row.from ?? '', true)
  if (found) return found

  // Every row left ended before today
  return pickBy(valid, (row) => row.to ?? '')
}

export type CurrentHomeInsurance = {
  row: TenfastInvoiceRow // The row that matters now; its amount is the price
  from: YearMonthDayString | null // First day of the rows joined to it
  to: YearMonthDayString | null // Last day of those rows, null if open-ended
  overlapping: boolean // More than one row in force today: billed twice
}

/**
 * The current row and its period across rows that follow on day by day, so a
 * price change keeps the first day. A gap between rows starts a new period.
 */
export const getCurrentHomeInsurance = (
  hyror: TenfastInvoiceRow[],
  articleId: string,
  today: string = toSwedishDay(new Date())
): CurrentHomeInsurance | undefined => {
  const row = selectCurrentHomeInsuranceRow(hyror, articleId, today)
  if (!row) return undefined

  const valid = validInsuranceRows(hyror, articleId)

  // Valid rows never end before they start, so each step moves strictly
  // back or forward in time and the loops end
  let first = row
  for (let before = rowBefore(first, valid); before;) {
    first = before
    before = rowBefore(first, valid)
  }

  let last = row
  for (let after = rowAfter(last, valid); after;) {
    last = after
    after = rowAfter(last, valid)
  }

  return {
    row,
    from: first.from ?? null,
    to: last.to ?? null,
    overlapping:
      valid.filter((candidate) => isRentRowInForceOn(candidate, today)).length >
      1,
  }
}

// Whether a row is in force on `from` or later, also in a notice period: adding
// one then would bill twice (re-signing during notice is AVTAL-745)
export const hasHomeInsuranceRowFrom = (
  hyror: TenfastInvoiceRow[],
  articleId: string,
  from: string
): boolean =>
  validInsuranceRows(hyror, articleId).some(
    (row) => row.to == null || row.to >= from
  )

export type HomeInsuranceReplacementRow = Omit<TenfastInvoiceRow, '_id'>

// The row with a new last day. Tenfast sets a missing includeInContract to
// false, which would take the row out of the rent total, so it is copied.
export const withEndDate = (
  row: TenfastInvoiceRow,
  to: YearMonthDayString
): HomeInsuranceReplacementRow => ({
  amount: row.amount,
  vat: row.vat,
  article: row.article,
  label: row.label,
  from: row.from ?? undefined,
  to,
  ...(row.includeInContract == null
    ? {}
    : { includeInContract: row.includeInContract }),
  // Merges the row with others on the invoice
  ...(row.consolidationLabel == null
    ? {}
    : { consolidationLabel: row.consolidationLabel }),
})

export type HomeInsuranceCancelPlan = {
  rowsToDelete: string[] // The rows to end (Tenfast can only replace) and remove
  rowsToAdd: HomeInsuranceReplacementRow[] // The ended copies
  unchanged: boolean // Already ends that day with nothing after: no write
}

/**
 * Ends every row in force on endDate and removes rows not started by then, so
 * a lease to come cancelled on its first day keeps no row. Undefined if ended.
 */
export const planHomeInsuranceCancel = (
  hyror: TenfastInvoiceRow[],
  articleId: string,
  endDate: YearMonthDayString,
  today: string = toSwedishDay(new Date())
): HomeInsuranceCancelPlan | undefined => {
  const valid = validInsuranceRows(hyror, articleId)
  if (!valid.some((row) => row.to == null || row.to >= endDate)) {
    return undefined
  }

  // A row starting on endDate is removed only if it has not started and no row
  // ends the day before it; one that follows on (a price change) is ended instead
  const removed = valid.filter(
    (row) =>
      !!row.from &&
      (row.from > endDate ||
        (row.from === endDate && row.from > today && !rowBefore(row, valid)))
  )
  const removedIds = new Set(removed.map((row) => row._id))
  const toEnd = valid.filter(
    (row) =>
      !removedIds.has(row._id) &&
      (!row.from || row.from <= endDate) &&
      (row.to == null || row.to > endDate)
  )

  return {
    rowsToDelete: [...toEnd, ...removed].map((row) => row._id),
    rowsToAdd: toEnd.map((row) => withEndDate(row, endDate)),
    unchanged: toEnd.length === 0 && removed.length === 0,
  }
}

// The status in the Länsförsäkringar file: G in force, K on a lease to come,
// * the insurance has an end date
export type HomeInsuranceLfStatus = 'G' | 'K' | '*'

export const homeInsuranceLfStatus = (
  row: Pick<TenfastInvoiceRow, 'to'>,
  lease: TenfastLease
): HomeInsuranceLfStatus =>
  row.to != null ? '*' : lease.stage === 'upcoming' ? 'K' : 'G'

// The insured tenant: the first private tenant with a personal identity number
export const findInsuredTenant = (
  lease: TenfastLease
): (TenfastTenant & { idbeteckning: string }) | undefined =>
  lease.hyresgaster.find(
    (tenant): tenant is TenfastTenant & { idbeteckning: string } =>
      !tenant.isCompany && !!tenant.idbeteckning
  )
