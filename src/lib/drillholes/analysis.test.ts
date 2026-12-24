import { describe, expect, it } from 'vitest'
import { checkHole } from './checks'
import { compositeHoles, estimateAt, gradeModel, holdOut } from './estimate'
import {
  depthsInSlice,
  neighbours,
  offsetRange,
  pickHole,
  placeHoles,
  pointAt,
  sliceThrough,
  type Point,
  type Slice,
} from './geometry'
import { classLabels, formatGrade, gradeClass, samplesOf, scaleOf } from './grades'
import { bestIntervals, overlaps, uncovered, withoutOverlaps } from './intervals'
import { METALS, type HoleData, type Site } from './sites'

const GOLD = METALS.findIndex(({ column }) => column === 'Au')
const COPPER = METALS.findIndex(({ column }) => column === 'Cu')

/** Consecutive samples from the surface: `[length, value]`. */
const run = (...rows: [number, number][]) => {
  let at = 0
  return rows.map(([length, value]) => ({ from: at, to: (at += length), value }))
}
const site = (change: Partial<Site> = {}): Site => ({
  id: 'h1',
  view: 'holes',
  name: 'DH-1',
  property: 'Example',
  lon: -123,
  lat: 54,
  year: 1990,
  length: 100,
  report: '33',
  hasLog: true,
  hasAssay: true,
  azimuth: 90,
  dip: -60,
  elevation: 700,
  underground: false,
  localAzimuth: false,
  bends: false,
  files: 0,
  ...change,
})
const rock = (from: number, to: number) => ({ from, to, group: 3, unit: 'Tuff' })
const empty: HoleData = { log: [], assays: [] }

const place = (...changes: Partial<Site>[]) =>
  placeHoles(changes.map((change, index) => ({ ...empty, site: site({ id: `h${index}`, ...change }) })))

describe('depth intervals', () => {
  it('finds what is covered twice and what is not covered', () => {
    const spans = [rock(0, 10), rock(8, 20), rock(25, 30)]
    expect(overlaps(spans)).toEqual([{ from: 8, to: 10 }])
    expect(uncovered(spans, 40)).toEqual([
      { from: 20, to: 25 },
      { from: 30, to: 40 },
    ])
    expect(overlaps([rock(0, 3.05), rock(3.04, 6)])).toEqual([])
  })

  it('counts a depth once where samples overlap, by the shorter sample', () => {
    const flat = withoutOverlaps([
      { from: 0, to: 10, value: 1 },
      { from: 4, to: 6, value: 9 },
    ])
    expect(flat).toEqual([
      { from: 0, to: 4, value: 1 },
      { from: 4, to: 6, value: 9 },
      { from: 6, to: 10, value: 1 },
    ])
    expect(
      withoutOverlaps([
        { from: 0, to: 2, value: 1 },
        { from: 0, to: 2, value: 3 },
      ]),
    ).toEqual([{ from: 0, to: 2, value: 2 }])
  })
})

describe('best intervals', () => {
  it('weights the average by length and puts the most metal first', () => {
    const [first, second] = bestIntervals(run([1, 2], [3, 1], [10, 0], [2, 1.5]), 1)
    expect(first).toEqual({ from: 0, to: 4, grade: 1.25, highest: 2, peak: 0.5 })
    expect(second).toMatchObject({ from: 14, to: 16, grade: 1.5 })
  })

  it('joins across at most 3 m of low rock, and only while the whole holds the cut-off', () => {
    expect(bestIntervals(run([2, 3], [3, 0], [2, 3]), 1)).toEqual([
      { from: 0, to: 7, grade: 12 / 7, highest: 3, peak: 1 },
    ])
    expect(bestIntervals(run([2, 3], [3.5, 0], [2, 3]), 1)).toHaveLength(2)
    expect(bestIntervals(run([2, 1], [3, 0], [2, 1]), 1)).toHaveLength(2)
  })

  it('never ends an interval in low rock', () => {
    expect(bestIntervals(run([1, 0.2], [2, 9], [2, 0.2]), 1)).toEqual([
      { from: 1, to: 3, grade: 9, highest: 9, peak: 2 },
    ])
  })

  it('does not join across a depth that was not assayed', () => {
    const samples = [
      { from: 0, to: 2, value: 5 },
      { from: 3, to: 5, value: 5 },
    ]
    expect(bestIntervals(samples, 1)).toHaveLength(2)
  })

  it('does not count overlapping samples twice', () => {
    const samples = [
      { from: 0, to: 4, value: 2 },
      { from: 0, to: 4, value: 2 },
    ]
    expect(bestIntervals(samples, 1)).toEqual([{ from: 0, to: 4, grade: 2, highest: 2, peak: 2 }])
  })

  it('finds nothing below the cut-off, and leaves out samples not assayed for the metal', () => {
    expect(bestIntervals(run([5, 0.9]), 1)).toEqual([])
    const values = (gold: number | null) => [gold, null, 5, null, null, null]
    const assays = [
      { from: 0, to: 1, values: values(null) },
      { from: 1, to: 2, values: values(0) },
    ]
    expect(samplesOf(assays, GOLD)).toEqual([{ from: 1, to: 2, value: 0 }])
  })
})

describe('grades', () => {
  it('says not detected, keeps small grades, and uses percent for base metals only', () => {
    expect(formatGrade(GOLD, 0)).toBe('Not detected')
    expect(formatGrade(GOLD, 0.0043)).toBe('0.0043 ppm')
    expect(formatGrade(COPPER, 12_340)).toBe('1.23%')
    expect(formatGrade(GOLD, 2340)).toBe('2,340 ppm')
  })

  it.each(METALS.map(({ label }, metal) => [label, metal] as const))('classes %s in rising steps', (_, metal) => {
    const { breaks, cutoffs, usual } = scaleOf(metal)
    expect(gradeClass(metal, 0)).toBe(0)
    expect(gradeClass(metal, breaks[0] / 2)).toBe(1)
    expect(breaks.map((least) => gradeClass(metal, least))).toEqual([2, 3, 4, 5])
    expect(classLabels(metal)).toHaveLength(5)
    expect(cutoffs).toContain(usual)
  })

  it('names a class that crosses from ppm to percent with both units', () => {
    expect(classLabels(COPPER)).toEqual([
      'Under 50 ppm',
      '50 to 200 ppm',
      '200 ppm to 0.1%',
      '0.1 to 0.5%',
      '0.5% or more',
    ])
  })
})

describe('checks on a hole', () => {
  const titles = (change: Partial<Site>, data: Partial<HoleData> = {}, others: Site[] = []) =>
    checkHole(site(change), { ...empty, ...data }, others).map(({ title }) => title)

  it('passes a hole with nothing wrong, including one assayed only in part', () => {
    const assays = [{ from: 40, to: 42, values: [1, null, null, null, null, null] }]
    expect(titles({}, { log: [rock(0, 50), rock(50, 100)], assays })).toEqual([])
  })

  it('reports overlaps, gaps and entries past the end, with where to look', () => {
    const log = [rock(0, 30), rock(20, 40), rock(60, 110)]
    const found = checkHole(site(), { log, assays: [] }, [])
    expect(found.map(({ title, depth }) => [title, depth])).toEqual([
      ['geology log past the end', 100],
      ['geology overlaps', 20],
      ['gaps in the geology', 40],
    ])
    expect(found[1].text).toContain('10 m')
  })

  it('reports what the drawing assumed', () => {
    expect(titles({ length: null, azimuth: null, elevation: null })).toEqual([
      'no length',
      'no azimuth',
      'no elevation',
    ])
    expect(titles({ dip: null, azimuth: null })).toEqual(['no direction'])
    expect(titles({ localAzimuth: true, bends: true })).toEqual(['local compass direction', 'drawn straight'])
  })

  it('accepts a hole pointing up from underground, and questions one from the surface', () => {
    expect(titles({ dip: 30 })).toEqual(['does not point down'])
    expect(titles({ dip: 30, underground: true })).toEqual(['starts underground'])
  })

  it('names a hole filed twice, not one fanned from the same collar', () => {
    const twin = site({ id: 'h2', name: 'DDH 1', report: '40' })
    expect(titles({}, {}, [site(), twin])).toEqual(['possible duplicate'])
    expect(titles({}, {}, [site(), { ...twin, dip: -45 }])).toEqual([])
  })
})

describe('holes underground', () => {
  const close = (point: Point, to: Point) => point.forEach((value, axis) => expect(value).toBeCloseTo(to[axis], 6))
  const eastWest: Slice = { bearing: 90, offset: 0, width: 20, through: [0, 0, 0] }

  it('draws a dip below horizontal down, and azimuths clockwise from north', () => {
    const [east, north] = place({ azimuth: 90, dip: -60 }, { azimuth: 0, dip: -30 })
    close(pointAt(east, 100), [50, -100 * Math.sin(Math.PI / 3), 0])
    close(pointAt(north, 100), [0, -50, -100 * Math.cos(Math.PI / 6)])
  })

  it('puts a hole with no elevation level with the others', () => {
    const [known, unknown] = place({ elevation: 700 }, { elevation: null })
    expect(unknown.top[1]).toBe(known.top[1])
  })

  it('shows only the part of a hole inside the slice', () => {
    const [along, crossing] = place({ azimuth: 90, dip: -45 }, { azimuth: 180, dip: 0 })
    expect(depthsInSlice(eastWest, along)).toEqual([0, 100])
    const shown = depthsInSlice(eastWest, crossing)!
    expect(shown[0]).toBe(0)
    expect(shown[1]).toBeCloseTo(10, 6)
    expect(depthsInSlice({ ...eastWest, offset: 50 }, along)).toBeNull()
  })

  it('keeps a hole that crosses the slice with both ends outside it', () => {
    const [hole] = place({ azimuth: 180, dip: 0 })
    const shown = depthsInSlice({ ...eastWest, offset: 50 }, hole)!
    expect(shown[0]).toBeCloseTo(40, 6)
    expect(shown[1]).toBeCloseTo(60, 6)
  })

  it('moves a slice across its bearing, to the right facing along it', () => {
    const [hole] = place({ azimuth: 180, dip: 0 })
    expect(offsetRange(eastWest, [hole])).toEqual([0, 100])
  })

  it('starts a slice along the hole, and west to east for a steep one', () => {
    const [slanted, steep] = place({ azimuth: 276, dip: -49 }, { azimuth: 30, dip: -90 })
    expect(sliceThrough(slanted, 50).bearing).toBe(96)
    expect(depthsInSlice(sliceThrough(slanted, 1), slanted)).toEqual([0, 100])
    expect(sliceThrough(steep, 50).bearing).toBe(90)
  })

  it('leaves a hole kilometres away out of the opening view', () => {
    const holes = place({}, { lon: -123.0005 }, { lon: -123.001 }, { lat: 54.1 })
    expect(neighbours(holes, 'h0').map((hole) => hole.site.id)).toEqual(['h0', 'h1', 'h2'])
  })

  describe('a press', () => {
    // Looking north from 200 m south at two vertical holes, the second 40 m behind the first.
    const holes = place({ dip: -90, lat: 54 }, { dip: -90, lat: 54 + 40 / 111_320 })
    const front = holes[0].top[2]
    const eye: Point = [0, -30, front + 200]
    const press = (slice: Slice | null, ray: Point = [0, 0, -1]) => pickHole(eye, ray, holes, slice, 0.02, () => 1)

    it('takes the nearer hole and its depth', () => {
      expect(press(null)).toMatchObject({ hole: holes[0], depth: 30 })
    })

    it('ignores a hole the slice hides', () => {
      const slice: Slice = { bearing: 90, offset: 0, width: 10, through: holes[1].top }
      expect(press(slice)!.hole).toBe(holes[1])
    })

    it('forgives a near miss and nothing further', () => {
      const aim = (angle: number): Point => [Math.sin(angle), 0, -Math.cos(angle)]
      expect(press(null, aim(0.02))).not.toBeNull()
      expect(press(null, aim(0.1))).toBeNull()
      expect(press(null, [0, 0, 1])).toBeNull()
    })
  })
})

describe('the estimate between holes', () => {
  const assays = (...grades: number[]) =>
    grades.map((grade, index) => ({
      from: index * 2,
      to: index * 2 + 2,
      values: [grade, null, null, null, null, null],
    }))
  // Two vertical holes 20 m apart, and one kilometres away.
  const far = 20 / 111_320
  const pair = (left: number[], right: number[]) => {
    const [a, b] = place({ dip: -90, lat: 54, length: 10 }, { dip: -90, lat: 54 + far, length: 10 })
    return [
      { ...a, assays: assays(...left), length: 10 },
      { ...b, assays: assays(...right), length: 10 },
    ]
  }
  const steady = [1, 1, 1, 1, 1]

  it('averages to equal lengths, leaving gaps empty and counting not detected as 0', () => {
    const [hole] = pair([1, 0, 1, 1, 1], steady)
    hole.assays = [
      { from: 0, to: 1, values: [4, null, null, null, null, null] },
      { from: 1, to: 2, values: [0, null, null, null, null, null] },
      { from: 6, to: 6.5, values: [9, null, null, null, null, null] },
    ]
    expect([...compositeHoles([hole], 0)[0].values]).toEqual([2, NaN, NaN, NaN, NaN])
  })

  it('uses a repeated hole once', () => {
    const [a, b] = pair(steady, steady)
    expect(compositeHoles([a, a, b], 0)).toHaveLength(2)
  })

  it('gives the common grade between two holes, half of it when one has none, and nothing out of reach', () => {
    const even = compositeHoles(pair(steady, steady), 0)
    const middle = [0, -5, (even[0].top[2] + even[1].top[2]) / 2] as const
    expect(estimateAt(even, ...middle, 15)).toBeCloseTo(1)
    expect(estimateAt(even, ...middle, 9)).toBeNaN()
    expect(estimateAt(even, ...middle, 15, 0)).toBeNaN()
    expect(estimateAt(compositeHoles(pair(steady, [0, 0, 0, 0, 0]), 0), ...middle, 15)).toBeCloseTo(0.5)
  })

  it('fills every cell in reach of both holes, and none above the ground', () => {
    const holes = compositeHoles(pair(steady, steady), 0)
    const { cell, cells } = gradeModel(holes, 25)
    const points = Array.from({ length: cells.length / 4 }, (_, index) => cells.slice(index * 4, index * 4 + 3))
    expect(Math.max(...points.map(([, up]) => up))).toBeLessThan(0)
    let missed = 0
    let all = 0
    for (let east = -30; east < 30; east++)
      for (let up = -40; up < 0; up++)
        for (let south = -40; south < 40; south++) {
          const at = [(east + 0.5) * cell, (up + 0.5) * cell, (south + 0.5) * cell] as const
          if (Number.isNaN(estimateAt(holes, ...at, 25))) continue
          all++
          if (
            at[0] === (0 + 0.5) * cell &&
            !points.some((p) => p.every((part, axis) => Math.abs(part - at[axis]) < 0.01))
          )
            missed++
        }
    expect(missed).toBe(0)
    expect(points).toHaveLength(all)
  })

  it('checks itself on holes it was not told about', () => {
    const three = place({ dip: -90, lat: 54 }, { dip: -90, lat: 54 + far / 2 }, { dip: -90, lat: 54 + far })
    const grades = [steady, [1, 1, 1, 1, 0], steady]
    const holes = compositeHoles(
      three.map((hole, index) => ({ ...hole, assays: assays(...grades[index]), length: 10 })),
      0,
    )
    // The middle hole's last length is empty, and the two rich holes beside it say otherwise.
    expect(holdOut(holes, 25, [0.6])).toEqual([{ compared: 15, measured: 14, estimated: 15, both: 14 }])
    expect(holdOut(holes.slice(0, 2), 25, [0.6])[0].compared).toBe(0)
  })
})
