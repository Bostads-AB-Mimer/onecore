#!/usr/bin/env node
// Deterministic merge-risk signals for a PR diff. No network, no LLM.
//
//   node signals.mjs --base origin/main [--head HEAD] [--branch <name>]
//                    [--base-branch main] [--title "<PR title>"]
//
// Pass a real PR title through the PR_TITLE environment variable rather
// than --title: it is untrusted text and shouldn't be pasted into a shell.
//
// Prints JSON: the risk floor (low/medium/high), the rules that fired,
// size stats and the Linear ticket id. The LLM step may raise the floor,
// never lower it.
//
// The rules are the FILE_RULES table below plus the PR-level rules in
// assess(). ../references/signals.md documents every rule in one table; a
// test checks that the two list the same rules with the same floors, so
// change both together.

import { execFileSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const TIERS = ['low', 'medium', 'high']

// Size: a low PR becomes medium above the low limits; a medium PR becomes
// high only above the high limits.
const SIZE_LIMITS = {
  low: { logicLines: 800, packages: 4 },
  medium: { logicLines: 2000, packages: 6 },
}
// A vertical feature normally touches libs/types too, so it doesn't count
// towards the package limit.
const PACKAGES_NOT_COUNTED = ['libs/types']

const ALL_CATEGORIES = ['logic', 'docs', 'test', 'generated', 'lockfile']

// Server-side code. Frontend checks (hidden buttons, polling timers) are
// not access control or scheduled jobs.
const BACKEND = /^(core|services)\/|^apps\/[^/]+\/backend\//
// Service and core source, for the backend-logic baseline.
const BACKEND_SOURCE = /^(core\/src|services\/[^/]+\/src)\//
// The property service's Prisma datasource is the Xpand database itself.
const PROPERTY_ADAPTERS = /^services\/property\/src\/adapters\//
const XPAND_PATH = new RegExp(
  `^services\\/[^/]+\\/.*(xpand|soap)|${PROPERTY_ADAPTERS.source}`,
  'i'
)
const TENFAST_PATH = /^(services|core)\/.*tenfast/i
const XLEDGER_PATH = /^(services|core)\/.*xledger/i
// The parts of libs/utilities every service runs on: the logger, the shared
// middlewares, contact-detail masking, service-to-service auth and the DB
// resource and health plumbing.
const UTILITIES_RUNTIME_DIRS =
  'logging|middlewares|contact-details|service-auth|resource|health-check'
const UTILITIES_RUNTIME = new RegExp(
  `^libs\\/utilities\\/src\\/(${UTILITIES_RUNTIME_DIRS})\\/`
)

// knex .raw( and its builder variants (.whereRaw(, .orderByRaw(, ...).
const RAW_SQL = /\.(\w*Raw|raw)\s*\(|\$(query|execute)Raw(Unsafe)?\b/
// The template literal passed to a raw call. Prisma's tagged $queryRaw`${x}`
// is parameterized; knex .raw(`${x}`) and the *Unsafe variants are not.
const RAW_SQL_TEMPLATE =
  /(?:\.(?:\w*Raw|raw)|\$(?:query|execute)RawUnsafe)\s*\(\s*`([^`]*)/
// Interpolating a SCREAMING_CASE SQL constant or a `?` placeholder list is
// how the repo builds safe dynamic SQL; anything else may be input.
const SAFE_SQL_INTERPOLATION =
  /^\s*([A-Z][A-Z0-9_]*(\[\w+\])?|\w*[pP]laceholders)\s*$/
const SQL_STATEMENT_WRITE =
  /\b(insert\s+into|update\s+\w+\s+set|delete\s+from|merge\s+into)\b/i
const SQL_WRITE = new RegExp(
  `${SQL_STATEMENT_WRITE.source}|\\.(insert|update|del|delete|merge|upsert)\\s*\\(`,
  'i'
)
// An HTTP write: `method: 'POST'` in a request config, or axios.post( and
// friends. Tenfast's hyresobjekt batch-get is a POST that only reads; a
// line-based rule can't tell it apart.
const HTTP_WRITE =
  /\bmethod\s*:\s*['"`](post|put|patch|delete)['"`]|\.(post|put|patch|delete)\s*[(<]/i
// Xledger is GraphQL: writes are mutations, wrapped in create/update/add
// functions for customers, invoices, transactions and payments.
const XLEDGER_WRITE =
  /\bmutation\b|\b(create|update|delete|add)\w*(Customer|Transaction|Invoice|Payment)\w*\s*\(/
const DELETE_ROUTE_OR_JOB =
  /\b(router|app)\.delete\s*\(|\.delete\(\s*['"`]\/|\bcron\.schedule\s*\(|\bnew\s+CronJob\s*\(|\bsetInterval\s*\(/
const ROLE_CHECK =
  /\brequireRole\s*\(|\brealm_access\b|\broles\??\.includes\s*\(/
// A dependency entry: "name": "<version spec>". The package's own
// "version" key is a release bump, not a dependency change.
const DEPENDENCY_LINE =
  /^\s*"(?!version")[^"]+"\s*:\s*"(?:[\^~<>=]*\d|\*|latest\b|next\b|workspace:|npm:|github:|git\+|https?:|file:|link:|catalog:)/
// A schema field: `name: z.string()` or `status: KeyLoanStatusSchema`.
const ZOD_FIELD = /^\s*['"]?(\w+)['"]?\s*:\s*(?:z\b|\w*Schema\b)/
const ZOD_ENUM = /z\.enum\(\s*\[([^\]]*)\]/
const MESSAGE_SEND = /\bsend\w*(Sms|Email)\w*\s*\(|\/send-(email|sms)\b/i
const PROTECTED_IDENTITY = /protected[\s_-]?identity|skyddad/i

const changedLines = (file) => [...file.addedLines, ...file.removedLines]

const interpolatesIntoRawSql = (line) => {
  const template = RAW_SQL_TEMPLATE.exec(line)?.[1] ?? ''
  return [...template.matchAll(/\$\{([^}]*)\}/g)].some(
    ([, expression]) => !SAFE_SQL_INTERPOLATION.test(expression)
  )
}

// In the property service, Prisma model writes are mostly to Onecore's own
// tables (components, kvv areas); its Xpand writes are raw SQL statements.
const writesToXpand = (file) => {
  const write = PROPERTY_ADAPTERS.test(file.path)
    ? SQL_STATEMENT_WRITE
    : SQL_WRITE
  return file.addedLines.some((l) => write.test(l))
}

// ---------------------------------------------------------------------------
// The rule table. Each rule fires per file. `categories` limits which file
// categories it sees (default: logic only); `path` and `lines` must both
// match when given. Order is the order rules are reported in.
// ---------------------------------------------------------------------------
const FILE_RULES = [
  // --- high ---
  {
    rule: 'auth',
    floor: 'high',
    reason:
      'Changes the auth layer (public router, role gates and route-roles, token checks, service app setup)',
    // A service's app.ts is where its auth middleware is wired in.
    path: /^(core|apps\/[^/]+\/backend)\/src\/(app\.ts$|middlewares\/|services\/auth-service\/)|^services\/[^/]+\/src\/app\.ts$/,
  },
  {
    rule: 'role-gate',
    floor: 'high',
    reason:
      'Changes a role check (requireRole or an inline realm_access check)',
    path: BACKEND,
    lines: (file) => changedLines(file).some((l) => ROLE_CHECK.test(l)),
  },
  {
    rule: 'migrations',
    floor: 'high',
    reason: 'Database migration, runs once on prod data',
    path: /^services\/[^/]+\/(migrations|prisma\/migrations)\//,
  },
  {
    rule: 'messaging',
    floor: 'high',
    reason: 'Messaging path, sends real SMS and email to tenants',
    path: /^(services\/communication\/|core\/src\/(services\/communication-service|adapters\/communication-adapter)\/)/,
  },
  {
    rule: 'messaging-call',
    floor: 'high',
    reason: 'Adds or changes a call that sends SMS or email',
    lines: (file) => changedLines(file).some((l) => MESSAGE_SEND.test(l)),
  },
  {
    rule: 'node-env',
    floor: 'high',
    reason: 'Changes a NODE_ENV check (decides test vs real recipients)',
    lines: (file) => changedLines(file).some((l) => /\bNODE_ENV\b/.test(l)),
  },
  {
    rule: 'contacts',
    floor: 'high',
    reason: 'Contacts service, protected identity must fail closed',
    path: /^services\/contacts\/src\/(?!scripts\/)/,
  },
  {
    rule: 'protected-identity',
    floor: 'high',
    reason: 'Touches protected identity (skyddad identitet) handling',
    lines: (file) => changedLines(file).some((l) => PROTECTED_IDENTITY.test(l)),
  },
  {
    rule: 'shared-utilities',
    floor: 'high',
    reason:
      'Shared runtime utilities (logger, middlewares, contact-detail masking, service auth, DB resources) used by every service',
    path: UTILITIES_RUNTIME,
  },
  {
    rule: 'xpand-write',
    floor: 'high',
    reason: 'Adds a write to the Xpand database, the system of record',
    path: XPAND_PATH,
    lines: writesToXpand,
  },
  {
    rule: 'tenfast-write',
    floor: 'high',
    reason:
      'Adds or changes a write to Tenfast, the system of record for leases and invoices',
    path: TENFAST_PATH,
    lines: (file) => file.addedLines.some((l) => HTTP_WRITE.test(l)),
  },
  {
    rule: 'xledger-write',
    floor: 'high',
    reason:
      'Changes a write to Xledger (customers, invoices, payments); never resend after an unknown outcome',
    path: XLEDGER_PATH,
    lines: (file) => file.addedLines.some((l) => XLEDGER_WRITE.test(l)),
  },
  {
    rule: 'raw-sql-interpolation',
    floor: 'high',
    reason: 'Interpolates a value into raw SQL',
    lines: (file) => file.addedLines.some(interpolatesIntoRawSql),
  },
  {
    // What runs: workflows, actions, Claude settings, hooks and skill
    // scripts. Agent docs are `agent-instructions`. A .gitattributes file
    // can change how git diffs a path (e.g. mark it binary), which is what
    // every rule here reads.
    rule: 'governance',
    floor: 'high',
    reason:
      'Changes CI workflows, Claude settings, hooks, skill scripts or .gitattributes',
    categories: ALL_CATEGORIES,
    path: /^\.github\/(workflows|actions)\/|^\.github\/CODEOWNERS$|^\.claude\/(?!.*\.md$)|(^|\/)\.gitattributes$/,
  },
  {
    rule: 'infra',
    floor: 'high',
    reason: 'Changes build or deploy configuration',
    path: /(^|\/)Dockerfile$|(^|\/)k8s\/|^turbo\.json$|^pnpm-workspace\.yaml$|^docker-compose[^/]*\.ya?ml$|^\.nvmrc$/,
  },

  // --- medium ---
  {
    rule: 'contacts-tooling',
    floor: 'medium',
    reason: 'Contacts service tooling (scripts, knex config, test setup)',
    path: /^services\/contacts\/(?!src\/(?!scripts\/))/,
  },
  {
    rule: 'shared-utilities-other',
    floor: 'medium',
    reason: 'Shared helper in libs/utilities with one or a few callers',
    path: new RegExp(
      `^libs\\/utilities\\/(?!src\\/(${UTILITIES_RUNTIME_DIRS})\\/)`
    ),
  },
  {
    rule: 'xpand-adapter',
    floor: 'medium',
    reason: 'Changes an Xpand adapter',
    path: XPAND_PATH,
  },
  {
    rule: 'raw-sql',
    floor: 'medium',
    reason: 'Adds raw SQL',
    lines: (file) => file.addedLines.some((l) => RAW_SQL.test(l)),
  },
  {
    rule: 'economy',
    floor: 'medium',
    reason: 'Economy service (invoices, Xledger)',
    path: /^services\/economy\//,
  },
  {
    rule: 'shared-types',
    floor: 'medium',
    reason: 'Shared schemas between services and core, which deploy separately',
    path: /^libs\/types\//,
  },
  {
    rule: 'core-adapters',
    floor: 'medium',
    reason: 'Core adapter (status and error mapping to a service)',
    path: /^core\/src\/adapters\//,
  },
  {
    rule: 'scheduled-scripts',
    floor: 'medium',
    reason:
      'Core script that runs unattended as a CronJob (syncs, scheduled emails)',
    path: /^core\/src\/scripts\//,
  },
  {
    rule: 'core-processes',
    floor: 'medium',
    reason: 'Multi-service business process (offers, lease creation)',
    path: /^core\/src\/processes\//,
  },
  {
    rule: 'tenfast',
    floor: 'medium',
    reason: 'Tenfast integration, an external system of record for leases',
    path: TENFAST_PATH,
  },
  {
    rule: 'odoo-adapter',
    floor: 'medium',
    reason: 'Odoo adapter, a contract with the onecore-odoo repo',
    path: /^services\/work-order\/.*odoo/i,
  },
  {
    rule: 'dependencies',
    floor: 'medium',
    reason: 'Adds, removes or bumps a dependency',
    path: /(^|\/)package\.json$/,
    lines: (file) => changedLines(file).some((l) => DEPENDENCY_LINE.test(l)),
  },
  {
    rule: 'delete-route-or-job',
    floor: 'medium',
    reason: 'Adds a DELETE route or a scheduled job',
    path: BACKEND,
    lines: (file) => file.addedLines.some((l) => DELETE_ROUTE_OR_JOB.test(l)),
  },
  {
    rule: 'ci-config',
    floor: 'medium',
    reason: 'Changes CI configuration (build matrix, dependabot)',
    categories: ALL_CATEGORIES,
    path: /^\.github\/(?!(workflows|actions)\/|CODEOWNERS$)/,
  },
  {
    rule: 'agent-instructions',
    floor: 'medium',
    reason: 'Changes agent instructions (AGENTS.md, CLAUDE.md, skill docs)',
    categories: ALL_CATEGORIES,
    path: /(^|\/)(AGENTS|CLAUDE)\.md$|^\.claude\/.*\.md$/,
  },
]

// Rules decided for the whole PR in assess(), not per file.
const PR_RULES = [
  { rule: 'shared-types-field-removed', floor: 'high' },
  { rule: 'release-aggregate', floor: 'high' },
  { rule: 'lockfile-only', floor: 'medium' },
  { rule: 'generated-without-source', floor: 'medium' },
  { rule: 'backend-logic', floor: 'medium' },
  { rule: 'size', floor: '+1 tier' },
]

// Every rule id with its floor, for the docs check and the comment renderer.
export const RULES = [
  ...FILE_RULES.map(({ rule, floor }) => ({ rule, floor })),
  ...PR_RULES,
]

export function classifyFile(path) {
  // Not every api-types.ts is generated: the contacts service has a
  // hand-written one.
  if (/(^|\/)generated\//.test(path)) return 'generated'
  if (/(^|\/)pnpm-lock\.yaml$/.test(path)) return 'lockfile'
  if (/\.(test|spec)\.|(^|\/)(tests?|__tests__|\.jest)\//.test(path))
    return 'test'
  if (/\.md$/i.test(path) || /^docs\//.test(path)) return 'docs'
  return 'logic'
}

function packageOf(path) {
  const parts = path.split('/')
  if (['apps', 'services', 'libs'].includes(parts[0]) && parts.length > 2) {
    return `${parts[0]}/${parts[1]}`
  }
  return parts.length > 1 ? parts[0] : 'root'
}

const maxTier = (a, b) => (TIERS.indexOf(a) >= TIERS.indexOf(b) ? a : b)
const bumpTier = (tier) =>
  TIERS[Math.min(TIERS.indexOf(tier) + 1, TIERS.length - 1)]

export function extractTicketId(branch, title) {
  for (const text of [branch, title]) {
    const match = /\b(mim|uth|avtal|dev|eko)-(\d+)\b/i.exec(text ?? '')
    if (match) return `${match[1].toUpperCase()}-${match[2]}`
  }
  return null
}

const C_ESCAPES = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13 }

// Git C-quotes a path that has `"`, `\` or control characters in it:
// "b/au\"th.ts", with non-ASCII bytes as octal (\303\251) unless
// core.quotePath is off.
function unquotePath(text) {
  if (!text.startsWith('"') || !text.endsWith('"')) return text
  const chars = Array.from(text.slice(1, -1))
  const bytes = []
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] !== '\\') {
      bytes.push(...Buffer.from(chars[i]))
    } else if (/[0-7]/.test(chars[i + 1])) {
      bytes.push(parseInt(chars.slice(i + 1, i + 4).join(''), 8))
      i += 3
    } else {
      i += 1
      bytes.push(C_ESCAPES[chars[i]] ?? chars[i].charCodeAt(0))
    }
  }
  return Buffer.from(bytes).toString('utf8')
}

// The path on a ---/+++ line, or null for /dev/null. Git appends a tab when
// the path has a space in it.
function sidePath(text) {
  const path = unquotePath(text.replace(/\t$/, ''))
  return path === '/dev/null' ? null : path.replace(/^[ab]\//, '')
}

// `diff --git a/<old> b/<new>`. Unquoted paths with spaces are ambiguous,
// so this assumes old = new; renames and ---/+++ lines correct it later.
function headerPaths(rest) {
  const quoted = /^("(?:[^"\\]|\\.)*"|\S+) ("(?:[^"\\]|\\.)*"|\S+)$/.exec(rest)
  if (quoted && (rest.startsWith('"') || rest.endsWith('"'))) {
    return [sidePath(quoted[1]), sidePath(quoted[2])]
  }
  const half = (rest.length - 1) / 2
  const [a, b] = [rest.slice(0, half), rest.slice(half + 1)]
  if (a.slice(2) === b.slice(2)) return [sidePath(a), sidePath(b)]
  const split = rest.indexOf(' b/')
  if (split < 0) return [rest, rest]
  return [sidePath(rest.slice(0, split)), sidePath(rest.slice(split + 1))]
}

// Parses `git diff --unified=0` output into one entry per file. Context
// lines (from a diff with more context, such as `gh pr diff`) are skipped.
export function parseDiff(text) {
  const files = []
  let file = null
  let inHunk = false

  for (const line of text.split(/\r?\n/)) {
    // Every file starts here; content lines always carry a +/-/space prefix.
    if (line.startsWith('diff --git ')) {
      const [, newPath] = headerPaths(line.slice('diff --git '.length))
      file = {
        path: newPath,
        oldPath: null,
        binary: false,
        addedLines: [],
        removedLines: [],
      }
      files.push(file)
      inHunk = false
      continue
    }
    if (!file) continue

    if (line.startsWith('@@')) {
      inHunk = true
    } else if (inHunk) {
      if (line.startsWith('+')) file.addedLines.push(line.slice(1))
      else if (line.startsWith('-')) file.removedLines.push(line.slice(1))
    } else if (/^(rename|copy) from /.test(line)) {
      file.oldPath = unquotePath(line.replace(/^(rename|copy) from /, ''))
    } else if (/^(rename|copy) to /.test(line)) {
      file.path = unquotePath(line.replace(/^(rename|copy) to /, ''))
    } else if (line.startsWith('+++ ')) {
      file.path = sidePath(line.slice(4)) ?? file.path
    } else if (line.startsWith('Binary files ')) {
      file.binary = true
    }
  }

  // With `git diff --text` binary content comes through as lines. A NUL byte
  // is how git itself tells binary from text; such files keep their lines
  // for the line rules but don't count towards the size.
  for (const f of files) {
    if (changedLines(f).some((l) => l.includes('\0'))) f.binary = true
  }

  return files
}

// Schema fields and z.enum values removed from a libs/types file and not
// re-added in the same file. A field that moves to another file still counts:
// callers importing it from the old schema break.
function removedSchemaEntries(file) {
  const entriesIn = (lines) => {
    const entries = new Set()
    for (const line of lines) {
      const field = ZOD_FIELD.exec(line)?.[1]
      if (field) entries.add(field)
      const values = ZOD_ENUM.exec(line)?.[1] ?? ''
      for (const [, value] of values.matchAll(/['"`]([^'"`]+)['"`]/g)) {
        entries.add(`${field ?? 'z.enum'}: enum value '${value}'`)
      }
    }
    return entries
  }
  const added = entriesIn(file.addedLines)
  return [...entriesIn(file.removedLines)].filter((e) => !added.has(e))
}

const prRule = (rule, reason, files, extra = {}) => ({
  rule,
  floor: PR_RULES.find((r) => r.rule === rule).floor,
  reason,
  files,
  ...extra,
})

export function assess(
  files,
  { branch = '', baseBranch = '', title = '' } = {}
) {
  const classified = files.map((f) => ({
    ...f,
    category: classifyFile(f.path),
  }))
  const logicFiles = classified.filter((f) => f.category === 'logic')
  const triggered = []

  for (const rule of FILE_RULES) {
    const categories = rule.categories ?? ['logic']
    // A rename counts under both paths: moving a file out of a guarded
    // directory is as risky as editing it there.
    const matchesPath = (path) =>
      categories.includes(classifyFile(path)) &&
      (!rule.path || rule.path.test(path))
    const matched = classified.filter(
      (f) =>
        (matchesPath(f.path) || (f.oldPath && matchesPath(f.oldPath))) &&
        (!rule.lines || rule.lines(f))
    )
    if (matched.length > 0) {
      triggered.push({
        rule: rule.rule,
        floor: rule.floor,
        reason: rule.reason,
        files: matched.map((f) => f.path),
      })
    }
  }

  const removals = logicFiles
    .filter((f) => f.path.startsWith('libs/types/'))
    .map((f) => ({ path: f.path, entries: removedSchemaEntries(f) }))
    .filter((r) => r.entries.length > 0)
  if (removals.length > 0) {
    triggered.push(
      prRule(
        'shared-types-field-removed',
        'Removes or renames a shared schema field or enum value that a separately deployed caller may still use',
        removals.map((r) => r.path),
        { details: [...new Set(removals.flatMap((r) => r.entries))].sort() }
      )
    )
  }

  const lockfiles = classified.filter((f) => f.category === 'lockfile')
  if (
    lockfiles.length > 0 &&
    !triggered.some((r) => r.rule === 'dependencies')
  ) {
    triggered.push(
      prRule(
        'lockfile-only',
        'Lockfile changed without a dependency change in a package.json (transitive upgrades)',
        lockfiles.map((f) => f.path)
      )
    )
  }

  const generatedFiles = classified.filter((f) => f.category === 'generated')
  const hasSourceChange = logicFiles.some((f) =>
    /^(services\/|core\/src\/services\/|libs\/types\/)/.test(f.path)
  )
  if (generatedFiles.length > 0 && !hasSourceChange) {
    triggered.push(
      prRule(
        'generated-without-source',
        'Generated types changed without a matching service, route or schema change (possibly regenerated from stale local services)',
        generatedFiles.map((f) => f.path)
      )
    )
  }

  const releaseAggregate =
    baseBranch === 'main' && /^(epic|release)\/|^develop$/.test(branch)
  if (releaseAggregate) {
    triggered.push(
      prRule(
        'release-aggregate',
        'Merges an epic or release branch into main; review the parts on their own PRs',
        []
      )
    )
  }

  // Baseline: backend logic that no other rule covers is still a behaviour
  // change in a service (#936 was a low-labelled leasing rule change that
  // needed a fix).
  const backendFiles = logicFiles.filter((f) => BACKEND_SOURCE.test(f.path))
  if (triggered.length === 0 && backendFiles.length > 0) {
    triggered.push(
      prRule(
        'backend-logic',
        'Changes backend logic in core or a service',
        backendFiles.map((f) => f.path)
      )
    )
  }

  const lineCount = (f) =>
    f.binary ? 0 : f.addedLines.length + f.removedLines.length
  const logicLines = logicFiles.reduce((sum, f) => sum + lineCount(f), 0)
  const packages = [...new Set(logicFiles.map((f) => packageOf(f.path)))].sort()
  const countedPackages = packages.filter(
    (p) => !PACKAGES_NOT_COUNTED.includes(p)
  )

  let floor = triggered.reduce((tier, r) => maxTier(tier, r.floor), 'low')

  const limits = SIZE_LIMITS[floor === 'low' ? 'low' : 'medium']
  const tooManyLines = logicLines > limits.logicLines
  const tooManyPackages = countedPackages.length > limits.packages
  if (tooManyLines || tooManyPackages) {
    const reasons = [
      tooManyLines && `${logicLines} logic lines (limit ${limits.logicLines})`,
      tooManyPackages &&
        `${countedPackages.length} packages (limit ${limits.packages})`,
    ].filter(Boolean)
    floor = bumpTier(floor)
    triggered.push({
      rule: 'size',
      floor,
      reason: `Large change, one tier up: ${reasons.join(', ')}`,
      files: [],
    })
  }

  return {
    floor,
    triggered_rules: triggered,
    stats: {
      lines_added: classified.reduce((sum, f) => sum + f.addedLines.length, 0),
      lines_deleted: classified.reduce(
        (sum, f) => sum + f.removedLines.length,
        0
      ),
      logic_lines: logicLines,
      files: classified.length,
      logic_files: logicFiles.length,
      packages,
    },
    test_files_changed: classified.filter((f) => f.category === 'test').length,
    generated_files_changed: generatedFiles.length,
    ticket_id: extractTicketId(branch, title),
    release_aggregate: releaseAggregate,
  }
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

function git(args, cwd) {
  try {
    return execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
      cwd,
      encoding: 'utf8',
      maxBuffer: 512 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch (err) {
    const stderr = String(err.stderr ?? '')
      .trim()
      .split('\n')[0]
    throw new Error(`git ${args[0]} failed: ${stderr || err.message}`)
  }
}

function resolveCommit(ref, cwd) {
  // A ref starting with "-" would be read as an option by git.
  if (ref.startsWith('-')) throw new Error(`Not a ref: ${ref}`)
  try {
    return git(
      ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`],
      cwd
    ).trim()
  } catch {
    throw new Error(`Unknown ref: ${ref}`)
  }
}

// Scores head against its merge base with base in a local repo. Used by the
// CLI and by the backfill.
export function assessRefs({
  base,
  head = 'HEAD',
  branch = '',
  baseBranch = '',
  title = '',
  cwd,
}) {
  const baseCommit = resolveCommit(base, cwd)
  const headCommit = resolveCommit(head, cwd)
  let mergeBase
  try {
    mergeBase = git(['merge-base', baseCommit, headCommit], cwd).trim()
  } catch {
    throw new Error(
      `No merge base between ${base} and ${head} (in CI, check out with fetch-depth: 0)`
    )
  }

  // Explicit prefixes and no textconv, so a user's diff.noprefix,
  // diff.mnemonicPrefix or Windows textconv drivers can't change the output.
  // --text, so a .gitattributes `-diff` or `binary` can't turn source files
  // into "Binary files differ" and hide their lines from the rules.
  const diff = git(
    [
      'diff',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '--text',
      '--no-relative',
      '--src-prefix=a/',
      '--dst-prefix=b/',
      '-M',
      '--unified=0',
      mergeBase,
      headCommit,
      '--',
    ],
    cwd
  )
  // An empty diff (the PR's changes are already in its base) is a valid
  // result: no rules fire and the floor is low.
  const files = parseDiff(diff)
  return {
    base,
    head,
    head_sha: headCommit,
    branch,
    ...assess(files, { branch, baseBranch, title }),
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!args.base) {
    console.error(
      'Usage: signals.mjs --base <ref> [--head <ref>] [--branch <name>] [--base-branch <name>] [--title <text>]'
    )
    process.exit(2)
  }
  const head = args.head || 'HEAD'
  // With --head, the branch is that ref, not whatever is checked out.
  const branch =
    args.branch ||
    process.env.GITHUB_HEAD_REF ||
    (args.head
      ? args.head.replace(/^origin\//, '')
      : git(['branch', '--show-current']).trim())
  const baseBranch =
    args['base-branch'] ||
    process.env.GITHUB_BASE_REF ||
    args.base.replace(/^origin\//, '')
  // In CI the title comes through the environment, never a shell argument.
  const title = args.title ?? process.env.PR_TITLE ?? ''

  const result = assessRefs({
    base: args.base,
    head,
    branch,
    baseBranch,
    title,
  })
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
}

// Compares real paths so the CLI also runs through a symlink or junction,
// and stays quiet when the module is imported (argv[1] is then not this file).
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
    console.error(`signals: ${err.message}`)
    process.exit(1)
  }
}
