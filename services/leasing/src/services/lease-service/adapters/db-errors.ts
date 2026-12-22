// MSSQL/tedious error numbers for a unique constraint violation:
// 2601 is a unique index, 2627 a unique/primary key constraint.
const UNIQUE_VIOLATION_NUMBERS = [2601, 2627]

/**
 * True when the error comes from a unique index or constraint. Used to turn
 * a write that collides with an existing row (e.g. the unique
 * ContactCode + ListingId applicant index) into a 409 instead of a 500.
 */
export const isUniqueViolation = (err: unknown): boolean => {
  const errorNumber = (candidate: unknown): number | undefined => {
    if (typeof candidate !== 'object' || candidate === null) return undefined
    // Narrowing an unknown object to read an optional field; checked below.
    const { number } = candidate as { number?: unknown }
    return typeof number === 'number' ? number : undefined
  }

  if (typeof err !== 'object' || err === null) return false
  // knex wraps the tedious error, which keeps the number on originalError.
  const { originalError } = err as { originalError?: unknown }
  return [errorNumber(err), errorNumber(originalError)].some(
    (number) =>
      number !== undefined && UNIQUE_VIOLATION_NUMBERS.includes(number)
  )
}
