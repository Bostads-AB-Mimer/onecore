import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  MARKER,
  codeSpan,
  escapeText,
  parseLlmResult,
  renderComment,
} from './render.mjs'

const SCRIPT = fileURLToPath(new URL('./render.mjs', import.meta.url))

const signals = (overrides = {}) => ({
  floor: 'high',
  triggered_rules: [
    {
      rule: 'auth',
      floor: 'high',
      reason: 'Changes the auth layer',
      files: ['core/src/middlewares/route-roles.ts'],
    },
  ],
  stats: { logic_lines: 42, logic_files: 2, packages: ['core'] },
  ticket_id: 'MIM-2214',
  release_aggregate: false,
  ...overrides,
})

const llm = (overrides = {}) => ({
  tier: 'high',
  confidence: 7,
  ticket_match: 'yes',
  reversible: false,
  blast_radius: ['core/src/services/lease-service'],
  rationale: 'Opens a route to an integration client.',
  ...overrides,
})

test('the comment starts with the marker and states tier, rules, size and ticket', () => {
  const body = renderComment({ signals: signals(), final: 'high' })

  assert.ok(body.startsWith(`${MARKER}\n### Risk: high`))
  assert.match(
    body,
    /\| `auth` \| high \| Changes the auth layer \| `core\/src\/middlewares\/route-roles\.ts` \|/
  )
  assert.match(body, /42 logic lines in 2 logic files; packages `core`/)
  assert.match(
    body,
    /\[MIM-2214\]\(https:\/\/linear\.app\/mimer-onecore\/issue\/MIM-2214\)/
  )
  assert.match(body, /\*\*Claude:\*\* not run \(fixed rules only\)/)
  assert.match(body, /Floor from the fixed rules: high/)
  assert.match(
    body,
    /https:\/\/github\.com\/Bostads-AB-Mimer\/onecore\/blob\/main\/\.claude\/skills\/pr-risk-assess\/references\/signals\.md/
  )
})

test('a low PR with no rules says so, and a missing ticket is named', () => {
  const body = renderComment({
    signals: signals({
      floor: 'low',
      triggered_rules: [],
      ticket_id: null,
      stats: { logic_lines: 1, logic_files: 1, packages: [] },
    }),
    final: 'low',
  })

  assert.match(body, /No rule fired/)
  assert.match(body, /1 logic line in 1 logic file\./)
  assert.match(body, /\*\*Ticket:\*\* none found/)
})

test('an empty diff says there are no changes, with no rules table or size', () => {
  const body = renderComment({
    signals: signals({
      floor: 'low',
      triggered_rules: [],
      stats: {
        lines_added: 0,
        lines_deleted: 0,
        logic_lines: 0,
        files: 0,
        logic_files: 0,
        packages: [],
      },
    }),
    final: 'low',
  })

  assert.ok(body.startsWith(`${MARKER}\n### Risk: low`))
  assert.match(body, /No changes compared with the base\./)
  assert.doesNotMatch(body, /\| Rule \|/)
  assert.doesNotMatch(body, /No rule fired/)
  assert.doesNotMatch(body, /\*\*Size:\*\*/)
  assert.match(body, /\*\*Ticket:\*\* \[MIM-2214\]/)
})

test('long file lists are cut at five with a count', () => {
  const files = Array.from({ length: 8 }, (_, i) => `services/x/src/f${i}.ts`)
  const body = renderComment({
    signals: signals({
      triggered_rules: [
        { rule: 'tenfast', floor: 'medium', reason: 'r', files },
      ],
    }),
    final: 'high',
  })

  assert.match(body, /`services\/x\/src\/f4\.ts`<br>and 3 more \|/)
  assert.doesNotMatch(body, /f5\.ts/)
})

test('release aggregates and rules run from the PR are called out', () => {
  const body = renderComment({
    signals: signals({ release_aggregate: true }),
    final: 'high',
    rulesFrom: 'pr',
  })

  assert.match(body, /release aggregate/)
  assert.match(body, /run from this PR because main does not have them yet/)
})

test('file paths from the diff cannot ping, link, break the table or fake HTML', () => {
  const body = renderComment({
    signals: signals({
      triggered_rules: [
        {
          rule: 'auth',
          floor: 'high',
          reason: 'r',
          files: ['core/src/a`|@octocat <!-- x -->.ts'],
        },
      ],
    }),
    final: 'high',
  })
  const row = body.split('\n').find((l) => l.startsWith('| `auth`'))

  assert.equal(
    row,
    '| `auth` | high | r | `core/src/a\\|@octocat <!-- x -->.ts` |'
  )
  assert.equal(codeSpan('a\nb`c'), '`abc`')
})

test('Claude text is escaped: no mentions, links, images or HTML', () => {
  const escaped = escapeText(
    'Ping @sebsal ![x](https://evil) [click](https://evil) <!-- pr-risk:v1 --> **bold**'
  )

  assert.doesNotMatch(escaped, /@sebsal/)
  assert.match(escaped, /@​sebsal/)
  assert.doesNotMatch(escaped, /\]\(/)
  assert.doesNotMatch(escaped, /<!--/)
  assert.doesNotMatch(escaped, /\*\*bold\*\*/)
})

test('a valid Claude result is shown with its tier and rationale', () => {
  const body = renderComment({
    signals: signals({ floor: 'medium' }),
    final: 'high',
    llm: llm({ rationale: 'Ask @everyone' }),
  })

  assert.match(
    body,
    /\*\*Claude:\*\* high \(confidence 7\/10, ticket match: yes, hard to revert\)/
  )
  assert.match(body, /> Ask @​everyone/)
  assert.match(body, /- core\/src\/services/)
})

test('parseLlmResult accepts only the fixed shape', () => {
  assert.deepEqual(parseLlmResult(llm()), llm())
  for (const bad of [
    null,
    [],
    'high',
    llm({ tier: 'critical' }),
    llm({ confidence: 11 }),
    llm({ confidence: 7.5 }),
    llm({ ticket_match: 'maybe' }),
    llm({ reversible: 'no' }),
    llm({ blast_radius: Array(11).fill('x') }),
    llm({ rationale: 'x'.repeat(801) }),
    { ...llm(), extra: 'field' },
  ]) {
    assert.equal(parseLlmResult(bad), null, JSON.stringify(bad)?.slice(0, 60))
  }
  const { rationale: _, ...missing } = llm()
  assert.equal(parseLlmResult(missing), null)
})

test('an unknown tier or repo is refused or replaced', () => {
  assert.throws(() => renderComment({ signals: signals(), final: 'urgent' }))
  assert.throws(() =>
    renderComment({ signals: signals({ floor: 'x' }), final: 'high' })
  )
  const body = renderComment({
    signals: signals(),
    final: 'high',
    repo: 'evil.com/x)](https://evil',
  })
  assert.match(body, /github\.com\/Bostads-AB-Mimer\/onecore\/blob/)
})

test('the CLI renders a file and notes a rejected Claude result', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'render-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'signals.json'), JSON.stringify(signals()))
  writeFileSync(join(dir, 'llm.json'), JSON.stringify({ tier: 'low' }))

  const out = spawnSync(
    process.execPath,
    [
      SCRIPT,
      '--signals',
      join(dir, 'signals.json'),
      '--llm',
      join(dir, 'llm.json'),
      '--final',
      'high',
    ],
    { encoding: 'utf8' }
  )

  assert.equal(out.status, 0, out.stderr)
  assert.ok(out.stdout.startsWith(MARKER))
  assert.match(out.stdout, /\*\*Claude:\*\* result rejected \(wrong shape\)/)
})
