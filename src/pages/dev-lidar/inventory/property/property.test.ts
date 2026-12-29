import { stemCounts } from '../stems/assessment'
import { EMPTY_REVIEW } from '../types'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, it, expect } from 'vitest'
import { examples, exampleShape, unpack, area, inside, rectangle, frame, type Surface } from './grid'
import { runInventory, defaults, withStemEvidence } from './inventory'
import type { Forest } from './model'
import { terrain, profile, watershed, pixel } from './terrain'
import { drainageNetwork, pathSample } from './drainage'
import { archive, stockTotals, treeRow, cellRow, standRows } from './reports'
import { cellStock, treeMass, peakMass, donorStock } from './biomass'
import { headroom, recover, availableSearch } from './recovery'
import { panels, themes } from './themes'
import { lessons, lessonUrl, workshopPath } from './lessons'
import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { unzipSync, strFromU8 } from 'fflate'

function read(name: string) {
  return JSON.parse(
    gunzipSync(readFileSync('src/pages/dev-lidar/inventory/property/inputs/' + name + '.gz')).toString(),
  )
}
const model: Forest = read('forest')
describe('BC property workflow', () => {
  for (const site of examples)
    it(
      site.label,
      async () => {
        const s = unpack(read(site.value)),
          shape = exampleShape(site)
        s.echoes = read(site.value + '-returns')
        const data = runInventory(s, shape, model, defaults)
        const { cells, stands, property } = data
        const trees = cells.flatMap((c) => c.trees)
        const stats = stemCounts(trees.map((t) => t.stem))
        expect([stats.paired, stats.before, stats.after, stats.changed]).toEqual(
          {
            quesnel: [1806, 843, 310, 533],
            thompson: [3835, 1605, 330, 1275],
            omineca: [4647, 2943, 920, 2023],
          }[site.value],
        )
        expect(
          trees.every(
            (t) => t.stem.fit === null && t.stem.lean === null && t.stem.bc === (t.extrapolated ? null : t.dbh),
          ),
        ).toBe(true)
        const first = trees[0]
        const observed = withStemEvidence(data, {
          [first.key]: { ...EMPTY_REVIEW, dbh_cm: 32, damage: true, target: true },
        })
        const matched = observed.cells.flatMap((c) => c.trees).find((t) => t.key === first.key)!
        expect(treeRow(matched)).toMatchObject({
          alternative_dbh_cm: 32,
          inspection: 'Field concern and target',
          'DBH cm': first.dbh,
        })
        expect(matched.cut).toBe(first.cut)
        expect(matched.mass).toBe(first.mass)
        expect(observed.property).toBe(data.property)
        expect(themes.stemDelta.tree!(first)).toBeTruthy()
        expect(themes.stemInspection.tree!(matched)).not.toBe(themes.stemInspection.tree!(first))
        const extra = data.review.fine!
        expect(extra.length).toBe({ quesnel: 1025, thompson: 924, omineca: 934 }[site.value])
        expect(new Set(extra.map((d) => d.key)).size).toBe(extra.length)
        for (const c of cells) {
          const assigned = extra.filter((p) => p.cell === c.id)
          expect(assigned.length).toBeLessThanOrEqual(Math.floor(headroom(c)))
          expect(
            assigned.every(
              (p) => p.support >= 5 && p.above === 0 && p.h > 10 && c.shape.some((piece) => inside(piece, ...p.xy)),
            ),
          ).toBe(true)
        }
        const points = trees.map((t) => t.xy)
        for (const d of extra) {
          expect(points.some(([x, y]) => (x - d.xy[0]) ** 2 + (y - d.xy[1]) ** 2 < 4)).toBe(false)
          points.push(d.xy)
        }
        if (site.value === 'quesnel') {
          const result = unzipSync(
            new Uint8Array(await archive(data, profile(s, null, [], 6), [], 'lower').arrayBuffer()),
          )
          const list = JSON.parse(strFromU8(result['review.geojson']))
          expect(list.features).toHaveLength(382)
          expect(list.features[0].properties.evidence).toBe('Lower layer')
          expect(JSON.parse(strFromU8(result['treetops.geojson'])).features).toHaveLength(1821)
          const zero = recover({ ...s, estimated: true }, cells, [])
          expect(zero).toEqual({})
          expect(availableSearch({ shoulders: [] })).toBe('shoulders')
        }
        const logs = trees.flatMap((t) => t.cut?.logs ?? [])
        const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
        // Independent Python replay with the same centimetre grids (scipy and scikit-image).
        expect(trees.length).toBe({ quesnel: 1821, thompson: 3842, omineca: 4658 }[site.value])
        expect(property).toBeTruthy()
        const o = stockTotals(cells)
        expect(o.scored).toBe(trees.length)
        expect(o.hybrid!.carbon).toBeCloseTo({ quesnel: 477.69, thompson: 583.82, omineca: 473.08 }[site.value], 2)
        expect(o.mapped!.carbon).toBeCloseTo({ quesnel: 247.73, thompson: 269.07, omineca: 263.72 }[site.value], 2)
        expect(o.hybrid!.carbon).toBeCloseTo(o.hybrid!.biomass * defaults.carbon, 8)
        expect(o.mapped!.carbon).toBeCloseTo(sum(trees.map((t) => Number(treeRow(t)['Tree carbon kg C']))) / 1000, 7)
        expect(sum(standRows(data).map((r) => Number(r['Hybrid carbon t C'])))).toBeCloseTo(o.hybrid!.carbon, 7)
        expect(sum(cells.map((c) => Number(cellRow(c)['Hybrid biomass t'])))).toBeCloseTo(o.hybrid!.biomass, 7)
        expect(o.covered).toBeLessThanOrEqual(property!.values.stems + 1e-6)
        expect(themes.dotCarbon.radius!(trees[0])).toBeGreaterThan(0)
        expect(sum(cells.map((c) => c.total))).toBeCloseTo(9, 6)
        expect(sum(stands.map((g) => area(g.shape) / 1e4))).toBeCloseTo(
          sum(cells.filter((c) => c.ha).map((c) => c.total)),
          6,
        )
        expect(new Set(trees.map((t) => t.key)).size).toBe(trees.length)
        expect(sum(stands.map((g) => g.summary.values.volume))).toBeCloseTo(property!.values.volume, 5)
        expect(sum(property!.classes.map((c) => c.count))).toBeCloseTo(property!.values.merchantable, 5)
        expect(sum(property!.cohorts.map((c) => c.count))).toBeCloseTo(property!.values.merchantable, 5)
        expect(sum(logs.map((l) => l.m3))).toBeCloseTo(sum(trees.map((t) => t.cut?.paid ?? 0)), 5)
        expect(sum(trees.map((t) => t.cut?.merchantableM3 ?? 0))).toBeCloseTo(
          sum(trees.map((t) => (t.cut ? t.cut.paid + t.cut.trim + t.cut.residual : 0))),
          4,
        )
      },
      30000,
    )
})
const x = 1213962,
  y = 892019
function block(): Surface {
  const z = new Float32Array(120 * 120)
  return {
    canopy: z,
    ground: z.slice().map((_, i) => i % 120),
    x: x - 60,
    y: y + 60,
    width: 120,
    height: 120,
    estimated: false,
    stands: [],
    sources: [],
  }
}
const shape = rectangle(x - 20, y - 20, x + 20, y + 20)
it('keeps holes, multipart and disconnected patches in a single square separate', () => {
  const s = block()
  s.canopy.fill(15)
  const a = rectangle(x - 1, y + 2, x + 2, y + 9),
    b = rectangle(x + 3, y + 2, x + 9, y + 9)
  b[0].push(rectangle(x + 4, y + 4, x + 6, y + 6)[0][0].reverse())
  const result = runInventory(s, [...a, ...b], model, { ...defaults, squares: true })
  expect(result.cells.reduce((n, c) => n + c.total, 0)).toBeCloseTo(0.0059, 7)
  expect(result.stands).toHaveLength(2)
  expect(result.stands.reduce((n, g) => n + area(g.shape), 0)).toBeCloseTo(59, 6)
})
it('distinguishes missing, open and ambiguous satellite cells without assigning trees', () => {
  const s = block()
  expect(runInventory(s, shape, model, defaults).property).toBeNull()
  s.estimated = true
  expect(runInventory(s, shape, model, defaults).cells.every((c) => c.support === 'uncertain')).toBe(true)
  s.canopy.fill(NaN)
  expect(() => runInventory(s, shape, model, defaults)).toThrow(/No valid/)
  expect(() => frame(rectangle(x, y, x + 3000, y + 3000))).toThrow(/smaller/)
})
it('clips missing pixels and exports the analysed area and a repeatable schedule', async () => {
  const s = block()
  s.canopy.fill(22)
  for (let i = 0; i < s.canopy.length; i++) if (i % 120 < 60) s.canopy[i] = NaN
  const data = runInventory(s, shape, model, { ...defaults, squares: true })
  expect(data.cells.reduce((n, c) => n + c.observed, 0)).toBeCloseTo(0.08, 6)
  expect(data.cells.some((c) => c.support === 'missing' && !c.summary)).toBe(true)
  const zip = unzipSync(new Uint8Array(await archive(data, profile(s, null, [], 4), []).arrayBuffer()))
  expect(JSON.parse(strFromU8(zip['cells.geojson'])).features).toHaveLength(data.cells.length)
  expect(JSON.parse(strFromU8(zip['run.json'])).settings).toEqual(data.settings)
})
it.each([50, 100])('draws every Omineca flow link once and keeps isolated pits at %i m²', (minimum) => {
  const s = unpack(read('omineca'))
  const t = terrain(s)!
  const { lines, points } = drainageNetwork(s, t, minimum)
  const index = ([lon, lat]: number[]) => pixel(s, lngLatToAlbers(lon, lat))
  const cells = new Set<number>(),
    links: number[] = [],
    expected: number[] = []
  let visible = 0
  t.flow.forEach((area, i) => {
    if (area < minimum) return
    visible++
    if (t.next[i] >= 0) expected.push(i)
  })
  for (const { geometry } of lines.features) {
    if (geometry.type !== 'MultiLineString') throw Error('Expected paths')
    for (const path of geometry.coordinates) {
      const indices = path.map(index)
      for (const i of indices) cells.add(i)
      expect(indices.slice(0, -1).map((i) => t.next[i])).toEqual(indices.slice(1))
      links.push(...indices.slice(0, -1))
    }
  }
  expect(links.sort((a, b) => a - b)).toEqual(expected)
  expect(cells.size).toBeLessThan(visible)
  for (const { geometry } of points.features) {
    if (geometry.type !== 'MultiPoint') throw Error('Expected pits')
    for (const i of geometry.coordinates.map(index)) {
      expect(t.next[i]).toBe(-1)
      expect(t.flow[i]).toBeGreaterThanOrEqual(minimum)
      expect(cells.has(i)).toBe(false)
      cells.add(i)
    }
  }
  expect(cells.size).toBe(visible)
})

it('samples a nearby visible stroke but preserves precise or distant terrain clicks', () => {
  const s = block(),
    t = terrain(s)!
  const point = albersToLngLat(s.x + 21.5, s.y - 60.5)
  const projection = (scale: number) => (p: [number, number]) => {
    const [x, y] = lngLatToAlbers(...p)
    return { x: x * scale, y: y * scale }
  }
  const near = pathSample(s, t, 100, point, projection(1))
  expect(t.flow[pixel(s, lngLatToAlbers(...near))]).toBe(100)
  expect(pathSample(s, t, 100, point, projection(5))).toBe(point)
  expect(pathSample(s, t, 50, point, projection(1))).toBe(point)
})

it('uses signed grades, 20 m stations and the upstream contributing cells only', () => {
  const s = block(),
    t = terrain(s)!
  const i = 60 * 120 + 20
  expect(t.flow[i]).toBe(100)
  expect(t.peakFlow).toBe(t.flow.reduce((max, area) => Math.max(max, area), 0))
  expect(watershed(t, i).reduce((a, b) => a + b, 0)).toBe(t.flow[i])
  const line = profile(
    s,
    t,
    [
      [x, y],
      [x - 35, y],
    ],
    6,
  )
  expect(line.rows.map((r) => r.station)).toEqual([0, 20, 35])
  expect(line.rows[1].grade).toBe(-100)
  expect(
    profile(
      s,
      t,
      [
        [x - 35, y],
        [x, y],
      ],
      6,
    ).rows[1].grade,
  ).toBe(100)
  expect(line.nominalHa).toBeCloseTo(0.021)
})
it('matches whole-kg NFI examples and weights each donor before averaging', () => {
  const a = treeMass('PL', 25, 20, 0.47)!
  const b = treeMass('SW', 25, 20, 0.47)!
  expect([a.wood, a.bark, a.branches, a.foliage].map(Math.round)).toEqual([189, 16, 20, 10])
  expect(b.biomass).toBeCloseTo(216, -1)
  expect(treeMass('KC', 20, 18, 0.47)).toBeNull()
  const f: Forest = {
    ...model,
    donors: [
      {
        ...model.donors[0],
        ha: 0.04,
        stems: [
          [20, 25, 'PL', 0],
          [20, 25, 'KC', 0],
        ],
      },
      { ...model.donors[1], ha: 0.08, stems: [[20, 25, 'SW', 1]] },
    ],
  }
  const c = cellStock(donorStock(f, 0.47), new Float64Array([0.5, 0.5]), 0.02)
  expect(c.covered).toBeCloseTo(0.375)
  expect(c.hybrid!.biomass).toBeCloseTo((a.biomass * 0.25 + b.biomass * 0.125) / 1000, 8)
  expect(peakMass(c.mix, 25, 20, 0.47)!.carbon).toBeCloseTo((2 * a.carbon + b.carbon) / 3, 8)
  expect(peakMass({}, 25, 20, 0.47)).toBeNull()
})
it('keeps both stocks with no VRI, changes only carbon with the fraction and leaves unscored cells blank', async () => {
  const s = block()
  s.canopy.fill(14)
  s.canopy[58 * 120 + 58] = 23
  const data = runInventory(s, shape, model, { ...defaults, squares: true, carbon: 0 })
  const other = runInventory(s, shape, model, { ...defaults, squares: true, carbon: 0.5 })
  const o = stockTotals(data.cells)
  const n = stockTotals(other.cells)
  expect(o.vriC).toBeNull()
  expect(o.mapped!.carbon).toBe(0)
  expect(o.hybrid!.carbon).toBe(0)
  expect(n.mapped!.carbon).toBeCloseTo(o.mapped!.biomass * 0.5, 8)
  expect(n.hybrid!.carbon).toBeCloseTo(o.hybrid!.biomass * 0.5, 8)
  const z = unzipSync(new Uint8Array(await archive(other, profile(s, null, [], 4), []).arrayBuffer()))
  const rows = JSON.parse(strFromU8(z['treetops.geojson'])).features
  expect(rows).toHaveLength(n.scored)
  expect(rows[0].properties['Tree carbon kg C']).toBeGreaterThan(0)
  expect(JSON.parse(strFromU8(z['property.geojson'])).properties['Hybrid carbon t C']).toBeCloseTo(n.hybrid!.carbon)
  s.canopy.fill(0)
  const open = stockTotals(runInventory(s, shape, model, defaults).cells)
  expect(open.hybrid).toBeNull()
  expect(open.mapped).toBeNull()
})
it('samples the workshop route inside each BC terrain tile', () => {
  for (const site of examples) {
    const s = unpack(read(site.value))
    const path = workshopPath(site).map((p) => lngLatToAlbers(...p))
    const result = profile(s, terrain(s), path, 6)
    expect(result.distance).toBeCloseTo(Math.hypot(100, 90) + Math.hypot(123, 68), 2)
    expect(result.rows.every((r) => r.elevation != null)).toBe(true)
  }
})

it('routes every workshop example to an available view and indexes the complete PDF', () => {
  const ids = lessons.map((l) => l.id)
  expect(new Set(ids).size).toBe(21)
  for (const { id, group, mode, trial } of lessons) {
    for (const k of group ? panels[group].maps : [mode ?? 'net']) expect(themes[k]).toBeDefined()
    expect(Object.keys(trial).filter((k) => k !== 'label')).toHaveLength(1)
    if (trial.mode) expect(themes[trial.mode]).toBeDefined()
    if (trial.group) expect(panels[trial.group]?.maps.length).toBeGreaterThan(1)
    if (trial.layer) expect(id).toBe('drone')
    if (trial.width) expect(id).toBe('profile')
    if (trial.settings)
      expect({ ...defaults, squares: id === 'inventory', ...trial.settings }).not.toEqual({
        ...defaults,
        squares: id === 'inventory',
      })
    for (const site of examples)
      expect(lessonUrl(id, site.value, true)).toBe(lessonUrl(id, site.value) + '&variant=test')
  }
  const slides = readFileSync('src/pages/dev-lidar/inventory/property/slides.tsv', 'utf8')
    .trim()
    .split('\n')
    .map((s) => s.split('\t'))
  expect(slides.map((s) => Number(s[0]))).toEqual(Array.from({ length: 66 }, (_, i) => i + 1))
  expect(slides.reduce((n, s) => n + s.length - 3, 0)).toBe(220)
  expect(slides.every((s) => s[2] === 'context' || ids.includes(s[2]))).toBe(true)
})
