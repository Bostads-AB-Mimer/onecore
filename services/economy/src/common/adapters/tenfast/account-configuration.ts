import { type TenfastAccountConfiguration } from './schemas'

const normalize = (value: string) => value.trim().toUpperCase()

/**
 * Whether an article's account configuration has the given debit type, and
 * the given category if there is one. Case and surrounding whitespace are
 * ignored: articles have both "HYRA" and "Hyra" as debit type in Tenfast.
 */
export const matchesAccountConfiguration = (
  configuration: Pick<
    TenfastAccountConfiguration,
    'categoryCode' | 'debitType'
  >,
  wanted: { categoryCode?: string; debitType: string }
): boolean =>
  normalize(configuration.debitType) === normalize(wanted.debitType) &&
  (wanted.categoryCode === undefined ||
    normalize(configuration.categoryCode) === normalize(wanted.categoryCode))
