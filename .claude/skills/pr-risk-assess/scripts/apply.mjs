#!/usr/bin/env node
// Sets the risk:<tier> label on a PR and creates or updates its one risk
// comment, through the GitHub REST API (`gh api`). Used by the pr-risk
// workflow; needs GH_TOKEN.
//
//   node apply.mjs --repo owner/name --pr <number> --tier <low|medium|high>
//                  --comment comment.md [--dry-run]
//
// With --dry-run it only reads and prints what it would change.

import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { MARKER, REPO, TIERS } from './render.mjs'

export const LABELS = {
  low: { color: '0e8a16' },
  medium: { color: 'fbca04' },
  high: { color: 'd93f0b' },
}
const LABEL_DESCRIPTION = 'Advisory merge-risk tier, see the risk comment'
// The workflow's GITHUB_TOKEN writes as this user. Only its comments are
// ours: anyone can post a comment that starts with the marker.
export const BOT_LOGIN = 'github-actions[bot]'

export const labelName = (tier) => `risk:${tier}`

// The label calls for one PR: add the tier's label, remove other risk:*
// labels. Nothing to do when it is already right.
export function planLabels(currentNames, tier) {
  const wanted = labelName(tier)
  return {
    add: currentNames.includes(wanted) ? [] : [wanted],
    remove: currentNames.filter((n) => n.startsWith('risk:') && n !== wanted),
  }
}

// The workflow's own risk comment, or null.
export function findRiskComment(comments) {
  return (
    comments.find((c) => c.login === BOT_LOGIN && c.body.startsWith(MARKER)) ??
    null
  )
}

// Runs `gh api`; `body` is sent as JSON on stdin.
export function ghApi(args, body) {
  return execFileSync(
    'gh',
    ['api', ...args, ...(body ? ['--input', '-'] : [])],
    {
      encoding: 'utf8',
      input: body ? JSON.stringify(body) : undefined,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    }
  )
}

const isNotFound = (err) =>
  /HTTP 404|Not Found/.test(String(err.stderr ?? err.message))

// Applies the tier and comment. `gh` is injectable for tests. Returns the
// actions taken (or planned, with dryRun).
export function applyRisk({
  repo,
  pr,
  tier,
  body,
  dryRun = false,
  gh = ghApi,
}) {
  if (!REPO.test(repo)) throw new Error(`Not a repo: ${repo}`)
  if (!/^\d+$/.test(String(pr))) throw new Error(`Not a PR number: ${pr}`)
  if (!TIERS.includes(tier)) throw new Error(`Not a tier: ${tier}`)
  if (!body.startsWith(MARKER)) throw new Error('Comment lacks the marker')

  const actions = []
  const write = (description, args, payload) => {
    actions.push(description)
    if (!dryRun) gh(args, payload)
  }
  const encoded = (name) => encodeURIComponent(name)

  // The label must exist before it can be added (needs issues: write).
  const wanted = labelName(tier)
  try {
    gh([`repos/${repo}/labels/${encoded(wanted)}`])
  } catch (err) {
    if (!isNotFound(err)) throw err
    write(`create label ${wanted}`, ['-X', 'POST', `repos/${repo}/labels`], {
      name: wanted,
      color: LABELS[tier].color,
      description: LABEL_DESCRIPTION,
    })
  }

  // One label name per line (gh prints jq strings raw).
  const current = gh([
    `repos/${repo}/issues/${pr}/labels`,
    '--paginate',
    '--jq',
    '.[].name',
  ])
    .split('\n')
    .map((name) => name.trim())
    .filter(Boolean)
  // Add before removing, so the PR always has a risk label.
  const { add, remove } = planLabels(current, tier)
  for (const name of add) {
    write(
      `add label ${name}`,
      ['-X', 'POST', `repos/${repo}/issues/${pr}/labels`],
      {
        labels: [name],
      }
    )
  }
  for (const name of remove) {
    write(`remove label ${name}`, [
      '-X',
      'DELETE',
      `repos/${repo}/issues/${pr}/labels/${encoded(name)}`,
    ])
  }

  const comments = gh([
    `repos/${repo}/issues/${pr}/comments`,
    '--paginate',
    '--jq',
    '.[] | {id: .id, login: .user.login, body: .body[0:40]} | @json',
  ])
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
  const existing = findRiskComment(comments)
  if (existing) {
    write(
      `update comment ${existing.id}`,
      ['-X', 'PATCH', `repos/${repo}/issues/comments/${existing.id}`],
      { body }
    )
  } else {
    write(
      'create comment',
      ['-X', 'POST', `repos/${repo}/issues/${pr}/comments`],
      {
        body,
      }
    )
  }
  return actions
}

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--'))
      throw new Error(`Unexpected argument: ${argv[i]}`)
    const key = argv[i].slice(2)
    if (key === 'dry-run') {
      args[key] = true
    } else {
      args[key] = argv[i + 1] ?? ''
      i += 1
    }
  }
  return args
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!args.repo || !args.pr || !args.tier || !args.comment) {
    console.error(
      'Usage: apply.mjs --repo owner/name --pr <number> --tier <tier> --comment <file> [--dry-run]'
    )
    process.exit(2)
  }
  const actions = applyRisk({
    repo: args.repo,
    pr: args.pr,
    tier: args.tier,
    body: readFileSync(args.comment, 'utf8'),
    dryRun: Boolean(args['dry-run']),
  })
  for (const action of actions) {
    console.log(`${args['dry-run'] ? 'would ' : ''}${action}`)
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
    console.error(`apply: ${err.message}`)
    process.exit(1)
  }
}
