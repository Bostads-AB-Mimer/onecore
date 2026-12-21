/**
 * One line per distinct failure message, in first-seen order. A message shared by
 * several loans is shown once, prefixed with how many loans it applies to, so returning
 * many loans that fail the same way doesn't repeat the same sentence.
 */
export function summarizeFailures(messages: string[]): string {
  const counts = new Map<string, number>()
  for (const message of messages) {
    counts.set(message, (counts.get(message) ?? 0) + 1)
  }
  return [...counts]
    .map(([message, count]) =>
      count > 1 ? `${count} lån: ${message}` : message
    )
    .join('\n')
}

/**
 * Title for a batch where at least one loan failed. "For some loans" only when another
 * loan actually went through, so the user knows whether anything was returned.
 */
export function failureTitle(
  failed: number,
  attempted: number,
  labels: { someFailed: string; allFailed: string }
): string {
  return failed < attempted ? labels.someFailed : labels.allFailed
}
