// The last year Xpand has accounting rules (repsk) for. Later years use the
// rules of this year when they have none of their own.
export const LAST_ACCOUNTING_RULES_YEAR = '2026'

/** The years to look for accounting rules in, the preferred year first. */
export const getAccountingRuleYears = (year: string): string[] =>
  Number(year) > Number(LAST_ACCOUNTING_RULES_YEAR)
    ? [year, LAST_ACCOUNTING_RULES_YEAR]
    : [year]

type AccountingRuleRow = {
  // What the rule applies to, e.g. a building or a rental block.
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
