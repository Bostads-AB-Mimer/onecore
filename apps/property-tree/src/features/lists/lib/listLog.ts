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

/** What a log row says changed: a heading and the addresses. */
export const describeChange = (
  entry: Pick<ListLogEntry, 'previousRecipient' | 'recipient'>
): { title: string; detail: string } =>
  entry.previousRecipient === null
    ? { title: 'Mottagare tillagd', detail: entry.recipient }
    : {
        title: 'Mottagare ändrad',
        detail: `${entry.previousRecipient} → ${entry.recipient}`,
      }
