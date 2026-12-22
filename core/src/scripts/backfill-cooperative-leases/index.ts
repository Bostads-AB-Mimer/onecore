import { parseArgs } from 'node:util'

import { logger } from '@onecore/utilities'
import { LeaseChange, LeaseType } from '@onecore/types'

import { getUpdatedLeases } from '../../adapters/leasing-adapter'
import { isInScope, syncLease } from '../sync-leases'

// Leases signed from this day on were left out by sync-leases.
const DEFAULT_SINCE = '2026-11-10'

export type BackfillPlan = {
  // Every change to replay, oldest first, by lease id.
  leases: Map<string, LeaseChange[]>
  // Signed and then voided in Xpand, so they should not be in Tenfast.
  voided: string[]
  // The history of each number whose first change is not a signing: a lease
  // signed earlier was ended, and may still run in Tenfast. Never replayed,
  // not even when the number was signed again, since Tenfast could then take
  // the earlier lease for the new one.
  needsCheck: LeaseChange[][]
}

/**
 * Picks out the leases signed in the window, with what happened to them after.
 *
 * Xpand renames a voided lease and may give its number to a new one, so only
 * the changes after the last void belong to the lease that has the number now.
 */
export const planBackfill = (changes: LeaseChange[]): BackfillPlan => {
  const byLease = new Map<string, LeaseChange[]>()
  for (const change of changes) {
    byLease.set(change.leaseId, [
      ...(byLease.get(change.leaseId) ?? []),
      change,
    ])
  }

  const plan: BackfillPlan = { leases: new Map(), voided: [], needsCheck: [] }
  for (const [leaseId, history] of byLease) {
    if (history[0].action !== 'create') {
      plan.needsCheck.push(history)
      continue
    }
    const lastVoid = history.map((c) => c.action).lastIndexOf('void')
    const current = history.slice(lastVoid + 1)
    const signedAt = current.findIndex((c) => c.action === 'create')

    if (signedAt === -1) plan.voided.push(leaseId)
    else plan.leases.set(leaseId, current.slice(signedAt))
  }
  return plan
}

const describeHistory = (history: LeaseChange[]) =>
  `${history[0].leaseId} (${history.map((c) => c.action).join(', ')})`

export type BackfillResult = {
  // In a dry run: what would be sent. Tenfast is not asked, so a lease that is
  // already there is listed too.
  candidates: string[]
  synced: string[]
  outOfScope: string[]
  voided: string[]
  needsCheck: string[]
  failed: string[]
}

/**
 * One-off: brings over the cooperative tenancy leases (Kooperativ hyresrätt)
 * that sync-leases left out before it knew the contract type.
 *
 * Writes nothing unless `apply` is set. Safe to run again: a lease already in
 * Tenfast is not created twice.
 */
export const backfillCooperativeLeases = async (opts: {
  since: Date
  apply: boolean
}): Promise<BackfillResult> => {
  const changes = await getUpdatedLeases(
    opts.since,
    LeaseType.CooperativeTenancyContract
  )
  if (!changes.ok)
    throw new Error(`Failed to fetch lease changes: ${changes.err}`)

  const plan = planBackfill(changes.data)
  const result: BackfillResult = {
    candidates: [],
    synced: [],
    outOfScope: [],
    voided: plan.voided,
    needsCheck: [],
    failed: [],
  }

  // One lease at a time, to go easy on Tenfast and Xledger.
  for (const [leaseId, history] of plan.leases) {
    const actions = history.map((c) => c.action)
    try {
      if (!(await isInScope(history[0]))) {
        result.outOfScope.push(leaseId)
        continue
      }
      if (!opts.apply) {
        result.candidates.push(leaseId)
        continue
      }
      for (const change of history) await syncLease(change)
      result.synced.push(leaseId)
      logger.info({ leaseId, actions }, 'backfill: lease synced')
    } catch (err: unknown) {
      result.failed.push(leaseId)
      logger.error({ err, leaseId, actions }, 'backfill: lease failed')
    }
  }

  for (const history of plan.needsCheck) {
    try {
      // A parking space lease was never meant for Tenfast.
      if (!(await isInScope(history[0]))) continue
    } catch (err: unknown) {
      logger.error(
        { err, leaseId: history[0].leaseId },
        'backfill: object lookup failed, listing the lease to be checked'
      )
    }
    result.needsCheck.push(describeHistory(history))
  }
  if (result.needsCheck.length) {
    logger.warn(
      { leases: result.needsCheck },
      'backfill: leases signed earlier but ended since, check them in Tenfast by hand'
    )
  }

  logger.info(
    { apply: opts.apply, ...result },
    opts.apply
      ? 'backfill complete'
      : 'backfill dry run complete, nothing written. Run with --apply to write'
  )
  return result
}

const run = async () => {
  const { values } = parseArgs({
    options: {
      since: { type: 'string', default: DEFAULT_SINCE },
      apply: { type: 'boolean', default: false },
    },
  })
  const since = new Date(values.since)
  if (isNaN(since.getTime()))
    throw new Error(`--since is not a date: '${values.since}'`)

  const { failed } = await backfillCooperativeLeases({
    since,
    apply: values.apply,
  })
  if (failed.length) process.exitCode = 1
}

if (require.main === module) {
  run().catch((err: unknown) => {
    logger.error({ err }, 'backfill-cooperative-leases script failed')
    process.exitCode = 1
  })
}
