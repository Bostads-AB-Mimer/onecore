import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import {
  RULES,
  assess,
  classifyFile,
  extractTicketId,
  parseDiff,
} from './signals.mjs'

const SCRIPT = fileURLToPath(new URL('./signals.mjs', import.meta.url))

// Builds a minimal `git diff --unified=0` text for one file.
const fileDiff = (path, { added = [], removed = [], header = [] } = {}) =>
  [
    `diff --git a/${path} b/${path}`,
    ...header,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -1,${removed.length} +1,${added.length} @@`,
    ...removed.map((l) => `-${l}`),
    ...added.map((l) => `+${l}`),
  ].join('\n')

const run = (diffs, meta = {}) =>
  assess(parseDiff(diffs.join('\n')), { branch: '', title: '', ...meta })

const ruleIds = (result) => result.triggered_rules.map((r) => r.rule).sort()

test('parseDiff reads paths, renames, and added/removed lines', () => {
  const text = [
    fileDiff('core/src/a.ts', { added: ['const a = 1'], removed: ['old'] }),
    'diff --git a/libs/x.ts b/libs/y.ts',
    'similarity index 90%',
    'rename from libs/x.ts',
    'rename to libs/y.ts',
    '--- a/libs/x.ts',
    '+++ b/libs/y.ts',
    '@@ -1 +1 @@',
    '--- this removed line starts with dashes',
    '+++ this added line starts with pluses',
  ].join('\r\n')

  const files = parseDiff(text)

  assert.equal(files.length, 2)
  assert.deepEqual(files[0].addedLines, ['const a = 1'])
  assert.deepEqual(files[0].removedLines, ['old'])
  assert.equal(files[1].path, 'libs/y.ts')
  assert.equal(files[1].oldPath, 'libs/x.ts')
  assert.deepEqual(files[1].removedLines, [
    '-- this removed line starts with dashes',
  ])
  assert.deepEqual(files[1].addedLines, [
    '++ this added line starts with pluses',
  ])
})

test('parseDiff keeps binary files with zero line counts', () => {
  const text = [
    'diff --git a/libs/assets/logo.png b/libs/assets/logo.png',
    'new file mode 100644',
    'Binary files /dev/null and b/libs/assets/logo.png differ',
  ].join('\n')

  const [file] = parseDiff(text)

  assert.equal(file.path, 'libs/assets/logo.png')
  assert.equal(file.binary, true)
  assert.equal(file.addedLines.length, 0)
})

test('a file with a NUL byte is binary: line rules see it, size does not count it', () => {
  const text = fileDiff('libs/assets/logo.png', {
    added: ['\u0089PNG\u0000', ...Array.from({ length: 900 }, () => 'x')],
  })

  const files = parseDiff(text)
  const result = assess(files)

  assert.equal(files[0].binary, true)
  assert.equal(files[0].addedLines.length, 901)
  assert.equal(result.stats.logic_lines, 0)
  assert.equal(result.floor, 'low')
})

test('parseDiff starts a new file on a quoted header and unquotes its path', () => {
  const text = [
    fileDiff('apps/x/a.ts', { added: ['a'] }),
    'diff --git "a/core/src/middlewares/au\\"th.ts" "b/core/src/middlewares/au\\"th.ts"',
    'new file mode 100644',
    '--- /dev/null',
    '+++ "b/core/src/middlewares/au\\"th.ts"',
    '@@ -0,0 +1 @@',
    "+router.get('/x', requireRole('admin'), handler)",
    'diff --git "a/core/src/m\\303\\251dium.ts" "b/core/src/m\\303\\251dium.ts"',
    '--- "a/core/src/m\\303\\251dium.ts"',
    '+++ "b/core/src/m\\303\\251dium.ts"',
    '@@ -1 +1 @@',
    '+x',
  ].join('\n')

  const files = parseDiff(text)

  assert.deepEqual(
    files.map((f) => f.path),
    ['apps/x/a.ts', 'core/src/middlewares/au"th.ts', 'core/src/médium.ts']
  )
  assert.deepEqual(files[0].addedLines, ['a'])
  assert.equal(files[1].addedLines.length, 1)
})

test('parseDiff drops the tab git appends to paths with spaces', () => {
  const path = 'libs/types/src/DOCS Class Diagram.md'
  const text = [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}\t`,
    `+++ b/${path}\t`,
    '@@ -1 +1 @@',
    '-a',
    '+b',
  ].join('\n')

  const [file] = parseDiff(text)

  assert.equal(file.path, path)
  assert.equal(classifyFile(file.path), 'docs')
})

test('parseDiff reads paths from the header when there are no ---/+++ lines', () => {
  const text = [
    'diff --git a/assets/a b/logo.png b/assets/a b/logo.png',
    'Binary files a/assets/a b/logo.png and b/assets/a b/logo.png differ',
    'diff --git a/scripts/run.sh b/scripts/run.sh',
    'old mode 100644',
    'new mode 100755',
    'diff --git a/old dir/x.ts b/new dir/x.ts',
    'similarity index 100%',
    'rename from old dir/x.ts',
    'rename to new dir/x.ts',
  ].join('\n')

  const files = parseDiff(text)

  assert.deepEqual(
    files.map((f) => [f.path, f.oldPath]),
    [
      ['assets/a b/logo.png', null],
      ['scripts/run.sh', null],
      ['new dir/x.ts', 'old dir/x.ts'],
    ]
  )
})

test('parseDiff keeps the old path of a deleted file', () => {
  const text = [
    'diff --git a/core/src/gone.ts b/core/src/gone.ts',
    'deleted file mode 100644',
    '--- a/core/src/gone.ts',
    '+++ /dev/null',
    '@@ -1 +0,0 @@',
    '-a',
  ].join('\n')

  const [file] = parseDiff(text)

  assert.equal(file.path, 'core/src/gone.ts')
  assert.deepEqual(file.removedLines, ['a'])
})

test('path rules also match the old path of a rename', () => {
  const moved = (from, to) =>
    [
      `diff --git a/${from} b/${to}`,
      'similarity index 100%',
      `rename from ${from}`,
      `rename to ${to}`,
    ].join('\n')

  const auth = run([
    moved('core/src/middlewares/keycloak-auth.ts', 'core/src/lib/keycloak.ts'),
  ])
  const migration = run([
    moved(
      'services/keys/migrations/20261103_add.js',
      'services/keys/src/old/20261103_add.js'
    ),
  ])

  assert.deepEqual(ruleIds(auth), ['auth'])
  assert.deepEqual(ruleIds(migration), ['migrations'])
})

test('classifyFile separates generated, lockfile, tests, docs and logic', () => {
  assert.equal(
    classifyFile('core/src/adapters/keys-adapter/generated/api-types.ts'),
    'generated'
  )
  assert.equal(classifyFile('pnpm-lock.yaml'), 'lockfile')
  assert.equal(classifyFile('services/keys/src/tests/keys.test.ts'), 'test')
  assert.equal(classifyFile('services/contacts/.jest/sql/seed.sql'), 'test')
  assert.equal(classifyFile('apps/property-tree/src/__tests__/x.tsx'), 'test')
  assert.equal(classifyFile('docs/notes.md'), 'docs')
  assert.equal(classifyFile('AGENTS.md'), 'docs')
  assert.equal(classifyFile('core/src/app.ts'), 'logic')
})

test('apps-only UI change is low', () => {
  const result = run([
    fileDiff('apps/property-tree/src/components/Button.tsx', {
      added: ['<Button />'],
    }),
  ])

  assert.equal(result.floor, 'low')
  assert.deepEqual(result.triggered_rules, [])
})

test('tests and docs only is low even under high-risk paths', () => {
  const result = run([
    fileDiff('services/contacts/src/tests/contacts.test.ts', {
      added: ['it()'],
    }),
    fileDiff('core/src/services/auth-service/tests/jwt.test.ts', {
      added: ['it()'],
    }),
    fileDiff('README.md', { added: ['text'] }),
  ])

  assert.equal(result.floor, 'low')
  assert.equal(result.test_files_changed, 2)
})

test('auth paths are high', () => {
  const result = run([
    fileDiff('core/src/middlewares/keycloak-auth.ts', { added: ['x'] }),
  ])

  assert.equal(result.floor, 'high')
  assert.deepEqual(ruleIds(result), ['auth'])
  assert.deepEqual(result.triggered_rules[0].files, [
    'core/src/middlewares/keycloak-auth.ts',
  ])
})

test('requireRole changes outside the auth paths are high', () => {
  const result = run([
    fileDiff('core/src/services/keys-service/index.ts', {
      removed: [
        "router.delete('/keys/:id', requireRole('keys-admin'), handler)",
      ],
      added: ["router.delete('/keys/:id', handler)"],
    }),
  ])

  assert.equal(result.floor, 'high')
  assert.ok(ruleIds(result).includes('role-gate'))
})

test('knex and prisma migrations are high', () => {
  const result = run([
    fileDiff('services/keys/migrations/20261103000001_add_column.js', {
      added: ['x'],
    }),
    fileDiff('services/property/prisma/migrations/20261103_table.sql', {
      added: ['x'],
    }),
  ])

  assert.equal(result.floor, 'high')
  assert.deepEqual(
    result.triggered_rules.find((r) => r.rule === 'migrations').files.length,
    2
  )
})

test('messaging, contacts and shared runtime utilities are high', () => {
  for (const path of [
    'services/communication/src/services/infobip-service/index.ts',
    'core/src/services/communication-service/index.ts',
    'services/contacts/src/adapters/xpand/index.ts',
    'libs/utilities/src/logging/logger.ts',
    'libs/utilities/src/middlewares/error-handler.ts',
    'libs/utilities/src/contact-details/index.ts',
    'libs/utilities/src/service-auth/index.ts',
  ]) {
    assert.equal(run([fileDiff(path, { added: ['x'] })]).floor, 'high', path)
  }
})

test('a changed NODE_ENV check is high', () => {
  const result = run([
    fileDiff('services/leasing/src/config.ts', {
      added: ["const isProd = process.env.NODE_ENV === 'prod'"],
    }),
  ])

  assert.ok(ruleIds(result).includes('node-env'))
  assert.equal(result.floor, 'high')
})

test('protected identity is high in logic, not when only a test names it', () => {
  const logic = run([
    fileDiff('services/leasing/src/services/lease-service/adapters/x.ts', {
      added: ['if (contact.protectedIdentity) return redacted(contact)'],
    }),
  ])
  const testOnly = run([
    fileDiff('core/src/services/lease-service/leases.ts', {
      added: ['...contactMap.get(code),'],
    }),
    fileDiff('core/src/services/lease-service/tests/leases.test.ts', {
      added: [
        "it('never falls back to Tenfast data for a redacted contact (e.g. protected identity)', () => {",
      ],
    }),
  ])

  assert.equal(logic.floor, 'high')
  assert.ok(ruleIds(logic).includes('protected-identity'))
  assert.equal(testOnly.floor, 'medium')
  assert.deepEqual(ruleIds(testOnly), ['backend-logic'])
})

test('a message send outside the messaging paths is high', () => {
  const result = run([
    fileDiff('core/src/services/keys-service/scan-receipt.ts', {
      added: ['  const result = await communicationAdapter.sendEmail({'],
    }),
  ])

  assert.equal(result.floor, 'high')
  assert.deepEqual(ruleIds(result), ['messaging-call'])
})

test('named send functions and the communication adapter are messaging', () => {
  for (const call of [
    'await communicationAdapter.sendWorkOrderSms(sms)',
    'await communicationAdapter.sendParkingSpaceOfferEmail(offer)',
    'await sendInspectionProtocolEmail(protocol)',
  ]) {
    const result = run([
      fileDiff('core/src/processes/x/index.ts', { added: [call] }),
    ])
    assert.ok(ruleIds(result).includes('messaging-call'), call)
  }

  const adapter = run([
    fileDiff('core/src/adapters/communication-adapter/index.ts', {
      added: ['x'],
    }),
  ])
  assert.ok(ruleIds(adapter).includes('messaging'))
})

test('inline role checks in backends are role gates, frontend ones are not', () => {
  const inline = run([
    fileDiff('core/src/services/guides-service/helpers.ts', {
      removed: ['  return roles.includes(GUIDES_ADMIN_ROLE)'],
      added: ['  return roles.includes(GUIDES_ADMIN_ROLE) || true'],
    }),
  ])
  const realmAccess = run([
    fileDiff('core/src/services/property-base-service/cost-centers.ts', {
      added: ['const roles = ctx.state.user?.realm_access?.roles ?? []'],
    }),
  ])
  const frontend = run([
    fileDiff('apps/property-tree/src/entities/user/lib/roles.ts', {
      added: ['return user.roles?.includes(role)'],
    }),
  ])

  assert.ok(ruleIds(inline).includes('role-gate'))
  assert.ok(ruleIds(realmAccess).includes('role-gate'))
  assert.equal(frontend.floor, 'low')
})

test("a service's app.ts is auth, its other source is not", () => {
  const app = run([fileDiff('services/keys/src/app.ts', { added: ['x'] })])
  const route = run([
    fileDiff('services/keys/src/services/keys-service/routes/keys.ts', {
      added: ['x'],
    }),
  ])

  assert.deepEqual(ruleIds(app), ['auth'])
  assert.equal(app.floor, 'high')
  assert.deepEqual(ruleIds(route), ['backend-logic'])
})

test('the internal-portal backend auth layer is auth', () => {
  const result = run([
    fileDiff(
      'apps/internal-portal/backend/src/services/auth-service/index.ts',
      {
        added: ['x'],
      }
    ),
  ])

  assert.deepEqual(ruleIds(result), ['auth'])
})

test('the hand-written contacts api-types.ts is contacts logic, not generated', () => {
  const path = 'services/contacts/src/services/contacts-service/api-types.ts'
  const result = run([fileDiff(path, { added: ['x'] })])

  assert.equal(classifyFile(path), 'logic')
  assert.deepEqual(ruleIds(result), ['contacts'])
})

test('core scripts and Tenfast adapters are medium', () => {
  const script = run([
    fileDiff('core/src/scripts/shared/run-cmlog-sync.ts', { added: ['x'] }),
  ])
  const tenfast = run([
    fileDiff(
      'services/leasing/src/services/lease-service/adapters/tenfast/leases.ts',
      { added: ['x'] }
    ),
  ])

  assert.deepEqual(ruleIds(script), ['scheduled-scripts'])
  assert.equal(script.floor, 'medium')
  assert.deepEqual(ruleIds(tenfast), ['tenfast'])
  assert.equal(tenfast.floor, 'medium')
})

test('core business processes are medium', () => {
  const result = run([
    fileDiff('core/src/processes/parkingspaces/internal/create-offer.ts', {
      added: ['x'],
    }),
  ])

  assert.deepEqual(ruleIds(result), ['core-processes'])
  assert.equal(result.floor, 'medium')
})

test('governance and infra files are high', () => {
  for (const path of [
    '.github/workflows/ci.yaml',
    '.github/actions/pnpm-setup/action.yml',
    '.claude/settings.json',
    '.claude/skills/pr-risk-assess/scripts/signals.mjs',
    '.gitattributes',
    'services/keys/.gitattributes',
    'services/keys/Dockerfile',
    'services/property/k8s/deployment.yaml',
    'turbo.json',
    'pnpm-workspace.yaml',
  ]) {
    assert.equal(run([fileDiff(path, { added: ['x'] })]).floor, 'high', path)
  }
})

test('raw SQL is medium, and high when the same line interpolates', () => {
  const plain = run([
    fileDiff('services/keys/src/services/keys-service/adapters/keys.ts', {
      added: ["db.raw('select 1 where id = ?', [id])"],
    }),
  ])
  const interpolated = run([
    fileDiff('services/keys/src/services/keys-service/adapters/keys.ts', {
      added: ['db.raw(`select * from keys where id = ${id}`)'],
    }),
  ])

  assert.equal(plain.floor, 'medium')
  assert.deepEqual(ruleIds(plain), ['raw-sql'])
  assert.equal(interpolated.floor, 'high')
  assert.ok(ruleIds(interpolated).includes('raw-sql-interpolation'))
})

test('knex whereRaw and orderByRaw count as raw SQL', () => {
  const path = 'services/keys/src/services/keys-service/adapters/keys.ts'
  const plain = run([fileDiff(path, { added: [".orderByRaw('code desc')"] })])
  const interpolated = run([
    fileDiff(path, { added: [".whereRaw(`mptanlid = '${facilityId}'`)"] }),
  ])

  assert.deepEqual(ruleIds(plain), ['raw-sql'])
  assert.equal(interpolated.floor, 'high')
  assert.ok(ruleIds(interpolated).includes('raw-sql-interpolation'))
})

test('property service adapters are Xpand adapters, raw SQL writes are high', () => {
  const path = 'services/property/src/adapters/room-adapter.ts'
  const read = run([
    fileDiff(path, { added: ['return prisma.room.findMany({ where })'] }),
  ])
  const rawWrite = run([
    fileDiff(path, {
      added: [
        '    await tx.$executeRaw`DELETE FROM babuf WHERE keycmobj = ${id}`',
      ],
    }),
  ])
  // Prisma models here are mostly Onecore's own tables (components, kvv areas).
  const prismaWrite = run([
    fileDiff('services/property/src/adapters/component-model-adapter.ts', {
      added: ['  const model = await db.componentModels.update({'],
    }),
  ])
  const route = run([
    fileDiff('services/property/src/routes/rooms.ts', { added: ['x'] }),
  ])

  assert.deepEqual(ruleIds(read), ['xpand-adapter'])
  assert.ok(ruleIds(rawWrite).includes('xpand-write'))
  assert.deepEqual(ruleIds(prismaWrite), ['xpand-adapter'])
  assert.deepEqual(ruleIds(route), ['backend-logic'])
})

test('interpolating a SQL constant or a placeholder list is not flagged', () => {
  const path = 'services/contacts/src/adapters/xpand/contacts.ts'
  for (const line of [
    '  b.orWhereRaw(`${NORMALISED_NATIONAL_ID_SQL} LIKE ?`, [prefix])',
    '  .whereRaw(`TRIM(cmctckod) IN (${placeholders})`, chunk)',
    '  b.orWhereRaw(`(${STATUS_PREDICATE_SQL[s]})`)',
  ]) {
    const result = run([fileDiff(path, { added: [line] })])
    assert.ok(!ruleIds(result).includes('raw-sql-interpolation'), line)
    assert.ok(ruleIds(result).includes('raw-sql'), line)
  }

  const mixed = run([
    fileDiff(path, {
      added: [".whereRaw(`${COLUMN_SQL} = '${code}'`)"],
    }),
  ])
  assert.ok(ruleIds(mixed).includes('raw-sql-interpolation'))
})

test('reads in an Xpand adapter are medium, writes are high', () => {
  const path =
    'services/leasing/src/services/lease-service/adapters/xpand/xpand-db-adapter.ts'
  const read = run([fileDiff(path, { added: ["db('cmctc').select('*')"] })])
  const write = run([
    fileDiff(path, { added: ["db('cmctc').update({ cmctckod: code })"] }),
  ])

  assert.equal(read.floor, 'medium')
  assert.deepEqual(ruleIds(read), ['xpand-adapter'])
  assert.equal(write.floor, 'high')
  assert.ok(ruleIds(write).includes('xpand-write'))
})

test('Xpand-named files in apps are not Xpand adapters', () => {
  const result = run([
    fileDiff('apps/keys-portal/src/components/shared/tables/XpandTable.tsx', {
      added: ['x'],
    }),
  ])

  assert.equal(result.floor, 'low')
})

test('economy, core adapters and the Odoo adapter are medium', () => {
  for (const path of [
    'services/economy/src/services/invoice-service/index.ts',
    'core/src/adapters/keys-adapter/keys.ts',
    'services/work-order/src/services/work-order-service/adapters/odoo-adapter/index.ts',
  ]) {
    assert.equal(run([fileDiff(path, { added: ['x'] })]).floor, 'medium', path)
  }
})

test('libs/types is medium, high when a schema field is removed or renamed', () => {
  const path = 'libs/types/src/keys/schema.ts'
  const added = run([
    fileDiff(path, { added: ['  notes: z.string().optional(),'] }),
  ])
  const changed = run([
    fileDiff(path, {
      removed: ['  notes: z.string(),'],
      added: ['  notes: z.string().optional(),'],
    }),
  ])
  const renamed = run([
    fileDiff(path, {
      removed: ['  description: z.string(),'],
      added: ['  notes: z.string(),'],
    }),
  ])

  assert.equal(added.floor, 'medium')
  assert.equal(changed.floor, 'medium')
  assert.equal(renamed.floor, 'high')
  assert.deepEqual(
    renamed.triggered_rules.find((r) => r.rule === 'shared-types-field-removed')
      .details,
    ['description']
  )
})

const removedDetails = (result) =>
  result.triggered_rules.find((r) => r.rule === 'shared-types-field-removed')
    ?.details

test('a removed schema-reference field or enum value is a removal', () => {
  const path = 'libs/types/src/keys/schema.ts'
  const reference = run([
    fileDiff(path, { removed: ['  status: KeyLoanStatusSchema,'] }),
  ])
  const enumValue = run([
    fileDiff(path, {
      removed: ["  status: z.enum(['active', 'returned', 'lost']),"],
      added: ["  status: z.enum(['active', 'returned']),"],
    }),
  ])

  assert.deepEqual(removedDetails(reference), ['status'])
  assert.deepEqual(removedDetails(enumValue), ["status: enum value 'lost'"])
})

test('a field re-added in another libs/types file still counts as removed', () => {
  const result = run([
    fileDiff('libs/types/src/keys/schema.ts', {
      removed: ['  notes: z.string(),'],
    }),
    fileDiff('libs/types/src/leasing/schema.ts', {
      added: ['  notes: z.string(),'],
    }),
  ])

  assert.deepEqual(removedDetails(result), ['notes'])
  assert.deepEqual(
    result.triggered_rules.find((r) => r.rule === 'shared-types-field-removed')
      .files,
    ['libs/types/src/keys/schema.ts']
  )
})

test('dependency changes are medium, version-only bumps are not', () => {
  const dep = run([
    fileDiff('services/keys/package.json', {
      added: ['    "zod": "^3.25.0",'],
    }),
  ])
  const versionOnly = run([
    fileDiff('services/keys/package.json', {
      removed: ['  "version": "3.8.0",'],
      added: ['  "version": "3.9.0",'],
    }),
  ])

  assert.deepEqual(ruleIds(dep), ['dependencies'])
  assert.equal(dep.floor, 'medium')
  assert.equal(versionOnly.floor, 'low')
})

test('a wildcard or latest dependency spec is a dependency change', () => {
  for (const spec of ['"*"', '"latest"']) {
    const result = run([
      fileDiff('apps/keys-portal/package.json', {
        added: [`    "left-pad": ${spec},`],
      }),
    ])
    assert.deepEqual(ruleIds(result), ['dependencies'], spec)
  }
})

test('a lockfile change without a dependency change is medium', () => {
  const lockOnly = run([
    fileDiff('pnpm-lock.yaml', { added: ['  /axios@1.7.9:'] }),
  ])
  const withDependency = run([
    fileDiff('pnpm-lock.yaml', { added: ['  /zod@3.25.0:'] }),
    fileDiff('services/keys/package.json', {
      added: ['    "zod": "^3.25.0",'],
    }),
  ])

  assert.deepEqual(ruleIds(lockOnly), ['lockfile-only'])
  assert.equal(lockOnly.floor, 'medium')
  assert.deepEqual(ruleIds(withDependency), ['dependencies'])
})

test('generated types without a service or route change are flagged', () => {
  const alone = run([
    fileDiff('core/src/adapters/keys-adapter/generated/api-types.ts', {
      added: ['x'],
    }),
  ])
  const withSource = run([
    fileDiff('core/src/adapters/keys-adapter/generated/api-types.ts', {
      added: ['x'],
    }),
    fileDiff('services/keys/src/services/keys-service/routes/keys.ts', {
      added: ['x'],
    }),
  ])

  assert.deepEqual(ruleIds(alone), ['generated-without-source'])
  assert.equal(alone.floor, 'medium')
  assert.ok(!ruleIds(withSource).includes('generated-without-source'))
})

test('an added DELETE route or scheduled job is medium', () => {
  const route = run([
    fileDiff('services/leasing/src/services/listing-service/routes.ts', {
      added: ["router.delete('/listings/:id', async (ctx) => {"],
    }),
  ])
  const job = run([
    fileDiff('services/keys/src/jobs/cleanup.ts', {
      added: ['setInterval(cleanup, 60_000)'],
    }),
  ])

  assert.deepEqual(ruleIds(route), ['delete-route-or-job'])
  assert.deepEqual(ruleIds(job), ['delete-route-or-job'])
})

test('a frontend setInterval is not a scheduled job', () => {
  const result = run([
    fileDiff('apps/property-tree/src/components/CommentSection.tsx', {
      added: ['const timer = setInterval(refresh, 30_000)'],
    }),
  ])

  assert.equal(result.floor, 'low')
})

test('agent docs are medium agent-instructions, CI config is medium', () => {
  for (const path of [
    'AGENTS.md',
    'CLAUDE.md',
    'services/leasing/AGENTS.md',
    '.claude/skills/tenfast-integration.md',
    '.claude/skills/pr-risk-assess/references/signals.md',
  ]) {
    const result = run([fileDiff(path, { added: ['- rule'] })])
    assert.equal(result.floor, 'medium', path)
    assert.deepEqual(ruleIds(result), ['agent-instructions'], path)
  }

  const matrix = run([
    fileDiff('.github/build.matrix.json', { added: ['{ "package": "x" }'] }),
  ])
  assert.equal(matrix.floor, 'medium')
  assert.deepEqual(ruleIds(matrix), ['ci-config'])
})

test('size counts logic lines only and bumps the tier above 800', () => {
  const many = (n) => Array.from({ length: n }, (_, i) => `const v${i} = ${i}`)
  const big = run([
    fileDiff('apps/property-tree/src/pages/Big.tsx', { added: many(801) }),
  ])
  const bigButGenerated = run([
    fileDiff('apps/property-tree/src/pages/Small.tsx', { added: many(10) }),
    fileDiff(
      'apps/property-tree/src/services/api/core/generated/api-types.ts',
      {
        added: many(5000),
      }
    ),
    fileDiff('apps/property-tree/src/pages/Small.test.tsx', {
      added: many(2000),
    }),
  ])

  assert.equal(big.floor, 'medium')
  assert.equal(big.stats.logic_lines, 801)
  assert.ok(ruleIds(big).includes('size'))
  assert.equal(bigButGenerated.stats.logic_lines, 10)
  assert.ok(!ruleIds(bigButGenerated).includes('size'))
})

test('more than 4 packages bumps the tier, libs/types does not count', () => {
  const fivePackages = run(
    [
      'apps/property-tree',
      'apps/keys-portal',
      'apps/internal-portal',
      'libs/assets',
      'libs/dax-client',
    ].map((p) => fileDiff(`${p}/src/x.ts`, { added: ['x'] }))
  )
  const fourPlusTypes = run(
    [
      'apps/property-tree',
      'apps/keys-portal',
      'apps/internal-portal',
      'libs/assets',
    ]
      .map((p) => fileDiff(`${p}/src/x.ts`, { added: ['x'] }))
      .concat(fileDiff('libs/types/src/keys/types.ts', { added: ['x'] }))
  )

  assert.equal(fivePackages.stats.packages.length, 5)
  assert.ok(ruleIds(fivePackages).includes('size'))
  assert.equal(fivePackages.floor, 'medium')
  assert.ok(!ruleIds(fourPlusTypes).includes('size'))
})

test('a medium PR becomes high only above 2,000 logic lines or 6 packages', () => {
  const many = (n) => Array.from({ length: n }, (_, i) => `const v${i} = ${i}`)
  const economy = (n) =>
    run([
      fileDiff('services/economy/src/services/invoice-service/x.ts', {
        added: many(n),
      }),
    ])
  const sixPackages = [
    'services/economy',
    'apps/property-tree',
    'apps/keys-portal',
    'apps/internal-portal',
    'libs/assets',
    'libs/dax-client',
  ]
  const packages = (list) =>
    run(list.map((p) => fileDiff(`${p}/src/x.ts`, { added: ['x'] })))

  assert.equal(economy(1500).floor, 'medium')
  assert.ok(!ruleIds(economy(1500)).includes('size'))
  assert.equal(economy(2001).floor, 'high')
  assert.ok(ruleIds(economy(2001)).includes('size'))
  assert.equal(packages(sixPackages).floor, 'medium')
  assert.equal(packages([...sixPackages, 'apps/leasing-portal']).floor, 'high')
})

test('the size bump never goes above high', () => {
  const many = Array.from({ length: 900 }, (_, i) => `x${i}`)
  const result = run([fileDiff('core/src/app.ts', { added: many })])

  assert.equal(result.floor, 'high')
})

test('epic or release merges into main are release aggregates', () => {
  const result = run(
    [fileDiff('apps/property-tree/src/x.tsx', { added: ['x'] })],
    {
      branch: 'epic/mim-2064-epic-koppla-arenden-till-komponenter',
      baseBranch: 'main',
    }
  )

  assert.equal(result.release_aggregate, true)
  assert.equal(result.floor, 'high')
  assert.ok(ruleIds(result).includes('release-aggregate'))
})

test('extractTicketId reads branch first, then title, any case', () => {
  assert.equal(
    extractTicketId('feature/mim-2067-skriv-besiktning', ''),
    'MIM-2067'
  )
  assert.equal(extractTicketId('feat/MIM-2082-dolj', ''), 'MIM-2082')
  assert.equal(
    extractTicketId('fix/parking-bug', 'AVTAL-422: match national id'),
    'AVTAL-422'
  )
  assert.equal(extractTicketId('cursor/lf-export-7b44', 'Export headers'), null)
})

test('extractTicketId reads DEV and EKO tickets', () => {
  assert.equal(
    extractTicketId('feature/dev-106-anvand-samma-node-version', ''),
    'DEV-106'
  )
  assert.equal(extractTicketId('fix/x', 'EKO-31 Xledger export'), 'EKO-31')
})

test('stats report totals and file counts', () => {
  const result = run([
    fileDiff('core/src/a.ts', { added: ['a', 'b'], removed: ['c'] }),
    fileDiff('core/src/a.test.ts', { added: ['t'] }),
  ])

  assert.equal(result.stats.lines_added, 3)
  assert.equal(result.stats.lines_deleted, 1)
  assert.equal(result.stats.files, 2)
  assert.equal(result.stats.logic_files, 1)
  assert.equal(result.stats.logic_lines, 3)
  assert.deepEqual(result.stats.packages, ['core'])
})

test('contacts src is high, its scripts and tooling are medium', () => {
  for (const path of [
    'services/contacts/src/services/contacts-service/index.ts',
    'services/contacts/src/domain/national-id.ts',
  ]) {
    assert.deepEqual(ruleIds(run([fileDiff(path, { added: ['x'] })])), [
      'contacts',
    ])
  }
  for (const path of [
    'services/contacts/src/scripts/import-contact-relations/index.ts',
    'services/contacts/knexfile.js',
    'services/contacts/scripts/create-test-db.sh',
  ]) {
    const result = run([fileDiff(path, { added: ['x'] })])
    assert.equal(result.floor, 'medium', path)
    assert.deepEqual(ruleIds(result), ['contacts-tooling'], path)
  }
})

test('other libs/utilities helpers are medium', () => {
  for (const path of [
    'libs/utilities/src/excel/index.ts',
    'libs/utilities/src/pagination/index.ts',
    'libs/utilities/src/index.ts',
  ]) {
    const result = run([fileDiff(path, { added: ['x'] })])
    assert.equal(result.floor, 'medium', path)
    assert.deepEqual(ruleIds(result), ['shared-utilities-other'], path)
  }
})

test('a write to Tenfast is high, a read is medium', () => {
  const path =
    'services/leasing/src/services/lease-service/adapters/tenfast/tenfast-adapter.ts'
  for (const line of [
    "    method: 'post',",
    "  { method: 'PATCH', validateStatus: () => true }",
    '  const res = await axios.put(url, body)',
    '  await client.delete<Lease>(url)',
  ]) {
    const result = run([fileDiff(path, { added: [line] })])
    assert.equal(result.floor, 'high', line)
    assert.ok(ruleIds(result).includes('tenfast-write'), line)
  }

  const read = run([
    fileDiff(path, { added: ["    method: 'get',", 'await axios.get(url)'] }),
  ])
  const removedWrite = run([
    fileDiff(path, { removed: ["    method: 'post',"] }),
  ])
  assert.deepEqual(ruleIds(read), ['tenfast'])
  assert.deepEqual(ruleIds(removedWrite), ['tenfast'])
})

test('a write to Xledger is high, other economy changes are medium', () => {
  const path = 'services/economy/src/common/adapters/xledger-adapter.ts'
  for (const line of [
    '  const query = `mutation AddCustomer($input: CustomerInput!) {',
    '  return await createCustomer(contact)',
    '  await addInvoiceRows(invoiceId, rows)',
  ]) {
    const result = run([fileDiff(path, { added: [line] })])
    assert.equal(result.floor, 'high', line)
    assert.ok(ruleIds(result).includes('xledger-write'), line)
  }

  const read = run([
    fileDiff(path, {
      added: ['  const customer = await getCustomerDbId(code)'],
    }),
  ])
  assert.equal(read.floor, 'medium')
  assert.ok(!ruleIds(read).includes('xledger-write'))
})

test('backend logic no other rule covers is medium', () => {
  const backend = run([
    fileDiff('services/leasing/src/services/lease-service/get-tenant.ts', {
      added: ['  return leases.find((l) => l.endDate === null)'],
    }),
    fileDiff('apps/property-tree/src/x.tsx', { added: ['x'] }),
  ])
  const coreRoute = run([
    fileDiff('core/src/services/lease-service/index.ts', { added: ['x'] }),
  ])
  const withOtherRule = run([
    fileDiff('services/leasing/src/services/lease-service/get-tenant.ts', {
      added: ['x'],
    }),
    fileDiff('core/src/adapters/leasing-adapter/index.ts', { added: ['x'] }),
  ])
  const testsOnly = run([
    fileDiff('services/leasing/src/services/lease-service/tests/x.test.ts', {
      added: ['x'],
    }),
  ])
  const portalBackend = run([
    fileDiff('apps/internal-portal/backend/src/services/x.ts', {
      added: ['x'],
    }),
  ])

  assert.equal(backend.floor, 'medium')
  assert.deepEqual(ruleIds(backend), ['backend-logic'])
  assert.deepEqual(backend.triggered_rules[0].files, [
    'services/leasing/src/services/lease-service/get-tenant.ts',
  ])
  assert.deepEqual(ruleIds(coreRoute), ['backend-logic'])
  assert.deepEqual(ruleIds(withOtherRule), ['core-adapters'])
  assert.equal(testsOnly.floor, 'low')
  assert.equal(portalBackend.floor, 'low')
})

test('references/signals.md lists every rule with its floor', () => {
  const doc = readFileSync(
    fileURLToPath(new URL('../references/signals.md', import.meta.url)),
    'utf8'
  )
  // Rows of the rules table: | `rule` | floor | ...
  const documented = [
    ...doc.matchAll(/^\| `([a-z-]+)` +\| ([^|]+?) +\|/gm),
  ].map(([, rule, floor]) => ({ rule, floor }))

  assert.deepEqual(
    [...documented].sort((a, b) => a.rule.localeCompare(b.rule)),
    [...RULES].sort((a, b) => a.rule.localeCompare(b.rule))
  )
})

// A throwaway repo with main plus feature/mim-1-auth, which adds an auth file.
// Commits are unsigned so a global commit.gpgSign doesn't prompt for a key.
function featureRepo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'signals-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=test',
        '-c',
        'user.email=test@example.com',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { cwd: dir, encoding: 'utf8' }
    )
  const commit = (path, message, content = 'x\n') => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
    git('add', '.')
    git('commit', '-q', '-m', message)
  }

  git('init', '-q', '-b', 'main')
  commit('apps/x/a.ts', 'base')
  git('checkout', '-q', '-b', 'feature/mim-1-auth')
  commit('core/src/middlewares/auth.ts', 'auth')
  return { dir, git, commit }
}

// Runs the CLI without the CI variables a real Actions run would set.
const cli = (dir, args) =>
  spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      GITHUB_HEAD_REF: '',
      GITHUB_BASE_REF: '',
      PR_TITLE: '',
    },
  })

test('the CLI scores the checked-out branch against its merge base', (t) => {
  const { dir } = featureRepo(t)

  const out = cli(dir, ['--base', 'main'])

  assert.equal(out.status, 0, out.stderr)
  const result = JSON.parse(out.stdout)
  assert.equal(result.floor, 'high')
  assert.equal(result.branch, 'feature/mim-1-auth')
  assert.equal(result.ticket_id, 'MIM-1')
  assert.deepEqual(result.triggered_rules[0].files, [
    'core/src/middlewares/auth.ts',
  ])
})

test('the CLI ignores a diff.noprefix git config', (t) => {
  const { dir, git } = featureRepo(t)
  git('config', 'diff.noprefix', 'true')

  const out = cli(dir, ['--base', 'main'])

  assert.equal(out.status, 0, out.stderr)
  assert.equal(JSON.parse(out.stdout).floor, 'high')
})

test('--head scores that branch, not the checked-out one', (t) => {
  const { dir, git } = featureRepo(t)
  git('checkout', '-q', 'main')

  const out = cli(dir, ['--base', 'main', '--head', 'feature/mim-1-auth'])

  assert.equal(out.status, 0, out.stderr)
  const result = JSON.parse(out.stdout)
  assert.equal(result.branch, 'feature/mim-1-auth')
  assert.equal(result.ticket_id, 'MIM-1')
  assert.equal(result.floor, 'high')
})

test('a .gitattributes in the PR does not hide its lines from the rules', (t) => {
  const { dir, commit } = featureRepo(t)
  commit('.gitattributes', 'attributes', '*.ts -diff\n*.js binary\n')
  commit(
    'services/leasing/src/config.ts',
    'config',
    "export const isProd = process.env.NODE_ENV === 'production'\n"
  )

  const out = cli(dir, ['--base', 'main'])

  assert.equal(out.status, 0, out.stderr)
  const result = JSON.parse(out.stdout)
  assert.ok(ruleIds(result).includes('node-env'))
  assert.ok(ruleIds(result).includes('governance'))
  assert.ok(result.stats.logic_lines > 0)
})

test('an empty diff is low with no rules, not an error', (t) => {
  const { dir } = featureRepo(t)

  const out = cli(dir, ['--base', 'HEAD'])

  assert.equal(out.status, 0, out.stderr)
  const result = JSON.parse(out.stdout)
  assert.equal(result.floor, 'low')
  assert.deepEqual(result.triggered_rules, [])
  assert.equal(result.stats.files, 0)
  assert.equal(result.stats.logic_lines, 0)
  assert.deepEqual(result.stats.packages, [])
})

test('the CLI fails with one line on a bad ref or an option-like ref', (t) => {
  const { dir } = featureRepo(t)

  for (const args of [
    ['--base', 'no-such-branch'],
    ['--base', '--src-prefix=X/'],
  ]) {
    const out = cli(dir, args)
    assert.equal(out.status, 1, args.join(' '))
    assert.equal(out.stdout, '', args.join(' '))
    assert.match(out.stderr, /^signals: [^\n]+\n$/, args.join(' '))
  }
})

test('importing the module does not run the CLI', () => {
  const out = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `await import(${JSON.stringify(pathToFileURL(SCRIPT).href)})`,
    ],
    { encoding: 'utf8' }
  )

  assert.equal(out.status, 0, out.stderr)
  assert.equal(out.stdout, '')
})
