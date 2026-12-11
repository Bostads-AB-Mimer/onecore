import { formatAbsoluteTime } from './dateUtils'

// Stands in for the signature while the user hasn't loaded. Comments are free
// text, so the line is marked as unknown rather than blocking the user.
const UNKNOWN_SIGNATURE = 'Okänd'

/**
 * Formats a signature line, e.g. "2024-01-15 14:30 KARLIN".
 */
export function formatSignatureLine(
  signature: string | undefined,
  date: Date
): string {
  return `${formatAbsoluteTime(date)} ${signature ?? UNKNOWN_SIGNATURE}`
}
