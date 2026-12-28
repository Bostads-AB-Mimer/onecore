import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'

const ts = createRequire(import.meta.url)('typescript')

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete']
const printer = ts.createPrinter({ removeComments: true })

const parse = (source) =>
  ts.createSourceFile('file.ts', source ?? '', ts.ScriptTarget.Latest, true)

/** Source text of a node without comments or formatting differences. */
const print = (node, file) =>
  printer
    .printNode(ts.EmitHint.Unspecified, node, file)
    .replace(/\s+/g, ' ')
    .trim()

/** `(.*)/leases/:leaseId` -> `/leases/{leaseId}`, the form used in OpenAPI. */
export const toOpenApiPath = (path) =>
  path.replace(/^\(\.\*\)/, '').replace(/:(\w+)/g, '{$1}')

function readRoutes(source) {
  const file = parse(source)
  const routes = new Map()
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      /(router|app)$/i.test(node.expression.expression.getText(file)) &&
      HTTP_METHODS.includes(node.expression.name.text) &&
      node.arguments.length > 1 &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      const path = toOpenApiPath(node.arguments[0].text)
      const comments =
        ts.getLeadingCommentRanges(source, node.parent.getFullStart()) ?? []
      // okapi-router (communication, the leasing-portal backend) takes the
      // documentation as an object between the path and the handler.
      const spec = node.arguments
        .slice(1)
        .find((a) => ts.isObjectLiteralExpression(a))
      const swagger = comments
        .map((c) => source.slice(c.pos, c.end))
        .filter((c) => /@(swagger|openapi)/.test(c))
        .join('\n')
        .replace(/\s+/g, ' ')
      const handler = node.arguments.slice(1).filter((a) => a !== spec)
      routes.set(`${node.expression.name.text.toUpperCase()} ${path}`, {
        method: node.expression.name.text.toUpperCase(),
        path,
        line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
        docs: spec ? print(spec, file) : swagger,
        code: handler.map((a) => print(a, file)).join(', '),
      })
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return routes
}

/**
 * Compares the routes registered in one file. `aspects` says whether the
 * Swagger block, the handler or both differ. Helpers the handler calls in
 * other files are not followed.
 */
export function diffRoutes(before, after) {
  const old = readRoutes(before)
  const now = readRoutes(after)
  const result = []
  for (const [key, route] of now) {
    const { method, path, line } = route
    const documented = route.docs !== ''
    const previous = old.get(key)
    if (!previous) {
      result.push({ change: 'added', method, path, line, documented })
      continue
    }
    const aspects = []
    if (previous.docs !== route.docs) aspects.push('docs')
    if (previous.code !== route.code) aspects.push('handler')
    if (aspects.length > 0)
      result.push({
        change: 'modified',
        method,
        path,
        line,
        documented,
        aspects,
      })
  }
  for (const [key, { method, path, line, docs }] of old)
    if (!now.has(key))
      result.push({
        change: 'removed',
        method,
        path,
        line,
        documented: docs !== '',
      })
  return result
}

/** Name -> text for the fields or values of a type, schema or constant list. */
function readMembers(node, file) {
  const members = new Map()
  const visit = (n) => {
    if (ts.isInterfaceDeclaration(n) || ts.isTypeLiteralNode(n)) {
      for (const m of n.members)
        members.set(m.name?.getText(file) ?? print(m, file), print(m, file))
      return
    }
    if (ts.isObjectLiteralExpression(n)) {
      for (const p of n.properties)
        members.set(
          p.name?.getText(file) ?? print(p, file),
          // Default values and spreads have no initializer.
          p.initializer ? print(p.initializer, file) : print(p, file)
        )
      return
    }
    if (ts.isEnumDeclaration(n)) {
      for (const m of n.members)
        members.set(m.name.getText(file), print(m, file))
      return
    }
    if (ts.isArrayLiteralExpression(n)) {
      for (const e of n.elements) members.set(print(e, file), '')
      return
    }
    if (ts.isLiteralTypeNode(n)) {
      members.set(print(n, file), '')
      return
    }
    ts.forEachChild(n, visit)
  }
  visit(node)
  return members
}

function readTypes(source) {
  const file = parse(source)
  const types = new Map()
  const add = (name, node, exported) =>
    types.set(name, {
      exported,
      text: print(node, file),
      members: readMembers(node, file),
      line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
    })
  // `export { A, B }` at the end of a file exports names declared above it.
  const exportedNames = new Set()
  for (const s of file.statements)
    if (
      ts.isExportDeclaration(s) &&
      !s.moduleSpecifier &&
      s.exportClause &&
      ts.isNamedExports(s.exportClause)
    )
      for (const e of s.exportClause.elements)
        exportedNames.add((e.propertyName ?? e.name).text)
  for (const s of file.statements) {
    const direct =
      s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false
    if (
      ts.isInterfaceDeclaration(s) ||
      ts.isTypeAliasDeclaration(s) ||
      ts.isEnumDeclaration(s)
    )
      add(s.name.text, s, direct || exportedNames.has(s.name.text))
    if (ts.isVariableStatement(s))
      for (const d of s.declarationList.declarations)
        if (d.initializer && ts.isIdentifier(d.name))
          add(d.name.text, d, direct || exportedNames.has(d.name.text))
  }
  return new Map([...types].filter(([, t]) => t.exported))
}

/** Compares the exported types, Zod schemas and enums of one file by field. */
export function diffTypes(before, after) {
  const old = readTypes(before)
  const now = readTypes(after)
  const result = []
  for (const [name, type] of now) {
    const previous = old.get(name)
    if (!previous) {
      result.push({ change: 'added', name, line: type.line })
      continue
    }
    if (previous.text === type.text) continue
    const added = [...type.members.keys()].filter(
      (k) => !previous.members.has(k)
    )
    const removed = [...previous.members.keys()].filter(
      (k) => !type.members.has(k)
    )
    const modified = [...type.members]
      .filter(
        ([k, v]) => previous.members.has(k) && previous.members.get(k) !== v
      )
      .map(([k]) => k)
    result.push({
      change: 'modified',
      name,
      line: type.line,
      fields: { added, removed, modified },
    })
  }
  for (const [name, type] of old)
    if (!now.has(name))
      result.push({ change: 'removed', name, line: type.line })
  return result
}

const readDiagrams = (markdown) =>
  [...(markdown ?? '').matchAll(/^```mermaid\r?\n([\s\S]*?)^```/gm)].map((m) =>
    m[1].trim()
  )

/** Mermaid diagrams that differ, paired by their position in the file. */
export function diffDiagrams(before, after) {
  const old = readDiagrams(before)
  const now = readDiagrams(after)
  const result = []
  for (let i = 0; i < Math.max(old.length, now.length); i++)
    if (old[i] !== now[i])
      result.push({ before: old[i] ?? null, after: now[i] ?? null })
  return result
}

/**
 * Identifies the content of a PR regardless of its commits. The web app can
 * compute the same value from GitHub's `GET /pulls/{n}/files` (filename, sha,
 * status, previous_filename) and compare, without a clone. A rename counts as
 * one removed and one written file, since git and GitHub may disagree on what
 * is a rename.
 */
export function fingerprint(files) {
  const lines = files.flatMap((f) => [
    ...(f.previousPath ? [`${f.previousPath}\0removed`] : []),
    f.status === 'removed' ? `${f.path}\0removed` : `${f.path}\0${f.sha}`,
  ])
  return createHash('sha256').update(lines.sort().join('\n')).digest('hex')
}
