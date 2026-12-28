import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import ts from 'typescript'
import { expect, it } from 'vitest'

// On iOS each view a component places in a form section is a row of its own. On Android the
// component is one row, which a `ListItem` it draws claims, leaving no card for anything beside the
// items (`src/components/native/ExpoUiFieldSection.android.tsx`). So a component that returns
// `ListItem`s beside other content wraps that content in `RowContent`, which draws its card.

const app = resolve(import.meta.dirname, '..')
const source = join(app, 'src')
const platformFiles = join(source, 'components', 'native')
const ALWAYS_ROWS = new Set(['ListItem', 'RowContent', 'FieldGroup.SectionHeader', 'FieldGroup.SectionFooter'])

const files = readdirSync(source, { recursive: true, encoding: 'utf8' })
  .map((name) => join(source, name))
  .filter((file) => file.endsWith('.tsx') && !file.startsWith(platformFiles))
  .map((file) => ({
    file,
    sf: ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX),
  }))

const tagOf = (node: ts.JsxElement | ts.JsxSelfClosingElement) =>
  (ts.isJsxElement(node) ? node.openingElement : node).tagName.getText()

/** The elements a fragment puts side by side, through nested fragments, conditions and maps. */
function siblings(node: ts.Node, out: { tag: string; node: ts.Node }[]) {
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) out.push({ tag: tagOf(node), node })
  else if (ts.isJsxFragment(node)) node.children.forEach((child) => siblings(child, out))
  else if (ts.isJsxExpression(node) && node.expression) siblings(node.expression, out)
  else if (ts.isConditionalExpression(node)) {
    siblings(node.whenTrue, out)
    siblings(node.whenFalse, out)
  } else if (ts.isBinaryExpression(node)) siblings(node.right, out)
  else if (ts.isParenthesizedExpression(node)) siblings(node.expression, out)
  else if (ts.isCallExpression(node))
    node.arguments.forEach((arg) => {
      if (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)) siblings(arg.body, out)
    })
}

function returnedFragments(sf: ts.SourceFile) {
  const found: { name?: string; root: ts.Expression }[] = []
  let component: string | undefined
  const visit = (node: ts.Node) => {
    const outer = component
    if (ts.isFunctionDeclaration(node) && node.name) component = node.name.text
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) component = node.name.text
    if (ts.isReturnStatement(node) && node.expression) {
      let root = node.expression
      while (ts.isParenthesizedExpression(root)) root = root.expression
      found.push({ name: component, root })
    }
    ts.forEachChild(node, visit)
    component = outer
  }
  visit(sf)
  return found
}

// Components that draw `ListItem`s as rows are rows themselves where another component places them.
const rowComponents = new Set<string>()
for (const { sf } of files)
  for (const { name, root } of returnedFragments(sf)) {
    if (!name) continue
    const items: { tag: string; node: ts.Node }[] = []
    siblings(root, items)
    if (items.some((item) => item.tag === 'ListItem')) rowComponents.add(name)
  }

it('wraps content beside a component’s ListItems in RowContent', () => {
  const found: string[] = []
  for (const { file, sf } of files)
    for (const { root } of returnedFragments(sf)) {
      if (!ts.isJsxFragment(root)) continue
      const items: { tag: string; node: ts.Node }[] = []
      siblings(root, items)
      if (!items.some((item) => item.tag === 'ListItem')) continue
      for (const item of items)
        if (!ALWAYS_ROWS.has(item.tag) && !rowComponents.has(item.tag))
          found.push(
            `${relative(app, file)}:${sf.getLineAndCharacterOfPosition(item.node.getStart()).line + 1} ${item.tag}`,
          )
    }
  expect(found).toEqual([])
})
