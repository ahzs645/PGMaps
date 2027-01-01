import { parseCsvRecords } from '@/lib/parseCsv'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { decodeGrid, regionalLayers, regionalSource, topCount } from './layers'
import { withExperimental, supportedInventory } from '../inventory/experimental'
import { withRefinement, splitFamily, missingSplitReturns } from '../inventory/refinement'
import { withStructure } from '../inventory/structure'
import {
  checkInventoryData,
  inventoryCsv,
  inventoryMapFeatures,
  inventoryRows,
  matchInventories,
  summarizeInventory,
} from '../inventory/summary'
import { DEFAULT_RULES, type InventoryData } from '../inventory/types'
import { assignedPoints } from '../inventory/useInventoryPoints'

const read = (file: string) => gunzipSync(readFileSync(new URL('./data/' + file, import.meta.url)))
const source: InventoryData = JSON.parse(
  readFileSync(new URL('../inventory/inventory.generated.json', import.meta.url), 'utf8'),
)
const extra = JSON.parse(read('crowns.grid').toString())
const data = withExperimental(source, extra)

describe('regional layer assets', () => {
  it('preserves both native grids, missing values and matching canopy heights at treetops', () => {
    expect(regionalLayers).toHaveLength(64)
    expect(source.source_sha256).toBe(regionalSource)
    expect(regionalLayers.filter((l) => l.resolution === 20)).toHaveLength(60)
    for (const layer of regionalLayers) {
      const buf = Uint8Array.from(read(layer.file)).buffer
      const grid = decodeGrid(layer, buf)
      expect(grid.sample(0, 0)).toBeNull()
      expect(Number.isNaN(grid.value(0))).toBe(true)
      if (layer.id === 'chm') {
        const points = new Float64Array(Uint8Array.from(read('tops.grid')).buffer)
        expect(points.length).toBe(topCount * 3)
        for (let i = 0; i < points.length; i += 300)
          expect(grid.sample(points[i], points[i + 1])).toBeCloseTo(points[i + 2], 2)
      }
    }
  })
  it('checks the extension against its parent run and supports only the six processed cores', () => {
    expect(() => withExperimental(source, { ...extra, run_id: 'changed' })).toThrow(/Mismatched/)
    checkInventoryData(data, regionalSource)
    const exp = supportedInventory(data, 'pg-mean')
    expect(exp.support.features).toHaveLength(6)
    expect(summarizeInventory([], exp, null, DEFAULT_RULES).covered_ha).toBeCloseTo(1.5)
    expect(supportedInventory(data, 'sat')).toBe(data)
    const polygon = data.support.features.find((f) => f.properties?.id === '7-25')!
    for (const [method, n] of Object.entries({
      'pg-mean': 37,
      'pg-raw': 90,
      'pg-wide': 28,
      'faib-watershed': 37,
      sat: 128,
      forainet: 75,
      'foresttools-base': 71,
    })) {
      expect(inventoryRows(data, method, DEFAULT_RULES, {}, polygon)).toHaveLength(n)
    }
  })
  it('binds checks to the exact candidate, original return count and source run', () => {
    const checks = JSON.parse(read('structure.grid').toString())
    const loaded = withStructure(data, checks)
    expect(loaded.crowns.features).toHaveLength(3434)
    expect(data.crowns.features[0].properties.structure).toBeUndefined()
    expect(() => withStructure(data, { ...checks, revision: 'old' })).toThrow(/Mismatched/)
    expect(() => withStructure(data, { ...checks, source_sha256: 'other' })).toThrow(/Mismatched/)
    expect(() => withStructure(data, { ...checks, records: {} })).toThrow(/Invalid/)
    const core = data.support.features.find((f) => f.properties?.id === '7-25')!
    const rows = inventoryRows(loaded, 'faib-watershed', DEFAULT_RULES, {}, core)
    expect(
      ['Supported', 'Review', 'Insufficient'].map(
        (s) => rows.filter((r) => r.tree.properties.structure?.status === s).length,
      ),
    ).toEqual([21, 14, 2])
    expect(rows.filter((r) => r.tree.properties.structure?.disagreement)).toHaveLength(17)
    const high = rows.find((r) => r.tree.properties.label === 47)!
    expect(high.tree.properties.structure).toMatchObject({
      canopy_n: 913,
      max_m: 34.06,
      screened_max_m: 27.28,
      action: 'Use filtered height',
      p99_m: 26.91,
      status: 'Review',
      flags: 'peak|offset',
    })
    expect(inventoryCsv([high])).toContain('"peak|offset","913","34.06","26.91"')
    expect(inventoryMapFeatures([high], 'structure', '').features[0].properties?.colour).toEqual('#f59e0b')
    const point = source.crowns.features.find((f) => f.properties.point_count !== null)!
    checks.records[point.properties.id].returns++
    expect(() => withStructure(source, checks)).toThrow(/Invalid/)
  })
  it('binds reciprocal split labels to the same core and method and preserves abstentions', () => {
    const checks = JSON.parse(read('structure.grid').toString())
    const loaded = withStructure(withRefinement(data, JSON.parse(read('refined.grid').toString())), checks)
    const props = loaded.crowns.features.map((f) => f.properties)
    const checked = props.flatMap((p) => p.structure?.grouping ?? [])
    expect(checked).toHaveLength(2262)
    expect(checked.filter((g) => g.peaks > 1)).toHaveLength(205)
    expect(checked.reduce((n, g) => n + g.peers.length, 0)).toBe(560)
    const first = props.find((p) => p.local_id === 'pg-balanced:7-25:39')!
    const second = props.find((p) => p.local_id === 'pg-balanced:7-25:37101')!
    expect(first.structure?.grouping?.peers).toEqual([{ label: 37101, own: 190, other: 301, total: 491 }])
    expect(second.structure?.grouping?.peers).toEqual([{ label: 39, own: 301, other: 190, total: 491 }])
    const rows = inventoryRows(loaded, 'pg-balanced', DEFAULT_RULES, {}, null)
    const csv = inventoryCsv(rows.filter((r) => r.tree.properties.id === first.id))
    expect(csv).toContain('dominant_peaks,peak_span_m,split_peer_labels')
    expect(parseCsvRecords(csv)).toMatchObject([{ dominant_peaks: '0', peak_span_m: '', split_peer_labels: '37101' }])
    checks.records[first.id].grouping.peers[0].other++
    expect(() => withStructure(loaded, checks)).toThrow(/split partner/)
    checks.records[first.id].grouping.peers = []
    expect(() => withStructure(loaded, checks)).toThrow(/split partner/)
    for (const p of props) delete checks.records[p.id].grouping
    expect(withStructure(loaded, checks).crowns.features[0].properties.structure?.grouping).toBeUndefined()
  })
  it('retains the original apex and connects proposals to their own parent in the same core', () => {
    const splits = JSON.parse(read('refined.grid').toString())
    const checks = JSON.parse(read('structure.grid').toString())
    const extended = withStructure(withRefinement(data, splits), checks)
    checkInventoryData(extended, regionalSource)
    expect(extended.crowns.features).toHaveLength(3924)
    const original = extended.crowns.features.find(
      (f) => f.properties.local_id === 'faib-watershed:7-25:52',
    )!.properties
    const family = splitFamily(extended, original)
    expect(family).toHaveLength(7)
    expect(family.every((p) => p.chunk === '7-25')).toBe(true)
    expect(original.structure?.returns).toBe(3930)
    expect(original.structure?.grouping).toEqual({ peaks: 2, span_m: 4.1, peers: [] })
    expect(missingSplitReturns(family)).toEqual([])
    const boundary = extended.crowns.features.find(
      (f) => f.properties.local_id === 'faib-watershed:1-19:41',
    )!.properties
    const clipped = splitFamily(extended, boundary)
    expect(clipped).toHaveLength(3)
    expect(missingSplitReturns(clipped)).toEqual([
      { id: 'pg-conservative', missing: 144 },
      { id: 'pg-balanced', missing: 144 },
    ])
    for (const id of ['pg-conservative', 'pg-balanced']) {
      expect(supportedInventory(extended, id).support.features).toHaveLength(6)
      const parts = family.filter((p) => p.method === id)
      expect(parts).toHaveLength(id === 'pg-conservative' ? 2 : 4)
      expect(parts.reduce((n, p) => n + p.structure!.returns, 0)).toBe(3930)
      expect(parts.reduce((n, p) => n + p.crown_area_m2!, 0)).toBe(original.crown_area_m2)
      expect(parts.every((p) => p.parent_sheet_id === 5585)).toBe(true)
      expect(splitFamily(extended, parts[0])).toEqual(family)
    }
    expect(() => withRefinement(data, { ...splits, grids: { ...splits.grids, parent_revision: 'other' } })).toThrow(
      /Mismatched/,
    )
    expect(() => withRefinement(data, { ...splits, features: [] })).toThrow(/Incomplete/)
    const sibling = splits.features.find(
      (t: { properties: { local_id: string } }) => t.properties.local_id === 'pg-conservative:7-25:36165',
    )
    sibling.properties.parent_sheet_id++
    expect(() => withRefinement(data, splits)).toThrow(/source sheet identity/)
  })
  it('preserves greedy one-to-one matches and distance tie order across the cores', () => {
    const left = inventoryRows(data, 'pg-mean', DEFAULT_RULES, {}, null)
    for (const m of data.methods) {
      const right = inventoryRows(data, m.id, DEFAULT_RULES, {}, null)
      const pairs: { a: number; b: number; distance: number }[] = []
      left.forEach(({ tree: { properties: p } }, a) =>
        right.forEach(({ tree: { properties: q } }, b) => {
          if (p.chunk !== q.chunk) return
          const distance = Math.hypot(
            (p.lon - q.lon) * 111320 * Math.cos((p.lat * Math.PI) / 180),
            (p.lat - q.lat) * 111320,
          )
          if (distance <= 5) pairs.push({ a, b, distance })
        }),
      )
      const a = new Set<number>(),
        b = new Set<number>()
      const expected = pairs
        .sort((p, q) => p.distance - q.distance || p.a - q.a || p.b - q.b)
        .filter((p) => {
          if (a.has(p.a) || b.has(p.b)) return false
          a.add(p.a)
          b.add(p.b)
          return true
        })
      expect(matchInventories(left, right).matches).toEqual(expected)
    }
  })
  it('indexes each model column once and keeps label zero', () => {
    const core = {
      chunk: data.crowns.features[0].properties.chunk,
      source_sha256: regionalSource,
      run_id: source.run_id,
      points: [
        [0, 0, 0, 5, 1, 0, -1],
        [0, 0, 0, 5, 2, -1, 0],
      ],
    }
    const tree = {
      ...data.crowns.features[0],
      properties: { ...data.crowns.features[0].properties, method: 'sat', label: 0 },
    }
    const first = assignedPoints(core, tree)
    expect(first).toEqual([core.points[0]])
    expect(assignedPoints(core, tree)).toBe(first)
    tree.properties.method = 'forainet'
    expect(assignedPoints(core, tree)).toEqual([core.points[1]])
  })
})
