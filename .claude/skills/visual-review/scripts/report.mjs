/**
 * Joins facts.json (from facts.mjs) and interpretation.json (written by
 * Claude) into report.json, and writes preview.html to read it locally.
 * The two are kept apart so that an interpretation can never change a fact.
 *
 *   node report.mjs <folder>
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { git, show } from './git.mjs'
import { renderPreview } from './preview.mjs'

export const TOPICS = [
  'data-access',
  'hard-to-revert',
  'intent',
  'process',
  'architecture',
  'ux',
]
/** A guideline, not a limit: a PR that needs more may be longer. */
export const WORD_GUIDELINE = 120
const POINT_GUIDELINE = 3

const countWords = (text) => text.split(/\s+/).filter(Boolean).length

/** Words the reviewer sees without opening anything. */
export const visibleWords = ({ summary, decisions }) =>
  countWords(
    [summary, ...decisions.flatMap((d) => [d.question, d.context])].join(' ')
  )

const isText = (value) => typeof value === 'string' && value.trim() !== ''

// A last check only. The rule is that no real person's data is written at all.
const PERSONAL_DATA = [
  [/\b(19|20)?\d{6}[-+ ]?\d{4}\b/, 'personnummer'],
  [/[^\s@]+@[^\s@]+\.[a-z]{2,}/i, 'e-mail address'],
]

/**
 * `errors` stop the report. `warnings` are for Claude to act on once.
 * `lineCount(path)` returns a file's length at head (or base for a removed
 * file), or null when it doesn't exist.
 */
export function checkInterpretation(
  interpretation,
  facts,
  { lineCount, hasFile }
) {
  const errors = []
  const warnings = []
  const {
    summary,
    ticketRead,
    decisions,
    notAsked = [],
    images = [],
  } = interpretation

  if (!isText(summary)) errors.push('summary is missing')
  if (typeof ticketRead !== 'boolean')
    errors.push('ticketRead must be true or false')
  if (!Array.isArray(decisions))
    return { errors: [...errors, 'decisions must be a list'], warnings }

  decisions.forEach((d, i) => {
    const at = `decisions[${i}]`
    if (!TOPICS.includes(d.topic))
      errors.push(`${at}.topic must be one of ${TOPICS.join(', ')}`)
    if (!isText(d.question)) errors.push(`${at}.question is missing`)
    if (!isText(d.context)) errors.push(`${at}.context is missing`)
    if (!['code', 'interpretation'].includes(d.basis))
      errors.push(`${at}.basis must be "code" or "interpretation"`)
    if (!Array.isArray(d.refs)) return errors.push(`${at}.refs must be a list`)
    if (d.basis === 'code' && d.refs.length === 0)
      errors.push(`${at} says it is based on code but has no refs`)
    for (const { path, line } of d.refs) {
      const length = lineCount(path)
      if (length === null)
        errors.push(`${at}: ${path} does not exist in the PR`)
      else if (!Number.isInteger(line) || line < 1 || line > length)
        errors.push(`${at}: ${path} has no line ${line}`)
    }
  })

  notAsked.forEach((n, i) => {
    if (!TOPICS.includes(n.topic) || !isText(n.why))
      errors.push(`notAsked[${i}] needs a topic and a why`)
  })
  const handled = new Set([...decisions, ...notAsked].map((x) => x.topic))
  // The intent is always the reviewer's to judge.
  if (!decisions.some((d) => d.topic === 'intent'))
    errors.push('decisions has no "intent"')
  for (const topic of Object.keys(facts.topics))
    if (!handled.has(topic))
      errors.push(
        `"${topic}" is triggered by the facts: ask about it or say why not in notAsked`
      )

  images.forEach((image, i) => {
    if (!isText(image.caption)) errors.push(`images[${i}].caption is missing`)
    if (image.data !== 'mocked')
      errors.push(`images[${i}].data must be "mocked"`)
    for (const file of [image.before, image.after].filter(Boolean))
      if (!hasFile(file))
        errors.push(`images[${i}]: ${file} is not in the report folder`)
    if (!image.after && !image.before)
      errors.push(`images[${i}] has no picture`)
  })

  const text = JSON.stringify(interpretation)
  for (const [pattern, name] of PERSONAL_DATA)
    if (pattern.test(text))
      errors.push(`the text looks like it contains a ${name}`)

  const words =
    Array.isArray(decisions) && isText(summary)
      ? visibleWords(interpretation)
      : 0
  if (words > WORD_GUIDELINE)
    warnings.push(`${words} visible words, the guideline is ${WORD_GUIDELINE}`)
  if (decisions.length > POINT_GUIDELINE)
    warnings.push(
      `${decisions.length} points, the guideline is ${POINT_GUIDELINE}`
    )
  return { errors, warnings }
}

export function buildReport(
  facts,
  interpretation,
  { createdAt, createdBy, diagram }
) {
  const { summary, decisions, notAsked = [], images = [] } = interpretation
  const hasUi = facts.topics.ux !== undefined
  return {
    ...facts,
    createdAt,
    createdBy,
    interpretation: {
      summary,
      ticketRead: interpretation.ticketRead,
      decisions: decisions.toSorted(
        (a, b) => TOPICS.indexOf(a.topic) - TOPICS.indexOf(b.topic)
      ),
      notAsked,
      visibleWords: visibleWords(interpretation),
    },
    images,
    diagram,
    notCovered: [
      ...facts.notCovered,
      ...(hasUi && images.length === 0
        ? [
            {
              code: 'ui-without-images',
              paths: facts.topics.ux.map((r) => r.path),
            },
          ]
        : []),
    ],
  }
}

function main() {
  const folder = process.argv[2]
  if (!folder) throw new Error('Usage: node report.mjs <folder>')
  const read = (name) => JSON.parse(readFileSync(join(folder, name), 'utf8'))
  const facts = read('facts.json')
  const interpretation = read('interpretation.json')

  const root = resolve(folder) + sep
  const { errors, warnings } = checkInterpretation(interpretation, facts, {
    lineCount: (path) =>
      (show(facts.head, path) ?? show(facts.base, path))?.split('\n').length ??
      null,
    hasFile: (file) =>
      resolve(folder, file).startsWith(root) &&
      existsSync(resolve(folder, file)),
  })
  for (const w of warnings) console.log(`Warning: ${w}`)
  if (errors.length > 0)
    throw new Error(errors.map((e) => `Error: ${e}`).join('\n'))

  const report = buildReport(facts, interpretation, {
    createdAt: new Date().toISOString(),
    createdBy: git(['config', '--default', '', 'user.name']).trim() || null,
    diagram: existsSync(join(folder, 'pr-lens.json')) ? 'pr-lens.json' : null,
  })
  writeFileSync(
    join(folder, 'report.json'),
    `${JSON.stringify(report, null, 2)}\n`
  )
  writeFileSync(join(folder, 'preview.html'), renderPreview(report))
  console.log(
    `${report.interpretation.visibleWords} visible words (summary, questions and contexts)`
  )
  console.log(join(folder, 'preview.html'))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main()
  } catch (err) {
    console.error(err instanceof Error ? err.message : err)
    process.exitCode = 1
  }
}
