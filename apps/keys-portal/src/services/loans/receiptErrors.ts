/**
 * A receipt can't be produced for a reason we know and can explain, e.g. the loan's
 * borrower can't be resolved. The message is our own Swedish text, safe to show to the
 * user; any other error in the same step (network, server) is not.
 */
export class ReceiptBlockedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ReceiptBlockedError'
  }
}
