/**
 * Collects the facts for a visual review: everything that can be read from the
 * code without judgement. Reads git objects only. It never checks out, installs
 * or runs the PR's code, so a reviewer can run it on someone else's PR.
 *
 *   node facts.mjs --pr 1087            a PR on GitHub (needs gh)
 *   node facts.mjs --base origin/main   HEAD, before the PR is opened
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import {
  diffDiagrams,
  diffRoutes,
  diffTypes,
  fingerprint,
} from './code-diff.mjs'
import { git, grep, show } from './git.mjs'

const CAPABILITIES = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../references/capabilities.json', import.meta.url)),
    'utf8'
  )
)

const STATUS = {
  A: 'added',
  M: 'modified',
  D: 'removed',
  R: 'renamed',
  T: 'modified',
}

/** Parses `git diff --raw -z`. */
export function parseRawDiff(raw) {
  const parts = raw.split('\0')
  const files = []
  for (let i = 0; i < parts.length && parts[i];) {
    const [, , , sha, code] = parts[i++].split(' ')
    const status = STATUS[code[0]]
    if (!status) throw new Error(`Unknown git status ${code}`)
    if (status === 'renamed') {
      const previousPath = parts[i++]
      files.push({ path: parts[i++], previousPath, status, sha })
    } else files.push({ path: parts[i++], status, sha })
  }
  return files
}

export function classify(path) {
  if (/(^|\/)generated\//.test(path) || path === 'pnpm-lock.yaml')
    return 'generated'
  if (/\.(test|spec)\.[jt]sx?$|(^|\/)(tests?|__tests__|\.jest)\//.test(path))
    return 'test'
  if (/\.md$|^docs\//.test(path)) return 'docs'
  return 'logic'
}

/** `services/leasing/src/x.ts` -> `services/leasing`; `core/...` -> `core`. */
export function packageOf(path) {
  const [root, name, part] = path.split('/')
  if (root === 'core') return 'core'
  if (!['apps', 'services', 'libs'].includes(root) || !name) return null
  // An app's backend is deployed on its own.
  return root === 'apps' && part === 'backend'
    ? `${root}/${name}/backend`
    : `${root}/${name}`
}

// Which files and changed lines make a topic worth asking about. The words are
// matched against added and removed lines in logic files only.
const DATA_ACCESS_LINE =
  /requireRole|realm_access|protected_?identity|protectedIdentity|specialAttention|skydda|nationalRegistrationNumber|personnummer|\bpnr\b/i
const DATA_ACCESS_PATH =
  /^services\/contacts\/src\/|\/(middlewares|auth-service|auth)\/|contact-details/
const MIGRATION_PATH = /^services\/[^/]+\/(prisma\/)?migrations\//
const EXTERNAL_WRITE_PATH = /tenfast|xledger|odoo|xpand|sftp/i
const EXTERNAL_WRITE_LINE =
  /method: ['"](post|put|patch|delete)['"]|\.(post|put|patch|delete|insert|update)\(|\bmutation\b/i
const SEND_LINE = /\bsend\w*(Sms|Email)\w*\(|\/send-(email|sms)/i

/** Reasons per topic. A topic with no reason is not triggered. */
export function triggerTopics({
  files,
  changedLines,
  packages,
  endpoints,
  types,
  processes,
  dependencies,
}) {
  const logic = files.filter((f) => f.kind === 'logic')
  const topics = {
    'data-access': [],
    'hard-to-revert': [],
    process: [],
    architecture: [],
    ux: [],
  }
  const add = (topic, reason, path) => topics[topic].push({ reason, path })

  for (const { path, status } of logic) {
    const lines = changedLines.get(path) ?? []
    if (
      DATA_ACCESS_PATH.test(path) ||
      lines.some((l) => DATA_ACCESS_LINE.test(l))
    )
      add('data-access', 'permission-or-personal-data', path)
    if (MIGRATION_PATH.test(path)) add('hard-to-revert', 'migration', path)
    if (
      /^(core|services)\//.test(path) &&
      EXTERNAL_WRITE_PATH.test(path) &&
      lines.some((l) => EXTERNAL_WRITE_LINE.test(l))
    )
      add('hard-to-revert', 'external-write', path)
    if (lines.some((l) => SEND_LINE.test(l)))
      add('hard-to-revert', 'message-to-tenant', path)
    if (/^core\/src\/(processes|scripts)\//.test(path))
      add('process', 'process-code', path)
    if (/^(apps|libs\/ui)\/.*\.(tsx|css)$/.test(path))
      add('ux', 'ui-code', path)
    if (
      packageOf(path) === null &&
      status === 'added' &&
      /Dockerfile/.test(path)
    )
      add('architecture', 'new-deployable', path)
  }
  for (const p of processes) add('process', 'diagram', p.path)
  // New states and new reasons to refuse something usually mean a new rule.
  for (const t of types) {
    const changed = t.fields ? Object.values(t.fields).flat() : []
    if ([t.name, ...changed].some((n) => /status$|errorcodes?$/i.test(n)))
      add('process', 'status-or-error-code', t.file)
  }
  for (const e of endpoints)
    if (e.change === 'removed')
      add('hard-to-revert', 'endpoint-removed', e.file)
  for (const t of types)
    if (t.change === 'removed' || t.fields?.removed.length > 0)
      add('hard-to-revert', 'type-field-removed', t.file)
  const deployables = packages.filter(
    (p) => p.logicFiles > 0 && !/^libs\//.test(p.name)
  )
  if (deployables.filter((p) => !/^apps\/[^/]+$/.test(p.name)).length > 1)
    add('architecture', 'several-services', null)
  for (const p of packages)
    if (p.isNew) add('architecture', 'new-package', p.name)
  for (const d of dependencies) add('architecture', 'new-dependency', d.from)
  return Object.fromEntries(
    Object.entries(topics).filter(([, reasons]) => reasons.length > 0)
  )
}

function readChangedLines(base, head) {
  const diff = git([
    'diff',
    '-M',
    '-U0',
    '--no-color',
    '--no-ext-diff',
    '--src-prefix=a/',
    '--dst-prefix=b/',
    base,
    head,
  ])
  const result = new Map()
  let path = null
  let inHunk = false
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      inHunk = false
      path = null
    } else if (
      !inHunk &&
      (line.startsWith('+++ b/') || line.startsWith('--- a/'))
    )
      path = line.slice(6).replace(/\t$/, '')
    else if (line.startsWith('@@')) {
      inHunk = true
      if (!result.has(path)) result.set(path, [])
    } else if (inHunk && /^[+-]/.test(line))
      result.get(path).push(line.slice(1))
  }
  return result
}

/** Adapters a core service folder imports at head but not at base. */
function readNewDependencies(base, head, files) {
  const folders = new Set(
    files
      .filter((f) => f.kind === 'logic')
      .map(
        (f) =>
          f.path.match(
            /^core\/src\/(services|processes|scripts)\/[^/]+(?=\/)/
          )?.[0]
      )
      .filter(Boolean)
  )
  const adapters = (ref, folder) =>
    new Set(
      grep(['-hoE', 'adapters/[a-z-]+-adapter', ref, '--', folder, ':!*test*'])
    )
  return [...folders].flatMap((folder) => {
    const old = adapters(base, folder)
    return [...adapters(head, folder)]
      .filter((a) => !old.has(a))
      .map((a) => ({ from: folder, to: `core/src/${a}` }))
  })
}

/**
 * App files that name the endpoint's path, as `/leases/{leaseId}` or with the
 * parameter filled in from a template string. Text search, not proof.
 */
const readCallers = (head, path) => {
  const pattern = path
    .split(/\{\w+\}/)
    .map((part) => part.replace(/[.*+?^$()[\]|\\]/g, '\\$&'))
    .join('[^/]+')
  return grep([
    '-lE',
    `['"\`}]${pattern}['"\`?]`,
    head,
    '--',
    'apps',
    ':!*generated*',
    ':!*test*',
  ]).map((line) => line.slice(head.length + 1))
}

export function collectFacts({ base, head, pr = null }) {
  const files = parseRawDiff(
    git(['diff', '--raw', '-z', '-M', '--no-abbrev', base, head])
  ).map((f) => ({ ...f, kind: classify(f.path) }))
  const pairs = files.map((f) => ({
    ...f,
    read: () => [
      f.status === 'added' ? null : show(base, f.previousPath ?? f.path),
      f.status === 'removed' ? null : show(head, f.path),
    ],
  }))
  const code = pairs.filter((f) => f.kind === 'logic' && /\.ts$/.test(f.path))

  const endpoints = code
    .filter((f) =>
      /^(core|services\/[^/]+|apps\/[^/]+\/backend)\/src\//.test(f.path)
    )
    .flatMap((f) =>
      diffRoutes(...f.read()).map((r) => ({
        package: packageOf(f.path),
        ...r,
        file: r.change === 'removed' ? (f.previousPath ?? f.path) : f.path,
        // Only core's endpoints are called by the frontends.
        callers: f.path.startsWith('core/') ? readCallers(head, r.path) : [],
      }))
    )
  const types = code
    .filter((f) => /^libs\/types\/src\//.test(f.path))
    .flatMap((f) => diffTypes(...f.read()).map((t) => ({ ...t, file: f.path })))
  const processes = pairs
    .filter((f) => /(^|\/)(DOCS_[^/]*|ARCHITECTURE)\.md$/.test(f.path))
    .map((f) => ({
      path: f.path,
      status: f.status,
      diagrams: diffDiagrams(...f.read()),
    }))
    .filter((p) => p.diagrams.length > 0)

  const byPackage = Map.groupBy(
    files.filter((f) => packageOf(f.path)),
    (f) => packageOf(f.path)
  )
  const packages = [...byPackage].map(([name, list]) => ({
    name,
    files: list.length,
    logicFiles: list.filter((f) => f.kind === 'logic').length,
    isNew: git(['ls-tree', '--name-only', base, '--', name]).trim() === '',
  }))
  const dependencies = readNewDependencies(base, head, files)
  const logic = files.filter((f) => f.kind === 'logic')
  const matches = (c, path) => c.paths.some((p) => path.includes(p))
  const capabilities = CAPABILITIES.filter((c) =>
    logic.some((f) => matches(c, f.path))
  ).map((c) => c.name)
  const topics = triggerTopics({
    files,
    changedLines: readChangedLines(base, head),
    packages,
    endpoints,
    types,
    processes,
    dependencies,
  })

  const processCode = (topics.process ?? []).filter(
    (r) => r.reason === 'process-code'
  )
  const docsTouched = files.some((f) => /(^|\/)DOCS_[^/]*\.md$/.test(f.path))
  const notCovered = [
    ...(processCode.length > 0 && !docsTouched
      ? [
          {
            code: 'process-without-docs',
            paths: processCode.map((r) => r.path),
          },
        ]
      : []),
    ...endpoints
      .filter((e) => e.change === 'added' && !e.documented)
      .map((e) => ({ code: 'undocumented-endpoint', paths: [e.file] })),
  ]

  return {
    formatVersion: 1,
    pr,
    base,
    head,
    fingerprint: fingerprint(files),
    files: files.map(({ sha: _sha, ...f }) => f),
    packages,
    capabilities,
    endpoints,
    types,
    processes,
    dependencies,
    topics,
    notCovered,
  }
}

const isCommit = (sha) => {
  try {
    git(['cat-file', '-e', `${sha}^{commit}`])
    return true
  } catch {
    return false
  }
}

function resolvePr(number) {
  // gh fills in {owner} and {repo} from the clone's remote.
  const pr = JSON.parse(
    execFileSync('gh', ['api', `repos/{owner}/{repo}/pulls/${number}`], {
      encoding: 'utf8',
    })
  )
  git(['fetch', '--quiet', '--no-tags', 'origin', `refs/pull/${number}/head`])
  // Checked by sha, not FETCH_HEAD: another fetch in the same clone may have
  // moved that in the meantime.
  const head = pr.head.sha
  if (!isCommit(head))
    throw new Error(`Could not fetch ${head} from GitHub. Try again.`)
  if (!isCommit(pr.base.sha))
    git(['fetch', '--quiet', '--no-tags', 'origin', pr.base.sha])
  return {
    base: git(['merge-base', pr.base.sha, head]).trim(),
    head,
    pr: {
      number,
      title: pr.title,
      url: pr.html_url,
      author: pr.user.login,
      baseRef: pr.base.ref,
      headRef: pr.head.ref,
    },
    expectedFiles: pr.changed_files,
  }
}

function main() {
  const { values } = parseArgs({
    options: {
      pr: { type: 'string' },
      base: { type: 'string' },
      out: { type: 'string' },
    },
  })
  if (Boolean(values.pr) === Boolean(values.base))
    throw new Error('Give either --pr <number> or --base <ref>.')
  if (values.pr && !/^\d+$/.test(values.pr))
    throw new Error('--pr takes a number.')
  process.chdir(git(['rev-parse', '--show-toplevel']).trim())

  const target = values.pr
    ? resolvePr(Number(values.pr))
    : {
        base: git(['merge-base', values.base, 'HEAD']).trim(),
        head: git(['rev-parse', 'HEAD']).trim(),
      }
  const facts = collectFacts(target)
  if (
    target.expectedFiles !== undefined &&
    target.expectedFiles !== facts.files.length
  )
    throw new Error(
      `GitHub shows ${target.expectedFiles} changed files but git ${facts.files.length}. The base is wrong, so the facts would be too.`
    )
  const name = values.pr
    ? `pr-${values.pr}`
    : `commit-${facts.head.slice(0, 10)}`
  // `.cache` is gitignored: a report must never end up in this public repo.
  const out = values.out ?? join('.cache', 'visual-review', name)
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'facts.json'), `${JSON.stringify(facts, null, 2)}\n`)
  console.log(join(out, 'facts.json'))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main()
  } catch (err) {
    console.error(err instanceof Error ? err.message : err)
    process.exitCode = 1
  }
}
