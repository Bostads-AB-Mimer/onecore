import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  BOT_LOGIN,
  applyRisk,
  findRiskComment,
  parseResponse,
  planLabels,
} from './apply.mjs'
import { MARKER } from './render.mjs'

const BODY = `${MARKER}\n### Risk: high`

// A fake GitHub: `gh` answers the paginated reads, `request` the single
// requests with an HTTP status. `responses` overrides the status of a write,
// keyed by method and path. Every call is recorded.
function fakeGh({
  labelExists = true,
  labels = [],
  comments = [],
  responses = {},
} = {}) {
  const calls = []
  const gh = (args) => {
    calls.push({ args })
    const [path] = args
    if (path.endsWith('/labels')) return labels.map((l) => `${l}\n`).join('')
    if (path.endsWith('/comments')) {
      return comments.map((c) => `${JSON.stringify(c)}\n`).join('')
    }
    throw new Error(`unexpected read ${args.join(' ')}`)
  }
  const request = (args, payload) => {
    calls.push({ args, payload })
    if (args[0] === '-X') {
      return responses[`${args[1]} ${args[2]}`] ?? { status: 200, data: {} }
    }
    if (/\/labels\/risk%3A\w+$/.test(args[0])) {
      return labelExists
        ? { status: 200, data: {} }
        : { status: 404, data: { message: 'Not Found' } }
    }
    throw new Error(`unexpected request ${args.join(' ')}`)
  }
  return {
    gh,
    request,
    calls,
    writes: () => calls.filter((c) => c.args[0] === '-X'),
  }
}

const LABELS_PATH = 'repos/Bostads-AB-Mimer/onecore/labels'
const PR_LABEL_PATH = 'repos/Bostads-AB-Mimer/onecore/issues/42/labels'

const base = { repo: 'Bostads-AB-Mimer/onecore', pr: 42, body: BODY }

test('planLabels adds the tier label and removes the other tier labels only', () => {
  assert.deepEqual(planLabels(['bug', 'risk:low'], 'high'), {
    add: ['risk:high'],
    remove: ['risk:low'],
  })
  assert.deepEqual(planLabels(['risk:high', 'bug'], 'high'), {
    add: [],
    remove: [],
  })
})

test('planLabels keeps risk labels that are not a tier, like risk:accepted', () => {
  assert.deepEqual(
    planLabels(['risk:accepted', 'risk:medium', 'risk:lowish'], 'high'),
    { add: ['risk:high'], remove: ['risk:medium'] }
  )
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

  const actions = applyRisk({
    ...base,
    tier: 'medium',
    gh: fake.gh,
    request: fake.request,
  })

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

  const actions = applyRisk({
    ...base,
    tier: 'high',
    gh: fake.gh,
    request: fake.request,
  })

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
    request: fake.request,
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
    assert.throws(() =>
      applyRisk({ ...input, gh: fake.gh, request: fake.request })
    )
  }
  assert.deepEqual(fake.calls, [])
})

test('an error other than 404 on the label lookup stops the run', () => {
  const fake = fakeGh()
  const request = () => ({ status: 403, data: { message: 'Forbidden' } })

  assert.throws(
    () => applyRisk({ ...base, tier: 'low', gh: fake.gh, request }),
    /look up label risk:low failed: HTTP 403/
  )
})

test('a label another run created meanwhile (422 already_exists) counts as created', () => {
  const fake = fakeGh({
    labelExists: false,
    responses: {
      [`POST ${LABELS_PATH}`]: {
        status: 422,
        data: {
          message: 'Validation Failed',
          errors: [
            { resource: 'Label', code: 'already_exists', field: 'name' },
          ],
        },
      },
    },
  })

  const actions = applyRisk({
    ...base,
    tier: 'low',
    gh: fake.gh,
    request: fake.request,
  })

  assert.deepEqual(actions, [
    'create label risk:low (already created)',
    'add label risk:low',
    'create comment',
  ])
})

test('another 422 on label creation stops the run before labelling', () => {
  const fake = fakeGh({
    labelExists: false,
    responses: {
      [`POST ${LABELS_PATH}`]: {
        status: 422,
        data: {
          message: 'Validation Failed',
          errors: [{ resource: 'Label', code: 'invalid', field: 'color' }],
        },
      },
    },
  })

  assert.throws(
    () =>
      applyRisk({ ...base, tier: 'low', gh: fake.gh, request: fake.request }),
    /create label risk:low failed: HTTP 422/
  )
  assert.equal(fake.writes().length, 1)
})

test('removing an old tier label that is already gone (404) counts as removed', () => {
  const fake = fakeGh({
    labels: ['risk:low'],
    responses: {
      [`DELETE ${PR_LABEL_PATH}/risk%3Alow`]: {
        status: 404,
        data: { message: 'Label does not exist' },
      },
    },
  })

  const actions = applyRisk({
    ...base,
    tier: 'high',
    gh: fake.gh,
    request: fake.request,
  })

  assert.deepEqual(actions, [
    'add label risk:high',
    'remove label risk:low (already removed)',
    'create comment',
  ])
})

test('any other failure on a write stops the run', () => {
  const fake = fakeGh({
    labels: ['risk:low'],
    responses: {
      [`DELETE ${PR_LABEL_PATH}/risk%3Alow`]: {
        status: 500,
        data: null,
      },
    },
  })

  assert.throws(
    () =>
      applyRisk({ ...base, tier: 'high', gh: fake.gh, request: fake.request }),
    /remove label risk:low failed: HTTP 500/
  )
  // The comment is not touched after a failed write.
  assert.equal(fake.writes().length, 2)
})

test('parseResponse reads the status and JSON body of gh api --include', () => {
  assert.deepEqual(
    parseResponse(
      'HTTP/2.0 422 Unprocessable Entity\nContent-Type: application/json\r\n\r\n{"errors":[{"code":"already_exists"}]}'
    ),
    { status: 422, data: { errors: [{ code: 'already_exists' }] } }
  )
  assert.deepEqual(parseResponse('HTTP/2.0 204 No Content\r\n\r\n'), {
    status: 204,
    data: null,
  })
  assert.deepEqual(
    parseResponse('HTTP/2.0 502 Bad Gateway\r\n\r\n<html>x</html>'),
    { status: 502, data: null }
  )
  assert.equal(parseResponse('gh: could not connect'), null)
  assert.equal(parseResponse(undefined), null)
})
