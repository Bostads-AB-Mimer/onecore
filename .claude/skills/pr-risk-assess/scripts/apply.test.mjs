import { test } from 'node:test'
import assert from 'node:assert/strict'

import { BOT_LOGIN, applyRisk, findRiskComment, planLabels } from './apply.mjs'
import { MARKER } from './render.mjs'

const BODY = `${MARKER}\n### Risk: high`

// A fake `gh api`: answers reads from `state`, records every call.
function fakeGh({ labelExists = true, labels = [], comments = [] } = {}) {
  const calls = []
  const gh = (args, payload) => {
    calls.push({ args, payload })
    const [first] = args
    if (args[0] === '-X') return ''
    if (/\/labels\/risk%3A\w+$/.test(first)) {
      if (!labelExists) {
        const err = new Error('gh: Not Found (HTTP 404)')
        err.stderr = 'gh: Not Found (HTTP 404)'
        throw err
      }
      return '{}'
    }
    if (first.endsWith('/labels')) return labels.map((l) => `${l}\n`).join('')
    if (first.endsWith('/comments')) {
      return comments.map((c) => `${JSON.stringify(c)}\n`).join('')
    }
    throw new Error(`unexpected call ${args.join(' ')}`)
  }
  return { gh, calls, writes: () => calls.filter((c) => c.args[0] === '-X') }
}

const base = { repo: 'Bostads-AB-Mimer/onecore', pr: 42, body: BODY }

test('planLabels adds the tier label and removes other risk labels only', () => {
  assert.deepEqual(planLabels(['bug', 'risk:low'], 'high'), {
    add: ['risk:high'],
    remove: ['risk:low'],
  })
  assert.deepEqual(planLabels(['risk:high', 'bug'], 'high'), {
    add: [],
    remove: [],
  })
})

test('findRiskComment takes only the bot comment that starts with the marker', () => {
  const comments = [
    { id: 1, login: 'mallory', body: MARKER },
    { id: 2, login: BOT_LOGIN, body: `quote ${MARKER}` },
    { id: 3, login: BOT_LOGIN, body: `${MARKER}\n### Risk: low` },
  ]

  assert.equal(findRiskComment(comments).id, 3)
  assert.equal(findRiskComment(comments.slice(0, 2)), null)
})

test('a first run creates the label, adds it and posts the comment', () => {
  const fake = fakeGh({ labelExists: false, labels: ['bug'] })

  const actions = applyRisk({ ...base, tier: 'medium', gh: fake.gh })

  assert.deepEqual(actions, [
    'create label risk:medium',
    'add label risk:medium',
    'create comment',
  ])
  const [create, add, comment] = fake.writes()
  assert.deepEqual(create.args, [
    '-X',
    'POST',
    'repos/Bostads-AB-Mimer/onecore/labels',
  ])
  assert.equal(create.payload.color, 'fbca04')
  assert.deepEqual(add.payload, { labels: ['risk:medium'] })
  assert.deepEqual(comment.args, [
    '-X',
    'POST',
    'repos/Bostads-AB-Mimer/onecore/issues/42/comments',
  ])
  assert.equal(comment.payload.body, BODY)
})

test('a tier change adds before it removes, and updates the bot comment', () => {
  const fake = fakeGh({
    labels: ['risk:low'],
    comments: [
      { id: 7, login: 'mallory', body: MARKER },
      { id: 9, login: BOT_LOGIN, body: MARKER },
    ],
  })

  const actions = applyRisk({ ...base, tier: 'high', gh: fake.gh })

  assert.deepEqual(actions, [
    'add label risk:high',
    'remove label risk:low',
    'update comment 9',
  ])
  assert.deepEqual(fake.writes()[1].args, [
    '-X',
    'DELETE',
    'repos/Bostads-AB-Mimer/onecore/issues/42/labels/risk%3Alow',
  ])
  assert.deepEqual(fake.writes()[2].args, [
    '-X',
    'PATCH',
    'repos/Bostads-AB-Mimer/onecore/issues/comments/9',
  ])
})

test('dry run reads but never writes', () => {
  const fake = fakeGh({ labelExists: false, labels: ['risk:low'] })

  const actions = applyRisk({
    ...base,
    tier: 'high',
    dryRun: true,
    gh: fake.gh,
  })

  assert.equal(actions.length, 4)
  assert.deepEqual(fake.writes(), [])
})

test('bad input is refused before any call', () => {
  const fake = fakeGh()
  for (const input of [
    { ...base, tier: 'urgent' },
    { ...base, tier: 'low', pr: '1; rm -rf' },
    { ...base, tier: 'low', repo: '../x' },
    { ...base, tier: 'low', body: 'no marker' },
  ]) {
    assert.throws(() => applyRisk({ ...input, gh: fake.gh }))
  }
  assert.deepEqual(fake.calls, [])
})

test('an error other than 404 on the label lookup stops the run', () => {
  const gh = () => {
    const err = new Error('gh: Forbidden (HTTP 403)')
    err.stderr = 'gh: Forbidden (HTTP 403)'
    throw err
  }

  assert.throws(() => applyRisk({ ...base, tier: 'low', gh }), /403/)
})
