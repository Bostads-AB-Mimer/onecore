/** Rounds an amount to whole öre. EPSILON keeps e.g. 1.005 from rounding down. */
export const roundCurrency = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100
