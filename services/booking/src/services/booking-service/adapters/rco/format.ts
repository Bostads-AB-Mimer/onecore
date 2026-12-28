const OPTION_SEPARATOR = '¤'
const MINUTES_PER_DAY = 24 * 60

export const toRcoDate = (isoDate: string) => isoDate.replace(/-/g, '')

export const fromRcoDate = (rcoDate: string | null): string | null => {
  const value = rcoDate?.trim() ?? ''
  return /^\d{8}$/.test(value)
    ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`
    : null
}

export const isUnsetRcoDate = (rcoDate: string | null) =>
  ['', '0'].includes(rcoDate?.trim() ?? '')

export const parseNumberList = (value: string | null): number[] =>
  (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => /^\d+$/.test(item))
    .map(Number)

export const parseLimitList = (value: string | null): number[] =>
  (value ?? '')
    .split(',')
    .map((item) => (/^\d+$/.test(item.trim()) ? Number(item) : 0))

export const parseOptions = (value: string | null): Map<string, string> =>
  new Map(
    (value ?? '')
      .split(OPTION_SEPARATOR)
      .map((entry) => {
        const separatorIndex = entry.indexOf('=')
        return separatorIndex > 0
          ? [entry.slice(0, separatorIndex), entry.slice(separatorIndex + 1)]
          : null
      })
      .filter((entry): entry is [string, string] => entry !== null)
  )

export const positiveIntegerOption = (
  options: Map<string, string>,
  key: string
): number | null => {
  const value = Number(options.get(key))
  return Number.isInteger(value) && value > 0 ? value : null
}

export const dayTypeLetter = (dayNumber: number) =>
  String.fromCharCode('A'.charCodeAt(0) + dayNumber - 1)

export const slotMinutes = (
  startHour: number,
  startMin: number,
  endHour: number,
  endMin: number
) => {
  const start = startHour * 60 + startMin
  const end = endHour * 60 + endMin
  return { start, end: end > start ? end : end + MINUTES_PER_DAY }
}

export const buildRaStamp = (timestamp: string, user: string) =>
  `/${timestamp}/${user}/${timestamp}/${user}`
