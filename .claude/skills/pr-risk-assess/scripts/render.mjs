#!/usr/bin/env node
// Renders the PR risk comment from the signals JSON (and, later, Claude's
// result). No network.
//
//   node render.mjs --signals signals.json --final <low|medium|high>
//                   [--llm llm.json] [--rules-from main|pr] [--repo owner/name]
//
// Everything that comes from the diff (file paths, schema details) or from
// Claude is untrusted: it is escaped so it can't ping people, add links or
// images, or fake the marker that identifies the comment.

import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const MARKER = '<!-- pr-risk:v1 -->'
export const TIERS = ['low', 'medium', 'high']

const DEFAULT_REPO = 'Bostads-AB-Mimer/onecore'
const RULES_DOC = '.claude/skills/pr-risk-assess/references/signals.md'
const FILES_PER_RULE = 5
const MAX_PATH = 200
// GitHub rejects comments over 65,536 characters.
const MAX_COMMENT = 60000
const TICKET = /^(MIM|UTH|AVTAL|DEV|EKO)-\d+$/
export const REPO = /^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/

const TIER_MEANING = {
  low: 'no risk signal in the diff',
  medium: 'business logic or a shared contract',
  high: 'auth, data, messaging, an external write or a very large change',
}

const LLM_SHAPE = {
  tier: (v) => TIERS.includes(v),
  confidence: (v) => Number.isInteger(v) && v >= 0 && v <= 10,
  ticket_match: (v) => ['yes', 'partial', 'no', 'no-ticket'].includes(v),
  reversible: (v) => typeof v === 'boolean',
  blast_radius: (v) =>
    Array.isArray(v) &&
    v.length <= 10 &&
    v.every((s) => typeof s === 'string' && s.length <= 200),
  rationale: (v) => typeof v === 'string' && v.length <= 800,
}

// Accepts Claude's result only in the fixed shape; anything else is null and
// the label falls back to the floor.
export function parseLlmResult(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const keys = Object.keys(value).sort()
  if (keys.join() !== Object.keys(LLM_SHAPE).sort().join()) return null
  for (const [key, valid] of Object.entries(LLM_SHAPE)) {
    if (!valid(value[key])) return null
  }
  return value
}

// Plain text that renders as text: no HTML, mentions, links, images,
// emphasis or table breaks.
export function escapeText(text) {
  return String(text)
    .replace(/[\r\n]+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/([\\`*_{}[\]()#+!|~])/g, '\\$1')
    .replace(/@/g, '@\u200b')
}

// A path or identifier in a code span. Code spans render no markdown or
// HTML; only a backtick or a table pipe can break out.
export function codeSpan(text) {
  let value = String(text).replace(/[\r\n`]/g, '')
  if (value.length > MAX_PATH) value = `${value.slice(0, MAX_PATH - 1)}…`
  return `\`${value.replace(/\|/g, '\\|')}\``
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

function rulesTable(rules) {
  const rows = rules.map((r) => {
    const items = [...(r.files ?? []), ...(r.details ?? [])]
    const shown = items.slice(0, FILES_PER_RULE).map(codeSpan)
    if (items.length > FILES_PER_RULE) {
      shown.push(`and ${items.length - FILES_PER_RULE} more`)
    }
    return `| ${codeSpan(r.rule)} | ${escapeText(r.floor)} | ${escapeText(r.reason)} | ${shown.join('<br>')} |`
  })
  return ['| Rule | Tier | Why | Files |', '| --- | --- | --- | --- |', ...rows]
}

function llmSection(llm, llmNote) {
  if (!llm) {
    // The note is our own text, never Claude's.
    return [`**Claude:** ${llmNote ?? 'not run (fixed rules only)'}`]
  }
  const lines = [
    `**Claude:** ${escapeText(llm.tier)} (confidence ${llm.confidence}/10, ticket match: ${escapeText(llm.ticket_match)}, ${llm.reversible ? 'reversible' : 'hard to revert'})`,
    '',
    `> ${escapeText(llm.rationale)}`,
  ]
  if (llm.blast_radius.length > 0) {
    lines.push(
      '',
      'Blast radius:',
      ...llm.blast_radius.map((b) => `- ${escapeText(b)}`)
    )
  }
  return lines
}

export function renderComment({
  signals,
  final,
  llm = null,
  llmNote = null,
  rulesFrom = 'main',
  repo = DEFAULT_REPO,
}) {
  if (!TIERS.includes(final)) throw new Error(`Not a tier: ${final}`)
  if (!TIERS.includes(signals.floor)) {
    throw new Error(`Not a tier: ${signals.floor}`)
  }
  const repoSlug = REPO.test(repo) ? repo : DEFAULT_REPO
  const rules = signals.triggered_rules ?? []
  const stats = signals.stats ?? {}
  const ticket = TICKET.test(signals.ticket_id ?? '')
    ? `[${signals.ticket_id}](https://linear.app/mimer-onecore/issue/${signals.ticket_id})`
    : 'none found in the branch name or title'

  const lines = [
    MARKER,
    `### Risk: ${final}`,
    '',
    `${final}: ${TIER_MEANING[final]}. Advisory only: nothing is blocked and nothing skips review.`,
    '',
  ]
  if (signals.release_aggregate) {
    lines.push(
      'This PR merges an epic or release branch into main (release aggregate). The rules ran over the whole branch; its parts were labelled on their own PRs.',
      ''
    )
  }
  // An empty diff (say the branch is already merged into its base) has no
  // rules and no size to show.
  const empty = stats.files === 0 && rules.length === 0
  if (empty) {
    lines.push('No changes compared with the base.', '')
  } else if (rules.length > 0) {
    lines.push(...rulesTable(rules), '')
  } else {
    lines.push('No rule fired: the diff changes UI, tests or docs only.', '')
  }
  if (!empty) {
    lines.push(
      `**Size:** ${plural(stats.logic_lines ?? 0, 'logic line')} in ${plural(stats.logic_files ?? 0, 'logic file')}${(stats.packages ?? []).length > 0 ? `; packages ${stats.packages.map(codeSpan).join(', ')}` : ''}. Tests, docs, generated files and the lockfile don't count.`,
      ''
    )
  }
  lines.push(
    `**Ticket:** ${ticket}`,
    '',
    ...llmSection(llm, llmNote),
    '',
    `<sub>Floor from the fixed rules: ${signals.floor}. Final tier = the higher of the floor and Claude's tier. Rules: [references/signals.md](https://github.com/${repoSlug}/blob/main/${RULES_DOC})${rulesFrom === 'pr' ? ', run from this PR because main does not have them yet' : ''}. Updated on every push.</sub>`
  )

  const body = lines.join('\n')
  if (body.length <= MAX_COMMENT) return body
  return `${body.slice(0, MAX_COMMENT)}\n\n…(truncated)`
}

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--'))
      throw new Error(`Unexpected argument: ${argv[i]}`)
    args[argv[i].slice(2)] = argv[i + 1] ?? ''
  }
  return args
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!args.signals || !args.final) {
    console.error(
      'Usage: render.mjs --signals <file> --final <tier> [--llm <file>] [--rules-from main|pr] [--repo owner/name]'
    )
    process.exit(2)
  }
  const signals = JSON.parse(readFileSync(args.signals, 'utf8'))
  const llm = args.llm
    ? parseLlmResult(JSON.parse(readFileSync(args.llm, 'utf8')))
    : null
  process.stdout.write(
    `${renderComment({
      signals,
      final: args.final,
      llm,
      llmNote: args.llm && !llm ? 'result rejected (wrong shape)' : null,
      rulesFrom: args['rules-from'] || 'main',
      repo: args.repo || DEFAULT_REPO,
    })}\n`
  )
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
    console.error(`render: ${err.message}`)
    process.exit(1)
  }
}
