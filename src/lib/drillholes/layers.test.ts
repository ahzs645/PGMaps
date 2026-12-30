import { describe, expect, it } from 'vitest'
import type { Fault } from './faults'
import type { PlacedHole } from './geometry'
import {
  cutOf,
  isLayerBorneOut,
  layerHoles,
  layerModel,
  rockDepth,
  solidOf,
  usualLayerReach,
  type LayerModel,
} from './layers'
import type { Interval, Site } from './sites'
import { barrierIndex, valueAt, type Barrier } from './spread'

const COVER = 0
const SEDIMENT = 2
const site = (id: string, more: Partial<Site> = {}) =>
  ({ id, name: id, underground: false, azimuth: null, dip: -90, ...more }) as Site

/** A made-up upright hole from its layers: how deep each goes, its group and its name. */
function hole(id: string, east: number, south: number, up: number, beds: [number, number, string][]): PlacedHole {
  let from = 0
  const log = beds.map(([to, group, unit]): Interval => {
    const interval = { from, to, group, unit }
    from = to
    return interval
  })
  return { site: site(id), top: [east, up, south], direction: [0, -1, 0], length: from, log, assays: [] }
}
/** Holes 100 m apart, five by two, on ground that falls to the east over beds that rise that way. */
const sheet = (
  change: (east: number, beds: [number, number, string][]) => [number, number, string][] = (_, beds) => beds,
) =>
  Array.from({ length: 10 }, (_, index) => {
    const east = (index % 5) * 100
    const cover = 4 + (index % 3)
    return hole(
      `H${index}`,
      east,
      index < 5 ? 0 : 100,
      100 - east / 20,
      change(east, [
        [cover, COVER, 'Overburden'],
        [20, SEDIMENT, 'Shale'],
        [30, SEDIMENT, 'Coal A'],
        [50, SEDIMENT, 'Sandstone'],
      ]),
    )
  })
const at = ({ columns, east, south, step }: LayerModel, levels: Float32Array, x: number, y: number) =>
  levels[Math.round((y - south) / step) * columns + Math.round((x - east) / step)]
const layer = (model: LayerModel, name: string) => model.layers.find((each) => each.name === name)!

describe('where rock starts', () => {
  const row = (from: number, to: number, group: number): Interval => ({ from, to, group, unit: 'x' })
  const UNSORTED = 1
  it('is where the loose ground ends', () => {
    expect(rockDepth([row(0, 6, COVER), row(6, 20, SEDIMENT)])).toBe(6)
    expect(rockDepth([row(0, 6, COVER), row(9, 20, SEDIMENT)])).toBe(6)
  })
  it('is not above loose ground, across a gap or a row nobody could sort', () => {
    expect(
      rockDepth([
        row(0, 1, COVER),
        row(2, 28, COVER),
        row(28, 30, UNSORTED),
        row(30, 60, COVER),
        row(60, 70, SEDIMENT),
      ]),
    ).toBe(60)
    expect(rockDepth([row(0, 1, COVER), row(1, 3, UNSORTED), row(3, 9, COVER)])).toBeNull()
  })
  it('is not moved by loose ground named below rock', () => {
    expect(rockDepth([row(0, 6, COVER), row(6, 20, SEDIMENT), row(20, 21, COVER)])).toBe(6)
  })
  it('is not known where the log ends in loose ground, or has none', () => {
    expect(rockDepth([row(0, 6, COVER)])).toBeNull()
    expect(rockDepth([row(0, 6, SEDIMENT)])).toBeNull()
  })
})

describe('readings carried between holes', () => {
  const readings = [
    { x: 0, y: 0, value: 10 },
    { x: 30, y: 0, value: 40 },
  ]
  it('weighs by the inverse square of the distance', () => {
    expect(valueAt(readings, 10, 0)).toBeCloseTo((10 / 100 + 40 / 400) / (1 / 100 + 1 / 400))
    expect(valueAt(readings, 0, 0)).toBe(10)
  })
  it('says nothing out of reach, or with too few readings', () => {
    expect(valueAt(readings, 200, 0, { reach: 50 })).toBeNaN()
    expect(valueAt(readings, 10, 0, { reach: 15, least: 2 })).toBeNaN()
  })
  it('does not carry a reading across a barrier', () => {
    const isCut = barrierIndex([[20, -50, 20, 50]])
    expect(valueAt(readings, 10, 0, { isCut })).toBe(10)
    expect(valueAt(readings, 25, 0, { isCut })).toBe(40)
    expect(barrierIndex([])).toBeNull()
  })
  it('finds the same crossings in boxes as one by one', () => {
    let seed = 7
    const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const some = () => [next() * 900, next() * 700, next() * 900, next() * 700] as const
    const barriers: Barrier[] = Array.from({ length: 60 }, some)
    const turn = (a: number, b: number, c: number, d: number, x: number, y: number) =>
      (c - a) * (y - b) - (d - b) * (x - a) > 0
    const isCut = barrierIndex(barriers)!
    for (let trial = 0; trial < 500; trial++) {
      const [a, b, c, d] = some()
      const plain = barriers.some(
        ([e, f, g, h]) =>
          turn(e, f, g, h, a, b) !== turn(e, f, g, h, c, d) && turn(a, b, c, d, e, f) !== turn(a, b, c, d, g, h),
      )
      expect(isCut(a, b, c, d)).toBe(plain)
    }
  })
})

describe('layers between holes', () => {
  it('puts beds in the order the logs have them, under the loose ground', () => {
    const { layers } = layerModel(layerHoles(sheet()), 250)
    expect(layers.map(({ name }) => name)).toEqual(['Loose ground', 'Shale', 'Coal A', 'Sandstone'])
  })
  it('passes through each hole, and leaves no gap between beds that touch', () => {
    const model = layerModel(layerHoles(sheet()), 250)
    const coal = layer(model, 'Coal A')
    expect(at(model, coal.top, 200, 0)).toBeCloseTo(70, 0)
    expect(at(model, coal.base, 200, 0)).toBeCloseTo(60, 0)
    const sand = layer(model, 'Sandstone')
    coal.base.forEach((base, node) => {
      if (!Number.isNaN(base) && !Number.isNaN(sand.top[node])) expect(base).toBeCloseTo(sand.top[node], 3)
    })
  })
  it('never lets a layer rise through the one above it', () => {
    const model = layerModel(layerHoles(sheet()), 250)
    for (let node = 0; node < model.columns * model.rows; node++) {
      const levels = model.layers.flatMap(({ top, base }) => [top[node], base[node]]).filter((up) => !Number.isNaN(up))
      levels.forEach((up, index) => index && expect(up).toBeLessThanOrEqual(levels[index - 1] + 1e-3))
    }
  })
  it('leaves out names that come again down the hole', () => {
    const holes = sheet((_, beds) => [...beds, [60, SEDIMENT, 'Shale'], [70, SEDIMENT, 'Sandstone']])
    expect(layerModel(layerHoles(holes), 250).layers.map(({ name }) => name)).toEqual(['Loose ground', 'Coal A'])
  })
  it('leaves out a name that few of the holes have', () => {
    const many = [0, 1, 2, 3].flatMap((copy) =>
      sheet().map(({ top, ...rest }, index) => ({
        ...rest,
        site: site(`${copy}-${index}`),
        top: [top[0], top[1], top[2] + copy * 200] as const,
        log: copy || index > 2 ? rest.log : [...rest.log, { from: 50, to: 60, group: SEDIMENT, unit: 'Rare' }],
      })),
    )
    expect(layerModel(layerHoles(many), 250).layers.map(({ name }) => name)).not.toContain('Rare')
  })
  it('takes a hole that stopped short as a limit', () => {
    const deeper = sheet((east, beds) => (east === 200 ? [beds[0], [45, SEDIMENT, 'Shale']] : beds))
    const model = layerModel(layerHoles(deeper), 250)
    expect(at(model, layer(model, 'Coal A').top, 200, 50)).toBeLessThan(65)
    const loose = sheet((east, beds) => (east === 200 ? [[25, COVER, 'Overburden']] : beds))
    const covered = layerModel(layerHoles(loose), 250)
    expect(at(covered, covered.layers[0].base, 200, 0)).toBeLessThan(67)
  })
  it('thins out where holes pass through without a bed', () => {
    const gone = sheet((east, beds) => (east >= 300 ? [beds[0], beds[1], [50, SEDIMENT, 'Sandstone']] : beds))
    const model = layerModel(layerHoles(gone), 250)
    const coal = layer(model, 'Coal A')
    expect(at(model, coal.top, 400, 50)).toBeNaN()
    expect(at(model, coal.top, 100, 50)).not.toBeNaN()
  })
  it('steps beds at a fault, and lays loose ground over it', () => {
    const thrown = sheet((east, beds) =>
      east >= 300 ? beds.map(([to, ...rest], index) => [index ? to + 40 : to, ...rest]) : beds,
    )
    const holes = layerHoles(thrown)
    const upright: Fault = { name: '', kind: '', slope: null, pieces: [{ at: [250, -500, 250, 500], up: 95 }] }
    const smooth = layerModel(holes, 250)
    const stepped = layerModel(holes, 250, [upright])
    const drop = (model: LayerModel, name: string) => {
      const { top } = layer(model, name)
      return at(model, top, 235, 50) - at(model, top, 265, 50)
    }
    expect(drop(stepped, 'Coal A')).toBeGreaterThan(35)
    expect(drop(smooth, 'Coal A')).toBeLessThan(25)
    expect(stepped.layers[0].base).toEqual(smooth.layers[0].base)
  })
  it('names the beds in the loose ground too, down to rock', () => {
    const holes = Array.from({ length: 6 }, (_, index) =>
      hole(`G${index}`, index * 40, (index % 2) * 40, 50, [
        [3, COVER, 'Sand'],
        [8 + index, COVER, 'Gravel'],
        [30, 1, 'Bedrock'],
      ]),
    )
    const model = layerModel(layerHoles(holes), 100)
    const gravel = layer(model, 'Gravel')
    expect(at(model, gravel.top, 80, 0)).toBeCloseTo(47, 0)
    expect(at(model, gravel.base, 80, 0)).toBeCloseTo(40, 0)
  })
  it('stays between the holes', () => {
    const holes = [0, 1, 2, 3].map((index) =>
      hole(`L${index}`, index * 100, index * 100, 50, [
        [5, COVER, 'Till'],
        [30, 1, 'Rock'],
      ]),
    )
    const model = layerModel(layerHoles(holes), 250)
    const [{ top }] = model.layers
    expect(at(model, top, 150, 150)).toBeCloseTo(50, 0)
    expect(at(model, top, 250, 50)).toBeNaN()
    expect(model.east).toBeCloseTo(-25)
  })
  it('follows the ground where that is known', () => {
    const model = layerModel(layerHoles(sheet()), 250, [], () => 500)
    expect(at(model, model.layers[0].top, 200, 50)).toBe(500)
    expect(at(model, model.layers[0].base, 200, 0)).toBeCloseTo(494, 0)
  })
  it('says nothing of where rock starts without a log from the surface', () => {
    const [first] = sheet()
    const from = (log: Interval[]) => layerHoles([{ ...first, log }])[0]
    expect(from([{ from: 12, to: 20, group: SEDIMENT, unit: 'Shale' }]).rock).toBeNull()
    expect(from([{ from: 0, to: 20, group: COVER, unit: 'Till' }])).toMatchObject({ rock: null, shortOfRock: true })
    expect(from([{ from: 0, to: 20, group: SEDIMENT, unit: 'Shale' }]).rock).toEqual(first.top)
  })
  it('checks by hiding a hole with any on the same pad', () => {
    const holes = sheet()
    const twin = { ...holes[0], site: site('twin'), top: [1, 100, 0] as const }
    const { check } = layerModel(layerHoles([...holes, twin]), 250).layers[0]
    expect(check).toMatchObject({ holes: 11, tested: 11 })
    expect(check.miss).toBeGreaterThan(0)
    expect(isLayerBorneOut({ tested: 4, miss: 0, flatMiss: 9 })).toBe(false)
    expect(isLayerBorneOut({ tested: 9, miss: 5, flatMiss: 4 })).toBe(false)
    expect(isLayerBorneOut({ tested: 9, miss: 3, flatMiss: 4 })).toBe(true)
    expect(isLayerBorneOut({ tested: 9, miss: 0, flatMiss: 0 })).toBe(true)
  })
  it('picks a reach that joins the holes', () => {
    expect(usualLayerReach(layerHoles(sheet()))).toBe(250)
  })
  it('has nothing to draw from no logs', () => {
    expect(layerHoles([{ ...sheet()[0], log: [] }])).toEqual([])
    expect(layerModel([], 100).layers).toEqual([])
  })
})

describe('drawing the layers', () => {
  const model = layerModel(layerHoles(sheet()), 250)
  it('closes each body: every edge of a face is shared by one other', () => {
    const { positions, indices } = solidOf(model, layer(model, 'Coal A'))
    const place = (index: number) => [0, 1, 2].map((axis) => positions[index * 3 + axis].toFixed(3)).join()
    const edges = new Map<string, number>()
    for (let face = 0; face < indices.length; face += 3)
      for (const [a, b] of [
        [0, 1],
        [1, 2],
        [2, 0],
      ]) {
        const [from, to] = [place(indices[face + a]), place(indices[face + b])]
        if (from !== to) edges.set(`${from} ${to}`, (edges.get(`${from} ${to}`) ?? 0) + 1)
      }
    for (const [edge, times] of edges) {
      const [from, to] = edge.split(' ')
      expect(edges.get(`${to} ${from}`)).toBe(times)
    }
  })
  it('cuts a slice through the beds at their depth', () => {
    const slice = { bearing: 90, offset: 0, width: 20, through: [200, 0, 0] as const }
    const { positions } = cutOf(model, layer(model, 'Coal A'), slice)
    const near = Array.from({ length: positions.length / 3 }, (_, index) =>
      positions.subarray(index * 3, index * 3 + 3),
    )
      .filter(([east, up]) => Math.abs(east - 200) < 6 && up > 65)
      .map(([, up]) => up)
    expect(near.length).toBeGreaterThan(0)
    near.forEach((up) => expect(up).toBeCloseTo(70, -1))
    for (let index = 2; index < positions.length; index += 3) expect(positions[index]).toBeCloseTo(0)
  })
})
