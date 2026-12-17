const formatter = new Intl.DateTimeFormat('sv-SE', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Stockholm',
})

/**
 * "Ändrad av Adam Z, 8 dec. 2026 14:02" for a changed setting, in Swedish
 * time. Without a name only when is given; without a time, nothing.
 */
export const formatChangedBy = (
  updatedBy: string | null,
  updatedAt: string | null
): string | null => {
  if (!updatedAt) return null
  const when = formatter.format(new Date(updatedAt))
  return updatedBy ? `Ändrad av ${updatedBy}, ${when}` : `Ändrad ${when}`
}
