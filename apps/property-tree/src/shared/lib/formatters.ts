export const formatISODate = (isoDateString: string | null | undefined) => {
  if (!isoDateString) return '-'
  const date = new Date(isoDateString)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleDateString('sv-SE')
}

// Date + time (sv-SE, minute resolution). The shared timestamp formatter for
// dispatch/communication rows and scheduled-send confirmations — see
// formatScheduleTimestamp in shared/lib/schedule, which re-exports this.
export const formatTimestamp = (iso: string): string =>
  new Date(iso).toLocaleString('sv-SE', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })

type NameableUser = {
  username: string
  firstName?: string
  lastName?: string
  email?: string
}

export function formatUserName(user: NameableUser | null | undefined): {
  name: string
  subtitle?: string
} {
  if (!user) return { name: '—' }
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ')
  return {
    name: fullName || user.username,
    subtitle: user.email,
  }
}
