import { readFileSync } from 'node:fs'
import proj4 from 'proj4'
import { readCore } from './pointCodec'
import { describe, it, expect } from 'vitest'
import { METRIC_CRS } from '@/lib/lidar/sourceGrids'
import { estimatedDbh, stemVolume } from './allometry'
import { drawnPolygon, parseInventoryPolygon, polygonHa, scopeArea } from './geometry'
import {
  checkInventoryData,
  inventoryRows,
  summarizeInventory,
  standTable,
  matchInventories,
  inventoryExport,
} from './summary'
import { parseReviews, reviewManifest } from './reviews'
import { DEFAULT_RULES, type InventoryData } from './types'
import { DEFAULT_CANDIDATE_RANGE, filterCandidates, sortCandidates } from './candidateTable'
const data: InventoryData = JSON.parse(readFileSync(new URL('./inventory.generated.json', import.meta.url), 'utf8'))
const wgs = (x: number, y: number) => proj4(METRIC_CRS, 'EPSG:4326', [x, y]) as [number, number]
describe('inventory equations and geometry', () => {
  it('uses Jucker equation 6 and refuses missing crown dimensions', () => {
    expect(estimatedDbh(30, 6)).toBeCloseTo(0.557 * 180 ** 0.809 * Math.exp(0.056 ** 2 / 2), 10)
    expect(estimatedDbh(30, null)).toBeNull()
    expect(estimatedDbh(0, 6)).toBeNull()
    const v = stemVolume('SX', 37.136, 27.08)
    expect(v.total).toBeCloseTo(Math.exp(-9.951) * 37.136 ** 1.807 * 27.08 ** 1.08, 10)
    expect(v.merchant).toBeCloseTo(Math.exp(-10.223) * 37.136 ** 1.781 * 27.08 ** 1.178, 10)
    expect(stemVolume('UNKNOWN', 37, 27).total).toBeNull()
    expect(stemVolume('EP', 37, 30).total).toBeNull()
    expect(stemVolume('SX', 10, 12, 12.5).merchant).toBe(0)
  })
  it('calculates projected hectares, respects holes and refuses crossing boundaries', () => {
    const polygon = drawnPolygon([
      wgs(511000, 5971000),
      wgs(511100, 5971000),
      wgs(511100, 5971100),
      wgs(511000, 5971100),
    ])
    expect(polygonHa(polygon)).toBeCloseTo(1, 5)
    const hole = [
      wgs(511020, 5971020),
      wgs(511040, 5971020),
      wgs(511040, 5971040),
      wgs(511020, 5971040),
      wgs(511020, 5971020),
    ]
    if (polygon.geometry.type !== 'Polygon') throw Error('test polygon')
    const withHole = parseInventoryPolygon(
      JSON.stringify({
        ...polygon,
        geometry: { ...polygon.geometry, coordinates: [...polygon.geometry.coordinates, hole] },
      }),
    )
    expect(polygonHa(withHole)).toBeCloseTo(0.96, 5)
    expect(() =>
      drawnPolygon([wgs(511000, 5971000), wgs(511100, 5971100), wgs(511000, 5971100), wgs(511100, 5971000)]),
    ).toThrow()
    expect(() => parseInventoryPolygon('{"type":"Point","coordinates":[0,0]}')).toThrow(/Polygon/)
  })
})
describe('actual inventory snapshot', () => {
  it('uses inclusive candidate ranges and sorts missing measurements last without mutating analytical rows', () => {
    const area = data.support.features.find((f) => f.properties?.id === '1-19')!
    const rows = inventoryRows(data, 'sat', DEFAULT_RULES, {}, area)
    expect(rows).toHaveLength(162)
    expect(filterCandidates(rows, { ...DEFAULT_CANDIDATE_RANGE, minimum: 20 }).rows).toHaveLength(124)
    const exact = filterCandidates(rows, { ...DEFAULT_CANDIDATE_RANGE, minimum: 20.02, maximum: 20.02 })
    expect(exact.rows.some((r) => r.tree.properties.label === 0)).toBe(true)
    expect(exact.rows.every((r) => r.tree.properties.height_m === 20.02)).toBe(true)
    const sample: typeof rows = [
      { ...rows[0], total: null, merchant: null },
      { ...rows[1], total: 1, merchant: 0.8 },
      { ...rows[2], total: 0, merchant: 0 },
    ]
    const volume = { ...DEFAULT_CANDIDATE_RANGE, metric: 'volume' as const }
    expect(filterCandidates(sample, volume).rows).toEqual(sample)
    expect(filterCandidates(sample, { ...volume, maximum: 0 }).rows).toEqual([sample[2]])
    expect(filterCandidates(sample, { ...volume, minimum: 1, maximum: 0 })).toEqual({ invalid: true, rows: sample })
    expect(sortCandidates(sample, 'volume', false).map((r) => r.total)).toEqual([0, 1, null])
    expect(sortCandidates(sample, 'volume', true).map((r) => r.total)).toEqual([1, 0, null])
    expect(sample.map((r) => r.total)).toEqual([null, 1, 0])
  })
  it('contains executed method outputs, correct supported area and aligned unthinned point assets', async () => {
    expect(() => checkInventoryData(data, data.source_sha256)).not.toThrow()
    expect(data.foresttools.version).toBe('1.0.4')
    expect(data.support.features).toHaveLength(7)
    expect(scopeArea(data.support, null).covered_ha).toBeCloseTo(1.75, 3)
    for (const run of data.foresttools.runs) expect(run.crowns).toBe(run.treetops)
    const bytes = readFileSync(new URL('./points/1-19.grid', import.meta.url))
    const core = await readCore(new Response(new Uint8Array(bytes)), false)
    expect(core.run_id).toBe(data.run_id)
    expect(core.points).toHaveLength(157614)
    expect(new Set(core.points.map((p: number[]) => p[4])).size).toBe(core.points.length)
    for (const method of ['sat', 'forainet', 'fora-fixed', 'fora-variable']) {
      const column = { sat: 5, forainet: 6, 'fora-fixed': 9, 'fora-variable': 10 }[method]!
      // Count every original return once per method instead of rescanning the core for each tree.
      const counts = new Map<number, number>()
      for (const point of core.points) counts.set(point[column], (counts.get(point[column]) ?? 0) + 1)
      for (const f of data.crowns.features.filter(
        (f) => f.properties.chunk === '1-19' && f.properties.method === method,
      )) {
        expect(counts.get(f.properties.label) ?? 0).toBe(f.properties.point_count)
      }
    }
  })
  it('reconciles polygon summaries and stand classes without counting unsupported area or excluded candidates', () => {
    const polygon = data.support.features[0],
      rules = { ...DEFAULT_RULES, speciesMode: 'reviewed' as const }
    const rows = inventoryRows(data, 'foresttools-base', rules, {}, polygon),
      totals = summarizeInventory(rows, data, polygon, rules)
    expect(totals.covered_ha).toBeCloseTo(0.25, 3)
    expect(totals.candidates).toBe(rows.length)
    expect(totals.total_m3).toBeNull()
    expect(totals.missing_volume).toBe(rows.length)
    expect(standTable(rows, totals.covered_ha).reduce((n, g) => n + g.n, 0)).toBe(rows.length)
    const reviews = {
      [rows[0].tree.properties.id]: { status: 'excluded' as const, species: '', dbh_cm: null, note: 'possible roof' },
    }
    const updated = inventoryRows(data, 'foresttools-base', rules, reviews, polygon)
    expect(summarizeInventory(updated, data, polygon, rules).candidates).toBe(rows.length - 1)
    const exported = inventoryExport(data, updated, rules, polygon)
    expect(exported.metadata.definitions.census).toBe(false)
    expect(exported.features[0].properties.review.note).toBe('possible roof')
  })
  it('retains run-scoped review provenance and one-to-one method matches', () => {
    const rows = inventoryRows(data, 'foresttools-base', DEFAULT_RULES, {}, null)
    const match = matchInventories(rows, rows)
    expect(match.matches).toHaveLength(rows.length)
    expect(new Set(match.matches.map((m) => m.b)).size).toBe(rows.length)
    expect(match.mean_distance).toBe(0)
    const reviews = {
      [rows[0].tree.properties.id]: { status: 'accepted' as const, species: 'SX', dbh_cm: 37.1, note: 'field value' },
    }
    expect(parseReviews(reviewManifest(data, reviews), data)).toEqual(reviews)
    expect(() => parseReviews({ ...reviewManifest(data, reviews), schema_version: 2 }, data)).toThrow(/version/)
    expect(() => parseReviews({ ...reviewManifest(data, reviews), run_id: 'another' }, data)).toThrow(/different/)
  })
})
