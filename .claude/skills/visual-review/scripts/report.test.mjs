import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { renderPreview } from './preview.mjs'
import { buildReport, checkInterpretation } from './report.mjs'

const facts = {
  formatVersion: 1,
  pr: { number: 1, url: 'https://github.com/o/r/pull/1', author: 'a' },
  head: 'abc',
  packages: [],
  capabilities: [],
  endpoints: [],
  types: [],
  processes: [],
  dependencies: [],
  topics: { ux: [{ reason: 'ui-code', path: 'a.tsx' }] },
  notCovered: [],
}
const decision = (overrides = {}) => ({
  topic: 'intent',
  question: 'Rätt problem?',
  context: 'En mening.',
  basis: 'code',
  refs: [{ path: 'a.tsx', line: 2 }],
  ...overrides,
})
const interpretation = (overrides = {}) => ({
  summary: 'Något är nytt.',
  ticketRead: true,
  decisions: [decision()],
  notAsked: [{ topic: 'ux', why: 'bara en etikett' }],
  ...overrides,
})
const check = (value) =>
  checkInterpretation(value, facts, {
    lineCount: (path) => (path === 'a.tsx' ? 10 : null),
    hasFile: () => false,
  })

describe('checkInterpretation', () => {
  it('accepts a complete interpretation', () => {
    assert.deepEqual(check(interpretation()), { errors: [], warnings: [] })
  })

  for (const [name, value, error] of [
    [
      'a missing intent',
      { decisions: [decision({ topic: 'process' })] },
      /no "intent"/,
    ],
    [
      'a triggered topic nobody mentions',
      { notAsked: [] },
      /"ux" is triggered/,
    ],
    [
      'a ref to a file that does not exist',
      { decisions: [decision({ refs: [{ path: 'b', line: 1 }] })] },
      /does not exist/,
    ],
    [
      'a ref past the end of the file',
      { decisions: [decision({ refs: [{ path: 'a.tsx', line: 11 }] })] },
      /no line 11/,
    ],
    [
      'a claim from code without refs',
      { decisions: [decision({ refs: [] })] },
      /no refs/,
    ],
    ['a personnummer', { summary: 'Kund 19121212-1212' }, /personnummer/],
    [
      'a picture with real data',
      { images: [{ caption: 'x', after: 'a.png', data: 'test' }] },
      /must be "mocked"/,
    ],
  ])
    it(`refuses ${name}`, () => {
      const { errors } = check(interpretation(value))
      assert.match(errors.join('\n'), error)
    })

  it('warns about a long report but does not refuse it', () => {
    const { errors, warnings } = check(
      interpretation({ summary: 'ord '.repeat(130) })
    )
    assert.deepEqual(errors, [])
    assert.match(warnings[0], /visible words/)
  })
})

describe('buildReport', () => {
  const build = (value) =>
    buildReport(facts, value, {
      createdAt: 'x',
      createdBy: null,
      diagram: null,
    })

  it('puts data access before the intent', () => {
    const { interpretation: result } = build(
      interpretation({
        decisions: [decision(), decision({ topic: 'data-access' })],
      })
    )
    assert.deepEqual(
      result.decisions.map((d) => d.topic),
      ['data-access', 'intent']
    )
  })

  it('says that pictures are missing when the UI changed', () => {
    assert.deepEqual(
      build(interpretation()).notCovered.map((n) => n.code),
      ['ui-without-images']
    )
  })

  it('escapes text from the PR in the preview', () => {
    const html = renderPreview(
      build(interpretation({ summary: '<script>x</script>' }))
    )
    assert.ok(!html.includes('<script>'))
  })
})
