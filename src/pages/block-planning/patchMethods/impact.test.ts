import { patchEvolution } from './evolution'
import { spatialReports } from './spatialReports'
import { presets } from './methods'
import { describe, expect, it } from 'vitest'
import { albersToLngLat } from '@/lib/geo/bcAlbers'
import { parsePlan, samplePlan } from '../plan'
import { scheduleProject } from '../planAnalysis'
import { compareMethods, type Trial } from './compare'
import { standard } from './methods'
import { groupSizes, nativeGrid, screenCanopy } from './canopy'
import { studyWindow } from './window'
import { setCanopyNote, setShapeGeometry } from '../edits'
import { archive } from '../archive'
import { publishedUnit } from '../observations'

function square(x: number, width = 500, height = 500): GeoJSON.Polygon {
  return {
    type: 'Polygon',
    coordinates: [
      [
        [x, 0],
        [x + width, 0],
        [x + width, height],
        [x, height],
        [x, 0],
      ].map(([a, b]) => albersToLngLat(1200000 + a, 850000 + b)),
    ],
  }
}
function sample(): Trial {
  const plan = samplePlan()
  return {
    project: scheduleProject(plan, 'proposed'),
    kinds: { 'd:opening-a': 'harvest', 'd:opening-b': 'harvest' },
    year: 2026,
    reference: standard,
    trial: standard,
    impact: { id: 'b:block-1', edge: 60 },
  }
}
describe('Block impact', () => {
  it('distinguishes added ground, changed ground and artificial bridges', () => {
    const t = sample()
    const original = structuredClone(t)
    const { before, after, detail, added, changed, changes } = compareMethods(t)
    expect(before.number).toBe(2)
    expect(after.number).toBe(2)
    expect(added).toBeCloseTo(32.85, 2)
    expect(changed).toBeCloseTo(32.85, 2)
    expect(changes[0].properties).toMatchObject({ from: 0, band: 1, ids: ['d:opening-a'] })
    expect(detail!.links[0].edges[0].gap).toBeCloseTo(58.865, 3)
    expect(detail!.links[0].outlineHa).toBeCloseTo(68.94, 2)
    expect(detail!.links[0].youngHa).toBeCloseTo(65.7, 2)
    expect(after.totals).toEqual(compareMethods({ ...t, impact: undefined }).after.totals)
    expect(t).toEqual(original)
  })
  it('holds the other scheduled cut fixed and clips only original hectares', () => {
    const t = sample()
    const [a, b, c] = t.project.features
    a.geometry = square(0, 600)
    b.geometry = square(960, 600)
    b.properties.scenario = 'proposed'
    c.geometry = square(700, 160)
    t.project.countWithin = square(300, 800)
    const r = compareMethods(t)
    expect(r.before.total).toBeCloseTo(22)
    expect(r.added).toBeCloseTo(8)
    expect(r.changed).toBeCloseTo(22)
    expect(r.after.totals[1]).toBeCloseTo(30)
    expect(r.detail!.links[0].edges).toHaveLength(2)
    expect(r.changes.reduce((n, p) => n + p.properties.ha, 0)).toBeCloseTo(22)
    c.geometry = square(500, 200)
    const overlap = compareMethods(t)
    expect(overlap.added).toBeCloseTo(5)
    expect(overlap.detail!.shared).toContain(a.properties.id)
  })
  it.each([149, 150, 151])('applies the inclusive first gap at %i m', (gap) => {
    const t = sample()
    t.project.features[0].geometry = square(0)
    t.project.features[1].properties.year = 2011
    t.project.features[2].geometry = square(500 + gap)
    const r = compareMethods(t)
    expect(r.detail!.nearest!.gap).toBeCloseTo(gap)
    expect(r.detail!.links.length).toBe(gap > 150 ? 0 : 1)
    expect(r.changed).toBeCloseTo(gap > 150 ? 0 : 25)
  })
  it('keeps age 20, drops age 21, and ignores an uncut block', () => {
    const t = sample()
    const b = t.project.features[2]
    b.properties.year = 2006
    expect(compareMethods(t).added).toBeCloseTo(32.85, 2)
    b.properties.year = 2005
    expect(compareMethods(t)).toMatchObject({ added: 0, changed: 0, detail: null })
    t.project.features.pop()
    expect(compareMethods(t)).toMatchObject({ added: 0, changed: 0, detail: null })
  })
  it('keeps the edge experiment out of the patch figures', () => {
    const t = sample()
    const r = compareMethods(t)
    t.impact!.window = studyWindow(samplePlan().blocks[0].shapes, 500)
    const withWindow = compareMethods(t)
    expect(withWindow.ground!.after.ha).toBeLessThan(withWindow.ground!.before.ha)
    expect(withWindow.after.totals).toEqual(r.after.totals)
  })
})
describe('Independent canopy review', () => {
  it('preserves a non-aligned source origin across cropped GeoTIFF windows', () => {
    const data = Float32Array.from({ length: 11 * 10 }, (_, i) => i)
    const grid = nativeGrid(
      {
        corner: [103, 203],
        cell: [1, -1],
        width: 11,
        height: 10,
        epsg: 3005,
        nodata: 26,
        data,
        overview: 0,
        sources: [],
      },
      [102, 205],
    )
    expect(grid).toMatchObject({ x: 106, y: 201, width: 8, height: 8 })
    expect(grid.canopy[0]).toBe(25)
    expect(grid.canopy[1]).toBeNaN()
    expect(grid.canopy[63]).toBe(109)
  })
  it('keeps only complete 4 m cells and distinguishes mean from maximum', () => {
    const grid = { width: 20, height: 20, x: 1200000, y: 850020, canopy: new Float32Array(400) }
    grid.canopy[0] = 16
    grid.canopy[4] = NaN
    grid.canopy[16] = 12
    const input = { geometry: square(0, 20, 20), threshold: 10, inset: 0, aggregation: 'max' as const }
    expect(screenCanopy(input, grid)).toMatchObject({
      selected: 2,
      valid: 24,
      missing: 1,
      rawHa: 0.0032,
      sizes: [1, 1],
      bufferedHa: undefined,
    })
    expect(screenCanopy({ ...input, aggregation: 'mean' }, grid).selected).toBe(0)
    expect(screenCanopy({ ...input, inset: 4 }, grid).valid).toBe(9)
    grid.canopy[4] = 0
    expect(screenCanopy(input, grid).bufferedHa).toBeGreaterThan(0.0032)
    expect(
      groupSizes([
        [0, 0],
        [12, 0],
        [24, 0],
        [40, 0],
      ]),
    ).toEqual([3, 1])
  })
  it('round trips a note and flags it when a shape is redrawn', () => {
    const original = samplePlan()
    const plan = setCanopyNote(original, 'block-1', 'shape-1', 'Flight precedes harvest')
    expect(original.blocks[0].shapes[0].canopyNote).toBeUndefined()
    const parsed = parsePlan(JSON.parse(JSON.stringify(plan)))
    expect(parsed.blocks[0].shapes[0].canopyNote).toBe('Flight precedes harvest')
    expect(setShapeGeometry(parsed, 'block-1', 'shape-1', square(0)).blocks[0].shapes[0].canopyNote).toContain(
      'Earlier geometry',
    )
  })
})
it('pairs the 12 archived units with the Board and reproduces the under-50 pattern', () => {
  expect(archive).toHaveLength(12)
  expect(
    archive.filter((row) =>
      publishedUnit(row.district, row.ndu)!.observations.every((o) => row.shares[o.year][0] > o.shares[0]),
    ),
  ).toHaveLength(10)
})

describe('Annual comparisons', () => {
  it('reports the year a connection disappears between map periods and keeps inactive years distinct from zero', () => {
    const input = sample()
    const rows = patchEvolution({ ...input, id: 'b:block-1' })
    expect(rows).toHaveLength(51)
    const inYear = (year: number) => rows[year - 2026]
    expect(inYear(2031).changed).toBeCloseTo(32.85, 2)
    expect(inYear(2032)).toMatchObject({ entering: [], leaving: ['d:opening-a'], lost: ['d:opening-a'], changed: 0 })
    expect(inYear(2032).linked).toBeCloseTo(32.85, 2)
    expect(inYear(2047)).toMatchObject({ linked: null, added: 0, changed: 0, young: 0 })
    for (const year of [2026, 2031, 2032, 2042, 2047, 2076]) {
      const result = compareMethods({ ...input, year })
      expect(inYear(year).changed).toEqual(result.changed)
      expect(inYear(year).young).toEqual(result.after.total)
    }
    const plan = samplePlan()
    const reports = spatialReports(plan, {
      impact: true,
      block: plan.blocks[0],
      base: 0,
      options: presets,
      shown: { schedule: 'proposed', year: 2026 },
      annual: rows,
      reference: standard,
      edge: 60,
      answer: undefined,
      habitat: undefined,
    })
    expect(reports.map((r) => r.id)).toEqual(['patchEligibility', 'patchEvolution', 'patchCauses'])
    expect(reports[1].rows[6]).toMatchObject({ Year: 2032, Lost: 'Opening A', Leaving: 'Opening A', Changed: 0 })
    expect(reports[2].rows).toHaveLength(51 * 5)
    expect(spatialReports(plan)).toHaveLength(1)
  })
  it('respects user age windows and assigns clipped, overlapping fire and harvest ground once', () => {
    const t = sample()
    const [fire, cut, block] = t.project.features
    fire.geometry = square(0, 1200)
    cut.geometry = square(1000, 800)
    block.geometry = square(1800, 320)
    fire.properties.year = 2020
    cut.properties.year = 2025
    t.kinds[fire.properties.id] = 'fire'
    t.project.countWithin = square(500, 1500)
    const input = { ...t, id: 'b:block-1', reference: { ...standard, minAge: 2 } }
    const rows = patchEvolution(input)
    const r = rows[2]
    expect(rows[0].planned).toBe(0)
    expect(rows[1].entering).toEqual(['d:opening-b'])
    expect(r.entering).toEqual(['b:block-1'])
    expect(r.fire).toBeCloseTo(25)
    expect(r.harvest).toBeCloseTo(30)
    expect(r.overlap).toBeCloseTo(10)
    expect(r.planned).toBeCloseTo(10)
    expect(r.young).toBeCloseTo(75)
    for (const row of rows)
      expect(row.young).toBeCloseTo(row.fire + row.harvest + row.overlap + row.planned + row.other, 7)
    const harvestOnly = patchEvolution({ ...input, reference: { ...input.reference, inputs: 'harvest' } })
    expect(harvestOnly[2].young).toBeCloseTo(50)
    expect(harvestOnly.every((row) => !row.leaving.includes(fire.properties.id))).toBe(true)
  })
})

describe('Habitat and edge screen', () => {
  function island() {
    const t = sample()
    t.project.features = t.project.features.slice(2)
    const block = t.project.features[0]
    block.geometry = square(0)
    const reserve = square(200, 100, 100)
    reserve.coordinates[0] = [
      [200, 200],
      [300, 200],
      [300, 300],
      [200, 300],
      [200, 200],
    ].map(([x, y]) => albersToLngLat(1200000 + x, 850000 + y))
    const habitat = { name: 'reserve', areas: [reserve, reserve], protect: true }
    t.impact = { id: 'b:block-1', edge: 20, window: [1199900, 849900, 1200600, 850600], habitat }
    return t
  }
  it('uses the polygon union, retains one island and measures its exposed boundary without changing the assessment', () => {
    const t = island()
    const result = compareMethods(t)
    expect(result.groundError).toBeUndefined()
    const g = result.ground!
    expect(g.studyHa).toBeCloseTo(1)
    expect(g.windowHa).toBeCloseTo(49)
    expect(g.before.ha).toBeCloseTo(1)
    expect(g.before.edgeM).toBe(0)
    expect(g.after.ha).toBeCloseTo(0.36)
    expect(g.after.edgeM).toBeCloseTo(400)
    expect(g.after.edgeHa).toBeCloseTo(0.64)
    expect(g.withinBlock).toBeCloseTo(1)
    expect(g.blockHa).toBeCloseTo(25)
    t.impact!.habitat!.protect = false
    const unprotected = compareMethods(t)
    expect(unprotected.after.totals).toEqual(result.after.totals)
    expect(unprotected.ground?.after.openingHa).toBeCloseTo(1)
    expect(unprotected.ground?.after.ha).toBe(0)
    t.impact!.habitat = undefined
    const whole = compareMethods(t)
    expect(whole.ground?.after.edgeM).toBeCloseTo(2000)
    expect(whole.ground?.after.openingHa).toBeCloseTo(25)
    expect(whole.ground?.after.ha).toBeLessThan(24)
  })
  it('respects overlapping earlier disturbances and withholds a measurement outside the study area', () => {
    const t = island()
    const reserve = t.impact!.habitat!.areas[0]
    const cut = structuredClone(t.project.features[0])
    cut.geometry = reserve
    cut.properties = { ...cut.properties, scenario: 'reference', id: 'd:past' }
    t.project.features.push(cut)
    const both = compareMethods(t)
    expect(both.ground?.after.ha).toBe(0)
    expect(both.ground?.before.ha).toBe(0)
    t.impact!.habitat!.areas = [square(1100)]
    const outside = compareMethods(t)
    expect(outside.ground).toBeUndefined()
    expect(outside.groundError).toContain('No mapped habitat')
    expect(outside.after.total).toEqual(both.after.total)
  })
})
