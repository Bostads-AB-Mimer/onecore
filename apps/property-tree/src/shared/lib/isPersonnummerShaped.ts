/**
 * True when the input has the shape of a personnummer: 10 or 12 digits,
 * optionally with one '-' or '+' before the last four. Checks the shape only,
 * not the checksum. Used to keep personnummer out of lookup URLs, which end
 * up in request logs.
 */
export const isPersonnummerShaped = (input: string): boolean =>
  /^(\d{6}|\d{8})[-+]?\d{4}$/.test(input.trim())
