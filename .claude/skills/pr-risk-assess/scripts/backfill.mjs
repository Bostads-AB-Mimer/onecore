#!/usr/bin/env node
// One-off: risk-label the PRs that are open when the pr-risk workflow lands.
//
//   node backfill.mjs [--dry-run] [--apply] [--pr <number>]
//                     [--max-age-days 90] [--include-drafts]
//                     [--repo owner/name] [--out <dir>]
//
// --dry-run (the default) changes nothing: it scores every open PR into
// main, epic/** or release/** with the fixed rules and prints the tier it
// would get, plus the comment, to --out. --apply runs the pr-risk workflow
// once per PR (workflow_dispatch), so labels and comments come from the
// workflow's bot account, exactly as on a push. Run it from the repo root,
// after pr-risk.yaml is on main.

import { execFileSync } from 'node:child_process'
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { assess, assessRefs, parseDiff } from './signals.mjs'
import { MARKER, renderComment } from './render.mjs'

const DEFAULT_REPO = 'Bostads-AB-Mimer/onecore'
const BASES = /^(main|epic\/.+|release\/.+)$/
const WORKFLOW = 'pr-risk.yaml'
const DAY_MS = 24 * 60 * 60 * 1000

const run = (command, args) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

// Which open PRs the backfill covers, and why the others are skipped.
export function selectPrs(
  prs,
  { now, maxAgeDays = 90, includeDrafts = false, only = null }
) {
  const selected = []
  const skipped = []
  for (const pr of prs) {
    const skip = (reason) => skipped.push({ number: pr.number, reason })
    if (only !== null && pr.number !== only) continue
    if (!BASES.test(pr.baseRefName)) skip(`base ${pr.baseRefName}`)
    else if (pr.isCrossRepository) skip('fork')
    else if (pr.isDraft && !includeDrafts) skip('draft')
    else if (now - Date.parse(pr.updatedAt) > maxAgeDays * DAY_MS)
      skip(`not updated in ${maxAgeDays} days`)
    else selected.push(pr)
  }
  return { selected, skipped }
}

export const currentRiskLabel = (pr) =>
  (pr.labels ?? []).map((l) => l.name).find((n) => n.startsWith('risk:')) ??
  null

// One line per PR for the dry-run table.
export function summaryRow(item) {
  if (item.error)
    return `| #${item.number} | ${item.base} | - | - | could not score: ${item.error} |`
  const change =
    item.currentLabel === `risk:${item.floor}`
      ? 'unchanged'
      : `${item.currentLabel ?? 'none'} → risk:${item.floor}`
  const rules = item.rules
    .filter((r) => r !== 'size')
    .slice(0, 4)
    .join(', ')
  return `| #${item.number} | ${item.base} | ${item.floor} | ${change} | ${rules || '-'} (${item.source}) |`
}

// Scores one PR from local git (fetching its head and base), falling back to
// `gh pr diff` when git can't fetch.
function scorePr(pr, repo) {
  const meta = {
    branch: pr.headRefName,
    baseBranch: pr.baseRefName,
    title: pr.title,
  }
  try {
    run('git', [
      'fetch',
      '--no-tags',
      '--quiet',
      'origin',
      `refs/pull/${pr.number}/head`,
    ])
    const head = run('git', ['rev-parse', 'FETCH_HEAD']).trim()
    run('git', [
      'fetch',
      '--no-tags',
      '--quiet',
      'origin',
      `refs/heads/${pr.baseRefName}`,
    ])
    const base = run('git', ['rev-parse', 'FETCH_HEAD']).trim()
    return { ...assessRefs({ base, head, ...meta }), source: 'git' }
  } catch (gitErr) {
    try {
      const diff = run('gh', ['pr', 'diff', String(pr.number), '--repo', repo])
      return { ...assess(parseDiff(diff), meta), source: 'gh pr diff' }
    } catch (ghErr) {
      throw new Error(
        `${String(gitErr.message).split('\n')[0]}; gh: ${String(ghErr.stderr ?? ghErr.message).split('\n')[0]}`
      )
    }
  }
}

export function parseArgs(argv) {
  const flags = new Set(['dry-run', 'apply', 'include-drafts'])
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--'))
      throw new Error(`Unexpected argument: ${argv[i]}`)
    const key = argv[i].slice(2)
    if (flags.has(key)) {
      args[key] = true
    } else {
      args[key] = argv[i + 1] ?? ''
      i += 1
    }
  }
  if (args.apply && args['dry-run'])
    throw new Error('Choose --dry-run or --apply, not both')
  return args
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const repo = args.repo || DEFAULT_REPO
  const apply = Boolean(args.apply)
  const outDir = args.out || null

  const open = JSON.parse(
    run('gh', [
      'pr',
      'list',
      '--repo',
      repo,
      '--state',
      'open',
      '--limit',
      '500',
      '--json',
      'number,title,headRefName,baseRefName,isDraft,isCrossRepository,updatedAt,labels',
    ])
  )
  const { selected, skipped } = selectPrs(open, {
    now: Date.now(),
    maxAgeDays: Number(args['max-age-days'] || 90),
    includeDrafts: Boolean(args['include-drafts']),
    only: args.pr ? Number(args.pr) : null,
  })

  const results = selected.map((pr) => {
    const base = pr.baseRefName
    try {
      const signals = scorePr(pr, repo)
      return {
        number: pr.number,
        title: pr.title,
        base,
        floor: signals.floor,
        currentLabel: currentRiskLabel(pr),
        rules: signals.triggered_rules.map((r) => r.rule),
        source: signals.source,
        comment: renderComment({ signals, final: signals.floor, repo }),
      }
    } catch (err) {
      return { number: pr.number, title: pr.title, base, error: err.message }
    }
  })

  const scored = results.filter((r) => !r.error)
  const counts = { low: 0, medium: 0, high: 0 }
  for (const r of scored) counts[r.floor] += 1
  const report = [
    `# pr-risk backfill (${apply ? 'apply' : 'dry run'}), ${new Date().toISOString()}`,
    '',
    `${open.length} open PRs; ${selected.length} selected, ${skipped.length} skipped, ${results.length - scored.length} could not be scored.`,
    `Tiers: low ${counts.low}, medium ${counts.medium}, high ${counts.high}.`,
    '',
    '| PR | Base | Tier | Label | Rules (source) |',
    '| --- | --- | --- | --- | --- |',
    ...results.map(summaryRow),
    '',
    '## Skipped',
    '',
    ...skipped.map((s) => `- #${s.number}: ${s.reason}`),
  ].join('\n')
  console.log(report)

  if (outDir) {
    mkdirSync(outDir, { recursive: true })
    writeFileSync(join(outDir, 'backfill-report.md'), `${report}\n`)
    writeFileSync(
      join(outDir, 'backfill-results.json'),
      `${JSON.stringify({ results, skipped }, null, 2)}\n`
    )
    writeFileSync(
      join(outDir, 'backfill-comments.md'),
      scored
        .map(
          (r) =>
            `## #${r.number} ${r.title}\n\n${r.comment.replace(MARKER, '')}`
        )
        .join('\n\n---\n\n')
    )
  }

  if (!apply) return
  // The workflow labels and comments as its bot, so later pushes update the
  // same comment.
  run('gh', ['workflow', 'view', WORKFLOW, '--repo', repo])
  for (const r of scored) {
    run('gh', [
      'workflow',
      'run',
      WORKFLOW,
      '--repo',
      repo,
      '-f',
      `pr_number=${r.number}`,
    ])
    console.log(`dispatched ${WORKFLOW} for #${r.number}`)
  }
}

function isMain() {
  if (!process.argv[1]) return false
  try {
    return (
      realpathSync(process.argv[1]) ===
      realpathSync(fileURLToPath(import.meta.url))
    )
  } catch {
    return false
  }
}

if (isMain()) {
  try {
    main()
  } catch (err) {
    console.error(`backfill: ${err.message}`)
    process.exit(1)
  }
}
