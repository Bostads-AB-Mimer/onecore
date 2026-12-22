const TIME_ZONE = 'Europe/Stockholm'
const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS

const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

type LocalParts = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

const localParts = (instant: Date): LocalParts => {
  const parts = Object.fromEntries(
    formatter
      .formatToParts(instant)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, Number(part.value)])
  )
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second,
  }
}

const pad = (value: number) => String(value).padStart(2, '0')

const offsetMs = (instant: Date) => {
  const p = localParts(instant)
  const localAsUtc = Date.UTC(
    p.year,
    p.month - 1,
    p.day,
    p.hour,
    p.minute,
    p.second
  )
  return localAsUtc - Math.floor(instant.getTime() / 1000) * 1000
}

const parseIsoDate = (date: string) => {
  const [year, month, day] = date.split('-').map(Number)
  return { year, month, day }
}

export const localDate = (instant: Date): string => {
  const p = localParts(instant)
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`
}

export const localTimestamp = (instant: Date): string => {
  const p = localParts(instant)
  return `${p.year}${pad(p.month)}${pad(p.day)}${pad(p.hour)}${pad(p.minute)}${pad(p.second)}`
}

export const localToInstant = (date: string, minutesOfDay: number): Date => {
  const { year, month, day } = parseIsoDate(date)
  const wallClockAsUtc = Date.UTC(year, month - 1, day, 0, minutesOfDay)
  const firstGuess = wallClockAsUtc - offsetMs(new Date(wallClockAsUtc))
  const corrected = wallClockAsUtc - offsetMs(new Date(firstGuess))
  return new Date(corrected)
}

export const addDays = (date: string, days: number): string => {
  const { year, month, day } = parseIsoDate(date)
  return new Date(Date.UTC(year, month - 1, day) + days * DAY_MS)
    .toISOString()
    .slice(0, 10)
}

export const isoWeekday = (date: string): number => {
  const { year, month, day } = parseIsoDate(date)
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return weekday === 0 ? 7 : weekday
}

export const datesBetween = (from: string, to: string): string[] => {
  const dates: string[] = []
  for (let date = from; date <= to; date = addDays(date, 1)) {
    dates.push(date)
  }
  return dates
}

export const monthOf = (date: string) => date.slice(0, 7)
