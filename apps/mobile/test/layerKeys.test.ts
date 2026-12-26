import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { expect, it } from 'vitest'

const root = join(import.meta.dirname, '../src')
const isSource = /^(GeoJSON|Vector|Raster|Image)Source$/

type Child = ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxExpression | ts.JsxFragment

function keyed(child: Child) {
  if (!ts.isJsxElement(child) && !ts.isJsxSelfClosingElement(child)) return false
  const { attributes } = ts.isJsxElement(child) ? child.openingElement : child
  return attributes.properties.some((p) => ts.isJsxAttribute(p) && p.name.getText() === 'key')
}

/** The elements an expression may show, or none when it may show nothing. A list keys its own. */
function shown(expression: ts.Expression | undefined): { elements: Child[]; optional: boolean } {
  if (!expression) return { elements: [], optional: false }
  if (ts.isParenthesizedExpression(expression)) return shown(expression.expression)
  if (ts.isJsxElement(expression) || ts.isJsxSelfClosingElement(expression))
    return { elements: [expression], optional: false }
  if (ts.isConditionalExpression(expression)) {
    const sides = [shown(expression.whenTrue), shown(expression.whenFalse)]
    return {
      elements: sides.flatMap((side) => side.elements),
      optional: sides.some((side) => side.optional || !side.elements.length),
    }
  }
  if (ts.isBinaryExpression(expression)) return { ...shown(expression.right), optional: true }
  return { elements: [], optional: true }
}

function unkeyedLayers(file: string) {
  const source = ts.createSourceFile(file, readFileSync(join(root, file), 'utf8'), ts.ScriptTarget.Latest, true)
  const found: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isJsxElement(node) && isSource.test(node.openingElement.tagName.getText())) {
      let shifts = false
      for (const child of node.children) {
        if (ts.isJsxText(child) || (ts.isJsxExpression(child) && !child.expression)) continue
        const { elements, optional } = ts.isJsxExpression(child)
          ? shown(child.expression)
          : { elements: [child], optional: false }
        for (const element of elements)
          if (shifts && !keyed(element))
            found.push(`${file}:${source.getLineAndCharacterOfPosition(element.getStart()).line + 1}`)
        shifts ||= optional
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

/**
 * MapLibre React Native drops the empty children of a source before React places them, so turning an
 * optional layer on moves every layer after it, and a layer that meets another one's id throws
 * "`id` cannot be changed" and takes the screen down. A key holds each layer to itself.
 */
it('keys every layer that follows an optional one in the same source', () => {
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.tsx'))
  expect(files.flatMap(unkeyedLayers)).toEqual([])
})
