import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import ts from 'typescript'
import { expect, it } from 'vitest'

// A form's direct children are sections, components that render sections, or single rows
// (`src/components/native/formChildren.ts`). Android's form passes an app component through as
// list items, so one that renders a bare `@expo/ui` control in place of a section would draw that
// control outside any card. This scan finds every component placed directly in a form and checks
// what it returns.

const app = resolve(import.meta.dirname, '..')
const source = join(app, 'src')
const CONTAINERS = new Set(['Sheet', 'MapPage', 'Form', 'FieldGroup'])
const ALLOWED_ROOTS = new Set(['FieldGroup.Section', 'Spacer'])
const PLATFORM_UI = /^@expo\/ui(?:\/jetpack-compose|\/swift-ui)?$/

const files = readdirSync(source, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.tsx'))
  .map((f) => join(source, f))
const parsed = new Map<string, ts.SourceFile>()
const parse = (file: string) => {
  let sf = parsed.get(file)
  if (!sf) {
    sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    parsed.set(file, sf)
  }
  return sf
}
const tagOf = (node: ts.JsxElement | ts.JsxSelfClosingElement) =>
  (ts.isJsxElement(node) ? node.openingElement : node).tagName.getText()

/** The module an identifier is imported from in `sf`, if any. */
function importOf(sf: ts.SourceFile, name: string) {
  for (const statement of sf.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
    const bindings = statement.importClause?.namedBindings
    if (bindings && ts.isNamedImports(bindings) && bindings.elements.some((e) => e.name.text === name))
      return statement.moduleSpecifier.text
  }
}

/** The files that may declare a component: its own file, or each platform's file of a relative import. */
function declaringFiles(sf: ts.SourceFile, name: string) {
  const from = importOf(sf, name)
  if (!from) return [sf.fileName]
  if (!from.startsWith('.')) return []
  const base = resolve(dirname(sf.fileName), from)
  return [base + '.tsx', base + '.android.tsx', base + '/index.tsx'].filter(existsSync)
}

/** The JSX tags a function returns at the top, through fragments, conditionals and maps. */
function returnTags(fn: ts.FunctionLikeDeclaration) {
  const tags: string[] = []
  const roots = (node: ts.Node | undefined): void => {
    if (!node) return
    if (ts.isParenthesizedExpression(node) || ts.isJsxExpression(node)) return roots(node.expression)
    if (ts.isConditionalExpression(node)) return [node.whenTrue, node.whenFalse].forEach(roots)
    if (ts.isBinaryExpression(node)) return roots(node.right)
    if (ts.isJsxFragment(node)) return node.children.forEach(roots)
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = tagOf(node)
      if (tag === 'Fragment' && ts.isJsxElement(node)) return node.children.forEach(roots)
      tags.push(tag)
      return
    }
    if (ts.isCallExpression(node))
      for (const arg of node.arguments) if (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)) returnsOf(arg.body)
  }
  const returnsOf = (body: ts.Node) => {
    if (!ts.isBlock(body)) return roots(body)
    body.forEachChild(function visit(node) {
      if (ts.isFunctionLike(node)) return
      if (ts.isReturnStatement(node)) roots(node.expression)
      else node.forEachChild(visit)
    })
  }
  if (fn.body) returnsOf(fn.body)
  return tags
}

function declaration(sf: ts.SourceFile, name: string) {
  for (const statement of sf.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) return statement
    if (ts.isVariableStatement(statement))
      for (const d of statement.declarationList.declarations) {
        if (!ts.isIdentifier(d.name) || d.name.text !== name) continue
        let init = d.initializer
        while (init && ts.isCallExpression(init) && init.arguments.length) init = init.arguments[0] // memo(...)
        if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) return init
      }
  }
}

/** Components placed directly in a form, through fragments, conditionals and maps. */
function placed(sf: ts.SourceFile) {
  const found: { name: string; at: string }[] = []
  const collect = (node: ts.Node | undefined): void => {
    if (!node || ts.isJsxText(node)) return
    if (ts.isJsxExpression(node) || ts.isParenthesizedExpression(node)) return collect(node.expression)
    if (ts.isConditionalExpression(node)) return [node.whenTrue, node.whenFalse].forEach(collect)
    if (ts.isBinaryExpression(node)) return collect(node.right)
    if (ts.isJsxFragment(node)) return node.children.forEach(collect)
    if (ts.isCallExpression(node)) {
      for (const arg of node.arguments)
        if (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)) {
          if (!ts.isBlock(arg.body)) collect(arg.body)
          else
            arg.body.forEachChild(function visit(s) {
              if (ts.isReturnStatement(s)) collect(s.expression)
              else if (!ts.isFunctionLike(s)) s.forEachChild(visit)
            })
        }
      return
    }
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = tagOf(node)
      if (tag === 'Fragment' && ts.isJsxElement(node)) return node.children.forEach(collect)
      if (/^[A-Z]\w*$/.test(tag) && !PLATFORM_UI.test(importOf(sf, tag) ?? '') && tag !== 'BareRow') {
        const { line } = sf.getLineAndCharacterOfPosition(node.getStart())
        found.push({ name: tag, at: relative(app, sf.fileName) + ':' + (line + 1) })
      }
    }
  }
  sf.forEachChild(function visit(node) {
    if (ts.isJsxElement(node)) {
      const own = node.openingElement.attributes.properties.some(
        (p) => ts.isJsxAttribute(p) && p.name.getText() === 'ownsScroll',
      )
      if (CONTAINERS.has(tagOf(node)) && !own) node.children.forEach(collect)
    }
    node.forEachChild(visit)
  })
  return found
}

it('places only sections, components that render sections, or rows directly in a form', () => {
  const checked = new Set<string>()
  const problems: string[] = []
  for (const file of files) {
    const sf = parse(file)
    for (const { name, at } of placed(sf)) {
      for (const declaring of declaringFiles(sf, name)) {
        const owner = parse(declaring)
        const fn = declaration(owner, name)
        if (!fn) continue
        checked.add(name)
        for (const tag of returnTags(fn)) {
          const root = tag.split('.')[0]
          // A spacer is room, not a control: as its own list item it draws nothing (ListEndSpace).
          if (!ALLOWED_ROOTS.has(tag) && PLATFORM_UI.test(importOf(owner, root) ?? ''))
            problems.push(`${name} (placed at ${at}) returns <${tag}>: wrap it in <FieldGroup.Section> or <BareRow>`)
        }
      }
    }
  }
  expect(problems).toEqual([])
  // The scan reaches the components it is meant to hold, such as the Maps catalogue and the Saved search.
  expect(checked).toContain('MapBrowser')
  expect(checked).toContain('SavedResults')
  expect(checked.size).toBeGreaterThan(30)
})

// Android's `FieldGroup` draws a component that returns sections as one blank card; `Form` passes
// it through (`src/components/native/Form.android.tsx`). Only `Form.tsx` holds a `FieldGroup`.
it('makes every form a Form, never a FieldGroup', () => {
  const found: string[] = []
  for (const file of files) {
    if (file === join(source, 'components/native/Form.tsx')) continue
    const visit = (node: ts.Node) => {
      if ((ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) && tagOf(node) === 'FieldGroup')
        found.push(`${relative(app, file)}:${parse(file).getLineAndCharacterOfPosition(node.getStart()).line + 1}`)
      ts.forEachChild(node, visit)
    }
    visit(parse(file))
  }
  expect(found).toEqual([])
})
