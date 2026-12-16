// Xpand may lack accounting rules (repsk) for years after this one. Those years
// fall back to the newest earlier rule, but never to one older than this.
const OLDEST_FALLBACK_YEAR = 2026

/**
 * The years to look for accounting rules in, newest first: every year from the
 * given one back to OLDEST_FALLBACK_YEAR. Earlier years have no fallback.
 */
export const getAccountingRuleYears = (year: string): string[] => {
  const years = [year]
  for (let y = Number(year) - 1; y >= OLDEST_FALLBACK_YEAR; y--) {
    years.push(y.toString())
  }
  return years
}

type AccountingRuleRow = {
  // What the rule applies to, e.g. a building, an area or a rental block.
  ruleKey: string
  ruleYear: string | number
}

/** Keeps only the rows of the latest year for each ruleKey. */
export const keepLatestAccountingRules = <T extends AccountingRuleRow>(
  rows: T[]
): T[] => {
  const latestYears = new Map<string, number>()
  for (const { ruleKey, ruleYear } of rows) {
    latestYears.set(
      ruleKey,
      Math.max(Number(ruleYear), latestYears.get(ruleKey) ?? 0)
    )
  }

  return rows.filter(
    ({ ruleKey, ruleYear }) => Number(ruleYear) === latestYears.get(ruleKey)
  )
}
