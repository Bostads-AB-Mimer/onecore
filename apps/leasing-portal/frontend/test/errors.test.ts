import { BffRequestError, describeBffError } from '../src/api/errors'

describe('describeBffError', () => {
  it('names an expired session on 401', () => {
    expect(describeBffError(new BffRequestError(401))).toBe(
      'Sessionen har gått ut. Loggar in igen...'
    )
  })

  it('names a missing permission on 403', () => {
    expect(describeBffError(new BffRequestError(403))).toBe(
      'Du saknar behörighet till uthyrning.'
    )
  })

  it('names an invalid publication period by its error code', () => {
    expect(
      describeBffError(new BffRequestError(400, 'invalid-publication-period'))
    ).toBe('Slutdatumet kan inte vara tidigare än startdatumet.')
  })

  // UTH-402: Avbryt schemaläggning and publishing without a start date.
  it.each([
    [409, 'listing-not-scheduled', 'Annonsen är redan publicerad.'],
    [
      400,
      'published-from-required',
      'En publicerad annons måste ha ett Publicera från-datum.',
    ],
  ])('words a %i %s by its error code', (status, code, message) => {
    expect(describeBffError(new BffRequestError(status, code))).toBe(message)
  })

  it('names an invalid status transition by its error code', () => {
    expect(
      describeBffError(new BffRequestError(409, 'invalid-status-transition'))
    ).toBe(
      'Annonsen har ändrat status och kan inte publiceras längre. Ladda om sidan och försök igen.'
    )
  })

  it('falls back to a generic message for an unrecognized status or code', () => {
    expect(describeBffError(new BffRequestError(400, 'no-fields'))).toBe(
      'Kunde inte nå uthyrningstjänsten.'
    )
    expect(describeBffError(new Error('boom'))).toBe(
      'Kunde inte nå uthyrningstjänsten.'
    )
  })
})
