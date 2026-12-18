import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, it, expect } from 'vitest'
import { examples, exampleShape, unpack, area, rectangle, frame, type Surface } from './grid'
import { runInventory, defaults } from './inventory'
import type { Forest } from './model'
import { terrain, profile, watershed } from './terrain'
import { archive } from './reports'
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
      () => {
        const s = unpack(read(site.value)),
          shape = exampleShape(site)
        const { cells, stands, property } = runInventory(s, shape, model, defaults)
        const trees = cells.flatMap((c) => c.trees)
        const logs = trees.flatMap((t) => t.cut?.logs ?? [])
        const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
        // Independent Python replay with the same centimetre grids (scipy and scikit-image).
        expect(trees.length).toBe({ quesnel: 1821, thompson: 3842, omineca: 4658 }[site.value])
        expect(property).toBeTruthy()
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
it('uses signed grades, 20 m stations and the upstream contributing cells only', () => {
  const s = block(),
    t = terrain(s)!
  const i = 60 * 120 + 20
  expect(t.flow[i]).toBe(100)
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
