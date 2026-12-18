import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  currentRiskLabel,
  parseArgs,
  selectPrs,
  summaryRow,
} from './backfill.mjs'

const NOW = Date.parse('2026-12-07T12:00:00Z')

const pr = (number, overrides = {}) => ({
  number,
  title: `PR ${number}`,
  headRefName: `feature/mim-${number}`,
  baseRefName: 'main',
  isDraft: false,
  isCrossRepository: false,
  updatedAt: '2026-12-01T00:00:00Z',
  labels: [],
  ...overrides,
})

test('dry run is the default, and --apply cannot be combined with it', () => {
  assert.deepEqual(parseArgs([]), {})
  assert.deepEqual(parseArgs(['--pr', '1004', '--include-drafts']), {
    pr: '1004',
    'include-drafts': true,
  })
  assert.equal(parseArgs(['--apply']).apply, true)
  assert.throws(() => parseArgs(['--apply', '--dry-run']))
  assert.throws(() => parseArgs(['1004']))
})

test('selectPrs covers main, epic and release bases and says why it skips', () => {
  const { selected, skipped } = selectPrs(
    [
      pr(1),
      pr(2, { baseRefName: 'epic/mim-2064-epic' }),
      pr(3, { baseRefName: 'release/3.9' }),
      pr(4, { baseRefName: 'feature/other' }),
      pr(5, { isDraft: true }),
      pr(6, { isCrossRepository: true }),
      pr(7, { updatedAt: '2026-08-01T00:00:00Z' }),
    ],
    { now: NOW }
  )

  assert.deepEqual(
    selected.map((p) => p.number),
    [1, 2, 3]
  )
  assert.deepEqual(skipped, [
    { number: 4, reason: 'base feature/other' },
    { number: 5, reason: 'draft' },
    { number: 6, reason: 'fork' },
    { number: 7, reason: 'not updated in 90 days' },
  ])
})

test('selectPrs can include drafts, widen the age and pick one PR', () => {
  const prs = [
    pr(5, { isDraft: true }),
    pr(7, { updatedAt: '2026-08-01T00:00:00Z' }),
  ]

  assert.equal(
    selectPrs(prs, { now: NOW, includeDrafts: true }).selected.length,
    1
  )
  assert.equal(
    selectPrs(prs, { now: NOW, includeDrafts: true, maxAgeDays: 365 }).selected
      .length,
    2
  )
  const only = selectPrs(prs, { now: NOW, includeDrafts: true, only: 5 })
  assert.deepEqual(
    only.selected.map((p) => p.number),
    [5]
  )
  assert.deepEqual(only.skipped, [])
})

test('the summary row shows the label change, top rules and errors', () => {
  assert.equal(
    currentRiskLabel(
      pr(1, { labels: [{ name: 'bug' }, { name: 'risk:low' }] })
    ),
    'risk:low'
  )
  assert.equal(currentRiskLabel(pr(1)), null)

  assert.equal(
    summaryRow({
      number: 1004,
      base: 'main',
      floor: 'high',
      currentLabel: null,
      rules: ['auth', 'xpand-adapter', 'size'],
      source: 'git',
    }),
    '| #1004 | main | high | none → risk:high | auth, xpand-adapter (git) |'
  )
  assert.equal(
    summaryRow({
      number: 1,
      base: 'main',
      floor: 'low',
      currentLabel: 'risk:low',
      rules: [],
      source: 'git',
    }),
    '| #1 | main | low | unchanged | - (git) |'
  )
  assert.equal(
    summaryRow({ number: 2, base: 'main', error: 'too large' }),
    '| #2 | main | - | - | could not score: too large |'
  )
})
