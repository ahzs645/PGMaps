import { parseCsvRows } from '@/lib/parseCsv'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { EMPTY_REVIEW, DEFAULT_RULES, type InventoryData, type TreeReview } from '../types'
import { parseReviews, reviewManifest } from '../reviews'
import type { Forest } from '../property/model'
import { crownFit, bySpecies, pooled } from './diameter'
import { assessStem, stemFields, stemCounts } from './assessment'
import { fitStem } from './sections'
import { inventoryRows, inventoryExport, inventoryCsv, inventoryMapFeatures, summarizeInventory } from '../summary'
import { stemThemes } from './themes'

const base = { height: 24, area: 12, width: Math.sqrt(48 / Math.PI), boundary: false, review: EMPTY_REVIEW }
const fit = { ...fitStem([], 'Matched scan'), dbh: 27, lean: 11, bearing: 45, curvature: 0.004, sweep: 1.5 }
const inventory: InventoryData = JSON.parse(
  readFileSync(new URL('../inventory.generated.json', import.meta.url), 'utf8'),
)

it('reproduces the property equation and all height curves from the bundled BC donors', () => {
  const f: Forest = JSON.parse(
    gunzipSync(readFileSync(new URL('../property/inputs/forest.gz', import.meta.url))).toString(),
  )
  expect(crownFit).toEqual({ limits: f.limits, diameter: f.diameter })
  const stems = f.donors.flatMap((d) => d.stems)
  expect(stems).toHaveLength(7745)
  const mean = (a: number[]) => a.reduce((m, v) => m + v, 0) / a.length
  for (const code of new Set(['', ...stems.map((row) => row[2])])) {
    const group = code ? stems.filter((row) => row[2] === code) : stems
    const fit = code ? bySpecies[code] : pooled
    if (group.length < 30) {
      expect(fit).toBeUndefined()
      continue
    }
    const h = group.map((r) => r[0]),
      x = h.map(Math.log),
      y = group.map((r) => Math.log(r[1]))
    const mx = mean(x),
      my = mean(y)
    const b = mean(x.map((v, i) => (v - mx) * (y[i] - my))) / mean(x.map((v) => (v - mx) ** 2))
    const a = mean(group.map(([height, dbh]) => dbh / height ** b))
    expect(fit[0]).toBeCloseTo(a, 10)
    expect(fit[1]).toBeCloseTo(b, 10)
    expect(fit.slice(2)).toEqual([Math.min(...h), Math.max(...h)])
  }
})

describe('stem evidence and the inspection queue', () => {
  it('keeps observed, fitted and estimated sources separate and applies model limits', () => {
    expect(assessStem(base).source).toBe('BC height and crown')
    const review = { ...EMPTY_REVIEW, species: 'PLI' }
    const species = assessStem({ ...base, review })
    expect(species.alternative).toBeCloseTo(bySpecies.PL[0] * base.height ** bySpecies.PL[1], 9)
    expect(assessStem({ ...base, review: { ...review, species: 'SX' } }).source).toBe('BC height and crown')
    expect(assessStem({ ...base, height: 38, review }).reviewedSpecies).toBeNull()
    expect(assessStem({ ...base, review, fit })).toMatchObject({ alternative: 27, source: 'Fitted section' })
    const r = assessStem({ ...base, fit, review: { ...review, dbh_cm: 29 } })
    expect(r).toMatchObject({ alternative: 29, source: 'Entered DBH', direct: 27 })
    expect(r.delta).toBeCloseTo(29 - r.global!)
    expect(assessStem({ ...base, area: 102 })).toMatchObject({ bc: null, alternative: null, delta: null })
    expect(assessStem({ ...base, height: 6 })).toMatchObject({ heightOnly: null, bc: null, alternative: null })
    expect(assessStem({ ...base, width: 42 })).toMatchObject({ global: null, delta: null })
    expect(assessStem({ ...base, width: null, area: null })).toMatchObject({
      global: null,
      bc: null,
      alternative: null,
      priority: 'unknown',
    })
  })
  it('uses identical units, respects the threshold, never uses sweep alone and never infers safety', () => {
    const r = assessStem({ ...base, review: { ...EMPTY_REVIEW, dbh_cm: 24 } })
    expect(r.alternativeHD).toBe(100)
    expect(r.priority).toBe('ratio')
    expect(assessStem({ ...base, fit }).priority).toBe('lean')
    expect(assessStem({ ...base, fit: { ...fit, lean: 10, sweep: 75 } }).priority).toBe('clear')
    const alert = assessStem({ ...base, fit, review: { ...EMPTY_REVIEW, target: true, rootMovement: true } })
    expect(alert.priority).toBe('observedTarget')
    expect(alert.reason).toContain('Root or soil movement')
    expect(assessStem({ ...base, review: { ...EMPTY_REVIEW, recentLean: true } }).priority).toBe('observed')
    expect(Object.keys(stemFields(alert)).some((k) => /probability|safe|failure/.test(k))).toBe(false)
  })
  it('does not count clipped, excluded or unresolved trees as pairs', () => {
    for (const status of ['excluded', 'split', 'merged'] as const) {
      const s = assessStem({ ...base, fit, review: { ...EMPTY_REVIEW, status, damage: true } })
      expect(s).toMatchObject({
        global: null,
        alternative: null,
        delta: null,
        lean: null,
        sweep: null,
        curvature: null,
        change: 'unknown',
        priority: 'unknown',
      })
    }
    const edge = assessStem({ ...base, fit, boundary: true, review: { ...EMPTY_REVIEW, damage: true } })
    expect(edge).toMatchObject({ delta: null, priority: 'observed', lean: null })
    expect(stemCounts([edge])).toMatchObject({ paired: 0, median: null, direct: 0, axes: 0 })
  })
  it('accepts prior manifests and validates optional observations', () => {
    const id = inventory.crowns.features[0].properties.id
    const manifest = (r: TreeReview) => reviewManifest(inventory, { [id]: r })
    expect(parseReviews(manifest(EMPTY_REVIEW), inventory)[id]).toEqual(EMPTY_REVIEW)
    const observed = { ...EMPTY_REVIEW, target: true, recentLean: true }
    expect(parseReviews(manifest(observed), inventory)[id]).toEqual(observed)
    expect(() => parseReviews(manifest({ ...observed, target: 'yes' } as unknown as TreeReview), inventory)).toThrow(
      'Invalid',
    )
  })
})

it('pairs the same saved crowns and exports the displayed evidence without changing stock', () => {
  const rows = inventoryRows(inventory, 'foresttools-base', DEFAULT_RULES, {}, null)
  expect(rows).toHaveLength(360)
  const s = rows.map((r) => r.stem)
  expect(s.filter((t) => t.globalHD !== null)).toHaveLength(281)
  expect(stemCounts(s)).toMatchObject({ paired: 239, before: 8, after: 2, changed: 6, inspect: 10 })
  expect(s.filter((t) => t.delta !== null && t.heightHD !== null && t.heightHD >= 100)).toHaveLength(26)
  expect(s.filter((t) => t.change === 'removed' && t.priority === 'verify')).toHaveLength(6)
  const id = rows.find((r) => r.stem.delta !== null)!.tree.properties.id
  const withScan = inventoryRows(inventory, 'foresttools-base', DEFAULT_RULES, {}, null, { [id]: fit })
  expect(summarizeInventory(rows, inventory, null, DEFAULT_RULES)).toEqual(
    summarizeInventory(withScan, inventory, null, DEFAULT_RULES),
  )
  const tree = withScan.find((r) => r.tree.properties.id === id)!
  for (const [key, theme] of Object.entries(stemThemes)) {
    const feature = inventoryMapFeatures([tree], key, id).features[0]
    expect(feature.properties).toMatchObject({ selected: true, id, colour: theme.colour(tree.stem) })
    expect(theme.legend.some(([, fill]) => fill === feature.properties!.colour)).toBe(true)
  }
  const [header, values] = parseCsvRows(inventoryCsv([tree]))
  expect(header).toHaveLength(values.length)
  expect(values[header.indexOf('lower_lean_deg')]).toBe('11')
  const close = rows.find((r) => r.tree.properties.local_id === 'foresttools-base:14-6:70')!.stem
  expect(close.globalHD).toBeCloseTo(100.03, 2)
  expect(close.change).toBe('removed')
  expect(assessStem({ ...base, review: { ...EMPTY_REVIEW, dbh_cm: 24.001 } }).priority).toBe('clear')
  const json = inventoryExport(inventory, [tree], DEFAULT_RULES, null)
  expect(json.features[0].properties).toMatchObject({
    id,
    alternative_dbh_cm: 27,
    lower_lean_deg: 11,
    sweep_cm: 1.5,
    inspection: 'Check lower-stem lean',
  })
})
