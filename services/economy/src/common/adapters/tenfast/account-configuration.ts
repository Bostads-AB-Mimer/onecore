import { type AdapterResult } from '../../types'
import { type TenfastAccountConfiguration } from './schemas'

const normalize = (value: string | null | undefined) =>
  (value ?? '').trim().toUpperCase()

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

/**
 * The article's account configuration for a category and debit type. Several
 * matches with different accounts is an error, so that no account is picked
 * silently for the books.
 */
export const findAccountConfiguration = (
  configurations: TenfastAccountConfiguration[] | undefined,
  wanted: { categoryCode: string; debitType: string }
): AdapterResult<
  TenfastAccountConfiguration,
  'not-found' | 'conflicting-accounts'
> => {
  const [first, ...rest] = (configurations ?? []).filter((configuration) =>
    matchesAccountConfiguration(configuration, wanted)
  )

  if (!first) return { ok: false, err: 'not-found' }
  if (rest.some(({ accountNr }) => accountNr !== first.accountNr)) {
    return { ok: false, err: 'conflicting-accounts' }
  }
  return { ok: true, data: first }
}
