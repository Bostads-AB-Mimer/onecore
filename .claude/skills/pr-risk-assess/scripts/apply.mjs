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

const TIER_LABELS = TIERS.map(labelName)

// The label calls for one PR: add the tier's label, remove the other tier
// labels. Other risk:* labels (say a human's risk:accepted) stay. Nothing to
// do when it is already right.
export function planLabels(currentNames, tier) {
  const wanted = labelName(tier)
  return {
    add: currentNames.includes(wanted) ? [] : [wanted],
    remove: currentNames.filter((n) => TIER_LABELS.includes(n) && n !== wanted),
  }
}

// The workflow's own risk comment, or null.
export function findRiskComment(comments) {
  return (
    comments.find((c) => c.login === BOT_LOGIN && c.body.startsWith(MARKER)) ??
    null
  )
}

// Runs a paginated `gh api` read. Any failure throws.
export function ghApi(args) {
  return execFileSync('gh', ['api', ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
}

// Splits `gh api --include` output into the HTTP status and the JSON body
// (null when there is none or it isn't JSON). Null when there is no status
// line, i.e. gh got no HTTP response.
export function parseResponse(text) {
  const status = /^HTTP\/[\d.]+ (\d{3})/.exec(text ?? '')
  if (!status) return null
  const gap = /\r?\n\r?\n/.exec(text)
  const raw = gap ? text.slice(gap.index + gap[0].length).trim() : ''
  let data = null
  try {
    data = raw ? JSON.parse(raw) : null
  } catch {
    // A non-JSON body (say a proxy's HTML error page): the status decides.
  }
  return { status: Number(status[1]), data }
}

// Runs one `gh api` request and returns { status, data }, so callers decide
// by HTTP status, never by gh's message text. `payload` is sent as JSON on
// stdin. Throws only when there is no HTTP response (network, auth, no gh).
export function ghRequest(args, payload) {
  let out
  try {
    out = execFileSync(
      'gh',
      ['api', '--include', ...args, ...(payload ? ['--input', '-'] : [])],
      {
        encoding: 'utf8',
        input: payload ? JSON.stringify(payload) : undefined,
        maxBuffer: 64 * 1024 * 1024,
        stdio: ['pipe', 'pipe', 'pipe'],
      }
    )
  } catch (err) {
    // gh exits 1 on an HTTP error but still prints the response.
    const response = parseResponse(err.stdout)
    if (!response) throw err
    return response
  }
  const response = parseResponse(out)
  if (!response) throw new Error(`gh api ${args.join(' ')}: no HTTP status`)
  return response
}

const isOk = (status) => status >= 200 && status < 300

// True when a 422 body lists this validation error code, e.g.
// { errors: [{ resource: 'Label', code: 'already_exists' }] }.
const hasErrorCode = (data, code) =>
  Array.isArray(data?.errors) && data.errors.some((e) => e?.code === code)

// Applies the tier and comment. `gh` (paginated reads) and `request` (single
// requests) are injectable for tests. Returns the actions taken (or planned,
// with dryRun).
export function applyRisk({
  repo,
  pr,
  tier,
  body,
  dryRun = false,
  gh = ghApi,
  request = ghRequest,
}) {
  if (!REPO.test(repo)) throw new Error(`Not a repo: ${repo}`)
  if (!/^\d+$/.test(String(pr))) throw new Error(`Not a PR number: ${pr}`)
  if (!TIERS.includes(tier)) throw new Error(`Not a tier: ${tier}`)
  if (!body.startsWith(MARKER)) throw new Error('Comment lacks the marker')

  const actions = []
  const failed = (description, response) =>
    new Error(
      `${description} failed: HTTP ${response.status}${response.data?.message ? ` (${response.data.message})` : ''}`
    )
  // `done(response)` names a failure that still leaves the wanted state (a
  // concurrent run got there first); any other failure throws.
  const write = (description, args, payload, done = () => null) => {
    if (dryRun) {
      actions.push(description)
      return
    }
    const response = request(args, payload)
    if (isOk(response.status)) {
      actions.push(description)
      return
    }
    const note = done(response)
    if (!note) throw failed(description, response)
    actions.push(`${description} (${note})`)
  }
  const encoded = (name) => encodeURIComponent(name)

  // The label must exist before it can be added (needs issues: write).
  const wanted = labelName(tier)
  const lookup = request([`repos/${repo}/labels/${encoded(wanted)}`])
  if (lookup.status === 404) {
    write(
      `create label ${wanted}`,
      ['-X', 'POST', `repos/${repo}/labels`],
      {
        name: wanted,
        color: LABELS[tier].color,
        description: LABEL_DESCRIPTION,
      },
      // Two runs at once (say during the backfill): the other one created it.
      (response) =>
        response.status === 422 && hasErrorCode(response.data, 'already_exists')
          ? 'already created'
          : null
    )
  } else if (!isOk(lookup.status)) {
    throw failed(`look up label ${wanted}`, lookup)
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
    write(
      `remove label ${name}`,
      ['-X', 'DELETE', `repos/${repo}/issues/${pr}/labels/${encoded(name)}`],
      undefined,
      // 404: the label is no longer on the PR (someone removed it meanwhile).
      (response) => (response.status === 404 ? 'already removed' : null)
    )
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
