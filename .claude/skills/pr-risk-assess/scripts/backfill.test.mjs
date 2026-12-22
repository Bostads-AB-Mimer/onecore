import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  baseHasWorkflow,
  currentRiskLabel,
  parseArgs,
  selectPrs,
  splitByWorkflow,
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
  assert.deepEqual(parseArgs(['--pr', '1004', '--exclude-drafts']), {
    pr: '1004',
    'exclude-drafts': true,
  })
  assert.equal(parseArgs(['--apply']).apply, true)
  assert.throws(() => parseArgs(['--apply', '--dry-run']))
  assert.throws(() => parseArgs(['1004']))
  // An unknown option is refused instead of swallowing the next argument.
  assert.throws(() => parseArgs(['--include-drafts', '--apply']), /Unknown/)
})

test('selectPrs covers main, epic and release bases and drafts, and says why it skips', () => {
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
    [1, 2, 3, 5]
  )
  assert.deepEqual(skipped, [
    { number: 4, reason: 'base feature/other' },
    { number: 6, reason: 'fork' },
    { number: 7, reason: 'not updated in 90 days' },
  ])
})

test('selectPrs can exclude drafts, widen the age and pick one PR', () => {
  const prs = [
    pr(5, { isDraft: true }),
    pr(7, { updatedAt: '2026-08-01T00:00:00Z' }),
  ]

  assert.deepEqual(selectPrs(prs, { now: NOW, excludeDrafts: true }).skipped, [
    { number: 5, reason: 'draft' },
    { number: 7, reason: 'not updated in 90 days' },
  ])
  assert.equal(selectPrs(prs, { now: NOW }).selected.length, 1)
  assert.equal(selectPrs(prs, { now: NOW, maxAgeDays: 365 }).selected.length, 2)
  const only = selectPrs(prs, { now: NOW, only: 5 })
  assert.deepEqual(
    only.selected.map((p) => p.number),
    [5]
  )
  assert.deepEqual(only.skipped, [])
})

test('the summary row shows the label change, top rules and errors', () => {
  assert.equal(
    currentRiskLabel(
      pr(1, {
        labels: [
          { name: 'bug' },
          { name: 'risk:accepted' },
          { name: 'risk:low' },
        ],
      })
    ),
    'risk:low'
  )
  assert.equal(
    currentRiskLabel(pr(1, { labels: [{ name: 'risk:accepted' }] })),
    null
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

test('baseHasWorkflow decides by HTTP status: 200 yes, 404 no, else unknown', () => {
  const calls = []
  const answer = (status) => (args) => {
    calls.push(args)
    return { status, data: null }
  }

  assert.equal(baseHasWorkflow('o/r', 'main', answer(200)), true)
  assert.equal(baseHasWorkflow('o/r', 'epic/mim-1-x', answer(404)), false)
  assert.throws(
    () => baseHasWorkflow('o/r', 'main', answer(403)),
    /HTTP 403 checking main/
  )
  assert.deepEqual(calls[1], [
    'repos/o/r/contents/.github/workflows/pr-risk.yaml?ref=epic%2Fmim-1-x',
  ])
})

test('splitByWorkflow skips PRs into a base without the workflow, checking each base once', () => {
  const checked = []
  const hasWorkflow = (base) => {
    checked.push(base)
    if (base === 'epic/broken') throw new Error('HTTP 502 checking epic/broken')
    return base === 'main'
  }

  const { selected, skipped, failed } = splitByWorkflow(
    [
      pr(1),
      pr(2, { baseRefName: 'epic/old' }),
      pr(3),
      pr(4, { baseRefName: 'epic/old' }),
      pr(5, { baseRefName: 'epic/broken' }),
    ],
    hasWorkflow
  )

  assert.deepEqual(
    selected.map((p) => p.number),
    [1, 3]
  )
  assert.deepEqual(skipped, [
    {
      number: 2,
      reason: 'base epic/old does not have .github/workflows/pr-risk.yaml yet',
    },
    {
      number: 4,
      reason: 'base epic/old does not have .github/workflows/pr-risk.yaml yet',
    },
  ])
  // A failed check is neither selected nor skipped: it is reported as an
  // error, so the PR is not dispatched on an unknown answer.
  assert.deepEqual(
    failed.map((f) => [f.pr.number, f.error]),
    [[5, 'HTTP 502 checking epic/broken']]
  )
  assert.deepEqual(checked, ['main', 'epic/old', 'epic/broken'])
})
