import type { HomeInsuranceAdapterError } from '../../../adapters/leasing-adapter/leases'

/**
 * The status each home insurance error answers with. Leasing's codes keep
 * the status leasing gave them, so core answers 1:1.
 */
export const HOME_INSURANCE_ERROR_STATUS: Record<
  HomeInsuranceAdapterError,
  number
> = {
  'lease-not-found': 404,
  'home-insurance-row-not-found': 404,
  'home-insurance-row-changed': 409,
  'home-insurance-already-exists': 422,
  'end-date-before-start': 400,
  'end-date-unchanged': 400,
  'invalid-request': 400,
  'upstream-failed': 503,
  unknown: 500,
}

export const HOME_INSURANCE_ERROR_REASON: Record<
  HomeInsuranceAdapterError,
  string
> = {
  'lease-not-found': 'The lease was not found',
  'home-insurance-row-not-found': 'The lease has no home insurance row',
  'home-insurance-row-changed':
    'The home insurance row was changed by someone else. Read it again',
  'home-insurance-already-exists': 'The lease already has home insurance',
  'end-date-before-start': "The end date is before the row's first day",
  'end-date-unchanged': 'The row already ends on that date',
  'invalid-request': 'The request is invalid',
  'upstream-failed': 'The leasing system could not be read or written',
  unknown: 'Unexpected response from the leasing service',
}

/** Answers a failed home insurance call with leasing's status and code. */
export const sendHomeInsuranceFailure = (
  ctx: { status: number; body: unknown },
  failure: { err: HomeInsuranceAdapterError; detail?: string },
  metadata: object
) => {
  ctx.status = HOME_INSURANCE_ERROR_STATUS[failure.err]
  ctx.body = {
    error: failure.err,
    reason: failure.detail || HOME_INSURANCE_ERROR_REASON[failure.err],
    ...metadata,
  }
}
