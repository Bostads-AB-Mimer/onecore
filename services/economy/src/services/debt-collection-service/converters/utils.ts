export const joinStrings = (strings: string[], separator = '') =>
  strings.join(separator)

export const leftPad = (
  value: string | number,
  length: number,
  padChar: string
) => {
  if (padChar.length != 1) {
    throw new Error('padChar must be a single character')
  }

  return value.toString().substring(0, length).padStart(length, padChar)
}

export const rightPad = (
  value: string | number,
  length: number,
  padChar: string
) => {
  if (padChar.length != 1) {
    throw new Error('padChar must be a single character')
  }

  return value.toString().substring(0, length).padEnd(length, padChar)
}

// Width of the lease id that starts the comment of posts 130 and 140, as
// agreed with Sergel: they read the period, address, object type and area at
// fixed positions after it, and take the whole lease id from post 129.
export const LEASE_REFERENCE_WIDTH = 18

/**
 * The lease id as the comment of posts 130 and 140 starts with it: padded or
 * cut to 18 characters, so the period always starts at the same position.
 * The few longer lease ids (e.g. `/141`, `/04T4`) are cut here; post 129
 * carries them whole.
 */
export const toLeaseReferenceField = (reference: string) =>
  rightPad(reference, LEASE_REFERENCE_WIDTH, ' ')

export const getYearString = (date: Date) => {
  return date.getFullYear().toString().slice(2, 4)
}

export const getMonthString = (date: Date) => {
  const month = date.getMonth() + 1
  return month < 10 ? `0${month}` : month
}

export const getDayString = (date: Date) => {
  const day = date.getDate()
  return day < 10 ? `0${day}` : day
}

export const getDateString = (date: Date) => {
  return `${getYearString(date)}${getMonthString(date)}${getDayString(date)}`
}

export const formatNumber = (value: number) => {
  return value.toFixed(2).replace('.', '')
}
