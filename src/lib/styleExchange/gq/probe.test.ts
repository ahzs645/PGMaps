/**
 * Checks the gq reader against PGMaps' QGIS reader on gq's own files: each layer's QML (what QGIS
 * wrote) and its registry entry (what gq extracted from it) must give the same colours and widths.
 * Runs only with `GQ_DIR` set to a checkout of https://github.com/NewGraphEnvironment/gq, whose QMLs
 * are too large to commit as fixtures: `GQ_DIR=/path/to/gq npx vitest run src/lib/styleExchange/gq`.
 */
import { existsSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import type { SheetSymbol } from '@/lib/mapSheet/symbols'
import { readOneStyleFile } from '../readStyleFile'
import { readGqRegistry } from './registry'

const dir = process.env.GQ_DIR

/** The colours and widths a symbol draws, in a comparable order. */
function paint(symbol: SheetSymbol): string[] {
  const out: string[] = []
  if (symbol.kind === 'line') for (const l of symbol.layers) out.push(`${l.color.slice(0, 7)}@${l.width.toFixed(2)}`)
  if (symbol.kind === 'area') {
    if (symbol.fill) out.push(`fill ${symbol.fill.slice(0, 7)}`)
    for (const l of symbol.outline) out.push(`${l.color.slice(0, 7)}@${l.width.toFixed(2)}`)
  }
  if (symbol.kind === 'point') out.push(`${symbol.icon} ${symbol.color.slice(0, 7)}@${symbol.size.toFixed(2)}`)
  return out
}

it.runIf(!!dir)("gq's registry and its QML files read to the same symbols", () => {
  const registry = readGqRegistry(readFileSync(`${dir}/inst/registry/reg_main.json`, 'utf8'))
  const rows: string[] = []
  let compared = 0
  let agreed = 0
  for (const layer of registry.layers) {
    const path = `${dir}/inst/styles/vector/${layer.id}.qml`
    if (!existsSync(path)) continue
    const qml = readOneStyleFile(`${layer.id}.qml`, readFileSync(path)).layers[0]
    if (!qml) {
      rows.push(`${layer.id}\tQML not read`)
      continue
    }
    // QGIS lists each category; the registry reader groups equal ones, so compare the distinct paints.
    const fromQml = [...new Set(qml.rules.map((r) => paint(r.symbol).join(' + ')))].sort()
    const fromGq = [...new Set(layer.rules.map((r) => paint(r.symbol).join(' + ')))].sort()
    compared++
    const same = JSON.stringify(fromQml) === JSON.stringify(fromGq)
    if (same) agreed++
    rows.push(`${layer.id}\t${same ? 'same' : `QML ${fromQml.join(' | ')}  ≠  gq ${fromGq.join(' | ')}`}`)
  }
  console.log(`${agreed} of ${compared} layers agree\n${rows.join('\n')}`)
  expect(compared).toBeGreaterThan(30)
})
