import type { ListLogEntry } from '@/services/api/core/listsService'

const formatter = new Intl.DateTimeFormat('sv-SE', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Stockholm',
})

/** "9 dec. 2026 14:02", in Swedish time. */
export const formatLogDate = (changedAt: string): string =>
  formatter.format(new Date(changedAt))

const rows = (count: number) => `${count} ${count === 1 ? 'rad' : 'rader'}`

/** What a log row says happened: a heading and the details. */
export const describeChange = (
  entry: Pick<
    ListLogEntry,
    'event' | 'previousRecipient' | 'recipient' | 'rowCount'
  >
): { title: string; detail: string } => {
  if (entry.event === 'sent')
    return {
      title: 'Lista skickad',
      detail:
        entry.rowCount === null
          ? `Till ${entry.recipient}`
          : `Till ${entry.recipient} · ${rows(entry.rowCount)}`,
    }
  return entry.previousRecipient === null
    ? { title: 'Mottagare tillagd', detail: entry.recipient }
    : {
        title: 'Mottagare ändrad',
        detail: `${entry.previousRecipient} → ${entry.recipient}`,
      }
}
