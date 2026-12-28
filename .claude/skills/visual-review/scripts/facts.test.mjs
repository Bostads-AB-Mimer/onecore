import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, describe, it } from 'node:test'
import {
  diffDiagrams,
  diffRoutes,
  diffTypes,
  fingerprint,
} from './code-diff.mjs'
import { classify, collectFacts, packageOf, parseRawDiff } from './facts.mjs'

const route = (docs, body, path = '(.*)/leases/:leaseId') =>
  `routes = (router) => {\n/**\n * @swagger\n * ${docs}\n */\nrouter.get('${path}', async (ctx) => { ${body} })\n}`

describe('diffRoutes', () => {
  it('reports an added route with its OpenAPI path', () => {
    const [result] = diffRoutes(null, route('x', 'a()'))
    assert.equal(result.change, 'added')
    assert.equal(`${result.method} ${result.path}`, 'GET /leases/{leaseId}')
    assert.equal(result.documented, true)
  })

  it('reports a removed route', () => {
    assert.equal(diffRoutes(route('x', 'a()'), null)[0].change, 'removed')
  })

  it('tells changed docs from a changed handler', () => {
    const old = route('x', 'a()')
    assert.deepEqual(diffRoutes(old, route('y', 'a()'))[0].aspects, ['docs'])
    assert.deepEqual(diffRoutes(old, route('x', 'b()'))[0].aspects, ['handler'])
  })

  it('ignores formatting and comments in the handler', () => {
    assert.deepEqual(
      diffRoutes(route('x', 'a()'), route('x', '\n  // why\n  a()')),
      []
    )
  })

  it('reads the documentation object of an okapi route', () => {
    const okapi = (summary) =>
      `router.get('/a', { summary: '${summary}' }, async () => {})`
    const [result] = diffRoutes(okapi('x'), okapi('y'))
    assert.equal(result.documented, true)
    assert.deepEqual(result.aspects, ['docs'])
  })
})

describe('diffTypes', () => {
  it('reports added, removed and modified fields of a Zod schema', () => {
    const [result] = diffTypes(
      'export const S = z.object({ a: z.string(), b: z.string(), c: z.string() })',
      'export const S = z.object({ a: z.string(), b: z.number(), d: z.string() })'
    )
    assert.deepEqual(result.fields, {
      added: ['d'],
      removed: ['c'],
      modified: ['b'],
    })
  })

  it('reports a new value in a constant list', () => {
    const [result] = diffTypes(
      "export const C = ['sms'] as const",
      "export const C = ['sms', 'call'] as const"
    )
    assert.deepEqual(result.fields.added, ["'call'"])
  })

  it('sees a type exported at the end of the file', () => {
    const [result] = diffTypes(
      'interface A { x: string }\nexport { A }',
      'interface A { x: string; y: string }\nexport { A }'
    )
    assert.deepEqual(result.fields.added, ['y'])
  })

  it('ignores types that are not exported', () => {
    assert.deepEqual(diffTypes(null, 'type A = { x: string }'), [])
  })
})

describe('diffDiagrams', () => {
  it('returns only the diagrams that differ', () => {
    const doc = (second) =>
      `\`\`\`mermaid\nA\n\`\`\`\ntext\n\`\`\`mermaid\n${second}\n\`\`\`\n`
    assert.deepEqual(diffDiagrams(doc('B'), doc('C')), [
      { before: 'B', after: 'C' },
    ])
  })
})

describe('fingerprint', () => {
  it('is the same whether a move is seen as a rename or as remove and add', () => {
    assert.equal(
      fingerprint([
        { path: 'b', previousPath: 'a', status: 'renamed', sha: '1' },
      ]),
      fingerprint([
        { path: 'b', status: 'added', sha: '1' },
        { path: 'a', status: 'removed', sha: '1' },
      ])
    )
  })

  it('changes when the content of a file changes', () => {
    assert.notEqual(
      fingerprint([{ path: 'a', status: 'modified', sha: '1' }]),
      fingerprint([{ path: 'a', status: 'modified', sha: '2' }])
    )
  })
})

describe('parseRawDiff', () => {
  it('reads renames with both paths', () => {
    assert.deepEqual(
      parseRawDiff(
        ':100644 100644 111 222 R090\0old.ts\0new å.ts\0:100644 000000 333 000 D\0gone.ts\0'
      ),
      [
        {
          path: 'new å.ts',
          previousPath: 'old.ts',
          status: 'renamed',
          sha: '222',
        },
        { path: 'gone.ts', status: 'removed', sha: '000' },
      ]
    )
  })
})

describe('classify and packageOf', () => {
  for (const [path, kind, name] of [
    ['core/src/a.ts', 'logic', 'core'],
    ['core/src/adapters/x/generated/api-types.ts', 'generated', 'core'],
    ['services/leasing/src/a.test.ts', 'test', 'services/leasing'],
    ['apps/x/backend/src/a.ts', 'logic', 'apps/x/backend'],
    ['apps/x/frontend/src/a.tsx', 'logic', 'apps/x'],
    ['docs/a.md', 'docs', null],
  ])
    it(`reads ${path} as ${kind} in ${name}`, () => {
      assert.equal(classify(path), kind)
      assert.equal(packageOf(path), name)
    })
})

describe('collectFacts', () => {
  const start = process.cwd()
  let repo
  const git = (...args) =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim()
  const write = (path, text) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true })
    writeFileSync(join(repo, path), text)
  }
  const commit = () => {
    git('add', '-A')
    git(
      '-c',
      'user.name=t',
      '-c',
      'user.email=t',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-qm',
      'x',
      '--allow-empty'
    )
    return git('rev-parse', 'HEAD')
  }
  /** Facts for a change on top of a small repo. */
  const factsFor = (change) => {
    git('checkout', '-q', 'start')
    change()
    return collectFacts({ base: git('rev-parse', 'start'), head: commit() })
  }

  before(() => {
    repo = mkdtempSync(join(tmpdir(), 'visual-review-'))
    git('init', '-q')
    write(
      'core/src/services/lease-service/index.ts',
      "import '../../adapters/leasing-adapter'\n"
    )
    write('core/src/processes/x/index.ts', 'a()\n')
    write('libs/types/src/a.ts', 'export type A = { x: string; y: string }\n')
    commit()
    git('tag', 'start')
    process.chdir(repo)
  })
  after(() => {
    process.chdir(start)
    rmSync(repo, { recursive: true, force: true })
  })

  it('triggers hard-to-revert for a migration', () => {
    const { topics } = factsFor(() =>
      write('services/keys/migrations/1_a.js', 'a')
    )
    assert.deepEqual(
      topics['hard-to-revert'].map((r) => r.reason),
      ['migration']
    )
  })

  it('triggers hard-to-revert for a removed shared field', () => {
    const { topics } = factsFor(() =>
      write('libs/types/src/a.ts', 'export type A = { x: string }\n')
    )
    assert.deepEqual(
      topics['hard-to-revert'].map((r) => r.reason),
      ['type-field-removed']
    )
  })

  it('triggers data-access for a removed line about protected identity', () => {
    write('core/src/b.ts', '')
    const { topics } = factsFor(() =>
      write('core/src/b.ts', 'if (hit.protectedIdentity) return null\n')
    )
    assert.ok(topics['data-access'])
  })

  it('reports an adapter the folder did not use before', () => {
    const { dependencies } = factsFor(() =>
      write(
        'core/src/services/lease-service/index.ts',
        "import '../../adapters/leasing-adapter'\nimport '../../adapters/keys-adapter'\n"
      )
    )
    assert.deepEqual(dependencies, [
      {
        from: 'core/src/services/lease-service',
        to: 'core/src/adapters/keys-adapter',
      },
    ])
  })

  it('warns when process code changes without its description', () => {
    const { notCovered } = factsFor(() =>
      write('core/src/processes/x/index.ts', 'b()\n')
    )
    assert.deepEqual(
      notCovered.map((n) => n.code),
      ['process-without-docs']
    )
  })

  it('triggers process for a new status in a shared type', () => {
    const { topics } = factsFor(() =>
      write('libs/types/src/b.ts', "export type OfferStatus = 'paused'\n")
    )
    assert.deepEqual(
      topics.process.map((r) => r.reason),
      ['status-or-error-code']
    )
  })

  it('finds an app that fills in a path parameter', () => {
    const { endpoints } = factsFor(() => {
      write('core/src/services/x/index.ts', "router.get('/leases/:id', f)\n")
      write('apps/a/src/api.ts', 'get(`${url}/leases/${id}`)\n')
      write('apps/a/src/other.ts', 'get(`${url}/leases/${id}/files`)\n')
    })
    assert.deepEqual(endpoints[0].callers, ['apps/a/src/api.ts'])
  })

  it('triggers nothing for a test-only change', () => {
    const { topics } = factsFor(() =>
      write('core/src/a.test.ts', 'protectedIdentity\n')
    )
    assert.deepEqual(topics, {})
  })
})
