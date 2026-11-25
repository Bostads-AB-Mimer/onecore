import { logger } from '@onecore/utilities'
import personnummer from 'personnummer'

/**
 * Formats personnummer to yymmddxxxx.
 * @param pnrs an array of valid personnummer
 */
export const format = (pnr: string): string => {
  try {
    return personnummer.parse(pnr).format().replace('-', '').replace('+', '')
  } catch (error) {
    logger.error(error, 'Error parsing national identity number ' + pnr)
    throw error
  }
}

export const valid = personnummer.valid

/**
 * True when the input has the shape of a personnummer: 10 or 12 digits,
 * optionally with one '-' or '+' before the last four. Checks the shape only,
 * not the checksum, so anything that might be one is caught before it is
 * sent anywhere it could be logged.
 */
export const isPersonnummerShaped = (input: string): boolean =>
  /^(\d{6}|\d{8})[-+]?\d{4}$/.test(input.trim())
