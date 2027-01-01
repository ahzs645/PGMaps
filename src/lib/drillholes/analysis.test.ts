import { describe, expect, it } from 'vitest'
import { checkHole, directionOf, elevationFactor, footingOf, isDoubtful, type Footing } from './checks'
import { fitView, panView, showDepth, zoomView } from './depthView'
import { chanceAt, compositeHoles, gradeModel, holdOut, isBorneOut, strideOf, type GradeModel } from './estimate'
import {
  crossSection,
  depthsInSlice,
  frameOf,
  neighbours,
  offsetRange,
  pickHole,
  placeHoles,
  stretched,
  pointAt,
  sliceThrough,
  type Point,
  type Slice,
} from './geometry'
import { classLabels, formatGrade, gradeClass, samplesOf, scaleOf } from './grades'
import { groundToRead, heightReader, surfaceOf } from './ground'
import { bestIntervals, overlaps, uncovered, usefulCutoffs, withGrades, withoutOverlaps } from './intervals'
import { gradeBetween, gradeField, sectionOf, shellOf, type GradeField } from './shells'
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

  it('centres a transverse section on a mark in true metres, including at the collar', () => {
    const [hole] = place({ azimuth: 276, dip: -49 })
    expect(crossSection(hole, 20)).toMatchObject({ bearing: 6, through: pointAt(hole, 50), width: 20 })
    expect(crossSection(hole, 20, 0).through).toEqual(hole.top)
    const [from, to] = depthsInSlice(crossSection(hole, 10, 25), stretched(hole, 3))!
    expect((from + to) / 2).toBeCloseTo(25 * stretched(hole, 3).perMetre)
  })

  it('gives a parallel view the same picking tolerance near and far', () => {
    const [hole] = place({ dip: -90 })
    const pick = (distance: number, x: number) =>
      pickHole([x, -10, distance], [0, 0, -1], [{ ...hole, top: [0, 0, 0] }], null, 0.01, () => 0, 100)
    for (const distance of [20, 2000]) {
      expect(pick(distance, 0.9)?.depth).toBeCloseTo(10)
      expect(pick(distance, 1.1)).toBeNull()
    }
  })

  it('leaves a hole kilometres away out of the opening view', () => {
    const holes = place({}, { lon: -123.0005 }, { lon: -123.001 }, { lat: 54.1 })
    expect(neighbours(holes, 'h0').map((hole) => hole.site.id)).toEqual(['h0', 'h1', 'h2'])
  })

  it('stretches heights only, and still finds each depth', () => {
    const [hole] = place({ azimuth: 90, dip: -45, length: 100 })
    const tall = stretched(hole, 3)
    const [east, up] = pointAt(hole, 40)
    const drawn = pointAt(tall, 40 * tall.perMetre)
    expect(drawn[0]).toBeCloseTo(east)
    expect(drawn[1]).toBeCloseTo(up * 3)
    expect(Math.hypot(...tall.direction)).toBeCloseTo(1)
    expect(stretched(hole, 1).perMetre).toBeCloseTo(1)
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

  it('is sure where every sample agrees, even between a rich hole and a poor one, and says nothing out of reach', () => {
    const even = compositeHoles(pair(steady, steady), 0)
    const middle = [0, -5, (even[0].top[2] + even[1].top[2]) / 2] as const
    expect(chanceAt(even, middle, 15, [0.5, 2])).toEqual([1, 0])
    expect(chanceAt(even, middle, 9, [0.5])).toBeNull()
    const uneven = compositeHoles(pair([5, 6, 7, 8, 9], [0, 1, 2, 3, 4]), 0)
    const [half] = chanceAt(uneven, middle, 15, [4.5])!
    expect(Math.abs(half - 0.5)).toBeLessThan(0.1)
    const nearRich = [0, -5, uneven[0].top[2]] as const
    const [low, high] = chanceAt(uneven, nearRich, 25, [2.5, 6.5])!
    expect(low).toBeGreaterThan(high)
    expect(chanceAt(uneven, nearRich, 25, [4.5])![0]).toBeGreaterThan(0.6)
  })

  it('fills every cell in reach of both holes, and none above the ground', () => {
    const holes = compositeHoles(pair(steady, steady), 0)
    const model = gradeModel(holes, 25, [0.5])
    const { cell, cells } = model
    const stride = strideOf(model)
    const points = Array.from({ length: cells.length / stride }, (_, index) =>
      cells.slice(index * stride, index * stride + 3),
    )
    expect(Math.max(...points.map(([, up]) => up))).toBeLessThan(0)
    let missed = 0
    let all = 0
    for (let east = -30; east < 30; east++)
      for (let up = -40; up < 0; up++)
        for (let south = -40; south < 40; south++) {
          const at = [(east + 0.5) * cell, (up + 0.5) * cell, (south + 0.5) * cell] as const
          if (!chanceAt(holes, at, 25, [0.5])) continue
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
    expect(holdOut(holes, 25, [0.6])).toEqual([
      { available: 15, testedHoles: 3, likelyHoles: 3, compared: 15, measured: 14, estimated: 15, both: 14 },
    ])
    expect(holdOut(holes.slice(0, 2), 25, [0.6])[0].compared).toBe(0)
  })

  it('fits ranks and thresholds without seeing the hidden grades', () => {
    // Only the middle hole can be checked. Its neighbours and the five predictions must stay the same.
    const [left, right] = pair([0, 0, 0, 0, 1], steady)
    const check = (grade: number) => {
      const middle = { ...left, top: [0, 0, 0] as Point, assays: assays(...steady.map(() => grade)) }
      const holes = compositeHoles([{ ...left, top: [-10, 0, 0] }, middle, { ...right, top: [10, 0, 0] }], 0)
      return holdOut(holes, 15, [0.5])[0]
    }
    expect(check(0)).toMatchObject({ available: 15, compared: 5, estimated: 5, both: 0, testedHoles: 1 })
    expect(check(5)).toMatchObject({ available: 15, compared: 5, estimated: 5, both: 5, testedHoles: 1 })
  })

  it('counts only holes with enough assay coverage, even when a duplicate comes first', () => {
    const [a, b] = pair(steady, steady)
    const short = { ...a, assays: [{ ...a.assays[0], to: 0.5 }] }
    expect(compositeHoles([short, b], 0)).toHaveLength(1)
    expect(compositeHoles([short, a, b], 0)).toEqual(compositeHoles([a, b], 0))
  })

  it('includes samples exactly at the search radius', () => {
    const [a, b] = pair(steady, steady)
    const holes = compositeHoles(
      [
        { ...a, top: [-10, 0, 0] },
        { ...b, top: [10, 0, 0] },
      ],
      0,
    )
    expect(chanceAt(holes, [0, -1, 0], 10, [0.5])).toEqual([1])
    expect(chanceAt(holes, [0, -1, 0], 9.99, [0.5])).toBeNull()
  })

  it('requires repeated likely calls across holes as well as at least half right', () => {
    const check = { available: 70, testedHoles: 3, likelyHoles: 2, compared: 60, measured: 30, estimated: 20, both: 10 }
    expect(isBorneOut({ ...check, likelyHoles: 1 })).toBe(false)
    expect(isBorneOut({ ...check, estimated: 2, both: 2 })).toBe(false)
    expect(isBorneOut(check)).toBe(true)
    expect(isBorneOut({ ...check, both: 9 })).toBe(false)
    expect(isBorneOut({ ...check, compared: 49 })).toBe(false)
    expect(isBorneOut({ ...check, estimated: 0, both: 0 })).toBe(false)
  })
})

describe('cut-offs for one hole', () => {
  it('offers only those a sample reaches and that change the answer', () => {
    const samples = run([5, 600], [5, 100], [5, 2500])
    // 1,000 and 2,000 both leave the last sample alone, and none reaches 5,000.
    expect(usefulCutoffs(samples, [500, 1000, 2000, 5000])).toEqual([500, 1000])
    expect(usefulCutoffs(run([5, 68]), [500, 1000])).toEqual([])
  })
})

describe('rock and grade together', () => {
  it('cuts the rock where the samples change and keeps assays with no rock', () => {
    const log = [rock(0, 10)]
    const samples = [
      { from: 4, to: 6, value: 1 },
      { from: 9, to: 12, value: 2 },
    ]
    expect(withGrades(log, samples).map(({ from, to, span, value }) => [from, to, !!span, value])).toEqual([
      [0, 4, true, null],
      [4, 6, true, 1],
      [6, 9, true, null],
      [9, 10, true, 2],
      [10, 12, false, 2],
    ])
  })
})

describe('what is known of a direction', () => {
  it('calls it recorded only when nothing was assumed or left out', () => {
    expect(directionOf(site()).sure).toBe(true)
    expect(directionOf(site({ azimuth: null, dip: -90 })).sure).toBe(true)
    for (const change of [{ dip: null }, { azimuth: null }, { localAzimuth: true }, { bends: true }])
      expect(directionOf(site(change)).sure).toBe(false)
  })
})

describe('the depth a log shows', () => {
  it('opens on the readings when the rest of the hole is empty', () => {
    expect(fitView(189, 15).span).toBeCloseTo(15.6, 6)
    expect(fitView(100, 95)).toEqual({ top: 0, span: 100 })
    expect(fitView(3, 1).span).toBe(3)
  })

  it('zooms about a depth, never past the hole or closer than 5 m', () => {
    const near = zoomView({ top: 0, span: 100 }, 0.5, 40, 100)
    expect(near).toEqual({ top: 20, span: 50 })
    expect(zoomView(near, 0.001, 40, 100).span).toBe(5)
    expect(zoomView(near, 100, 40, 100)).toEqual({ top: 0, span: 100 })
  })

  it('stops at both ends and moves to a depth out of view', () => {
    const view = { top: 20, span: 50 }
    expect(panView(view, -99, 100).top).toBe(0)
    expect(panView(view, 99, 100).top).toBe(50)
    expect(showDepth(view, 30, 100)).toBe(view)
    expect(showDepth(view, 80, 100)).toEqual({ top: 35, span: 50 })
    expect(showDepth(view, 10, 100)).toEqual({ top: 5, span: 50 })
  })
})

describe('the ground', () => {
  const sites = [site({ elevation: 710 }), site({ id: 'h2', elevation: 712 }), site({ id: 'h3', elevation: null })]
  const flat = () => 700
  const footing = (change: { shift?: number; factor?: number; sameOver?: number; aboveGround?: number }): Footing => ({
    shift: 0,
    factor: 1,
    sameOver: null,
    ...change,
    aboveGround: () => change.aboveGround ?? 0,
  })

  it('is moved to meet the recorded elevations, and holds up a hole with none', () => {
    expect(frameOf(sites, flat)).toMatchObject({ level: 712, shift: 12 })
    const placed = placeHoles(
      sites.map((each) => ({ ...empty, site: each })),
      flat,
    )
    expect(placed.map(({ top }) => top[1])).toEqual([-2, 0, 0])
  })

  it('warns of a recorded elevation far from it, but not for a hole that starts underground', () => {
    const titles = (change: Partial<Site>, aboveGround: number) =>
      checkHole(site(change), empty, [], footing({ aboveGround })).map(({ title }) => title)
    expect(titles({}, 45)).toContain('off the ground')
    expect(titles({}, 12)).not.toContain('off the ground')
    expect(titles({ underground: true }, -200)).not.toContain('off the ground')
  })

  it('says when a whole report misses it, and when its elevations were in the wrong unit', () => {
    const titles = (shift: number, factor: number) =>
      checkHole(site(), empty, [], footing({ shift, factor })).map(({ title }) => title)
    expect(titles(-60, 1)).toContain('report off the ground')
    expect(titles(-12, 1)).toEqual([])
    expect(titles(3, 3.28084)).toContain('elevation in the wrong unit')
  })

  it('can hold up every hole from the surface instead, and leaves the records as they are', () => {
    const uneven = [
      site({ elevation: 300 }),
      site({ id: 'h2', elevation: 310, lat: 55 }),
      site({ id: 'h3', elevation: 290, lat: 55.5, underground: true }),
    ]
    const groundAt = (_: number, lat: number) => (lat >= 55 ? 1100 : 1000)
    const drawn = (onGround: boolean) =>
      placeHoles(
        uneven.map((each) => ({ ...empty, site: each })),
        groundAt,
        onGround,
      )
    const heights = (onGround: boolean) => drawn(onGround).map(({ top }) => top[1])
    expect(heights(false)).toEqual([0, 10, -10])
    const [low, high, below] = heights(true)
    expect(high - low).toBe(100)
    expect(below).toBe(-10)
    expect(drawn(true).map((hole) => hole.site.elevation)).toEqual([300, 310, 290])
    // Out of the map's reach a hole keeps its own.
    const unknown = placeHoles(
      uneven.map((each) => ({ ...empty, site: each })),
      () => null,
      true,
    )
    expect(unknown.map(({ top }) => top[1])).toEqual([0, 10, -10])
  })

  it('warns of one elevation for every hole where the ground is not level', () => {
    const three = (elevations: number[]) =>
      elevations.map((elevation, index) => site({ id: `h${index}`, elevation, lat: 54 + index / 100 }))
    const slope = (_: number, lat: number) => 700 + (lat - 54) * 2500
    const found = (sites: Site[], groundAt: typeof slope, onGround = false) =>
      checkHole(sites[0], empty, [], footingOf(sites, groundAt), onGround)
    const same = three([725, 725, 725])
    expect(found(same, slope).map(({ title }) => title)).toEqual(['same elevation throughout'])
    expect(found(same, slope)[0].text).not.toContain('instead')
    expect(found(same, slope, true)[0].text).toContain('instead')
    expect(found(same, () => 725)).toEqual([])
    expect(found(same.slice(0, 2), slope)).toEqual([])
    expect(found(three([700, 725, 750]), slope)).toEqual([])
  })

  it('is offered in place of the elevations only where they are in doubt and it would move a hole', () => {
    expect(isDoubtful(footing({ aboveGround: 40 }), sites)).toBe(true)
    expect(isDoubtful(footing({ aboveGround: 20 }), sites)).toBe(false)
    expect(isDoubtful(footing({ aboveGround: 20, shift: -60 }), sites)).toBe(true)
    expect(isDoubtful(footing({ aboveGround: 1, shift: -60 }), sites)).toBe(false)
  })

  it('finds elevations that were metres and were converted from feet, only when every hole agrees', () => {
    const at = (...elevations: number[]) => elevations.map((elevation) => site({ elevation }))
    const high = () => 1200
    expect(elevationFactor(at(365, 368, 362), high)).toBeCloseTo(3.28084)
    expect(elevationFactor(at(365, 368), high)).toBe(1)
    expect(elevationFactor(at(365, 368, 1190), high)).toBe(1)
    expect(elevationFactor(at(1195, 1201, 1210), high)).toBe(1)
  })

  it('is read between its cells, and is unknown past its edge or beside a hole in the map', () => {
    const window = {
      width: 3,
      height: 3,
      bounds: [-123.03, 53.97, -122.97, 54.03] as const,
      elevations: Float32Array.from([0, 10, 20, 0, 10, 20, 0, 10, NaN]),
    }
    const heightAt = heightReader(window)
    expect(heightAt(-123, 54.005)).toBeCloseTo(10, 4)
    expect(heightAt(-122.99, 54.005)).toBeCloseTo(15, 4)
    expect(heightAt(-122.99, 53.99)).toBeNull()
    expect(heightAt(-121, 54)).toBeNull()
    const surface = surfaceOf(window, { longitude: -123, latitude: 54, level: 5, shift: 2 })
    expect(surface.up[1]).toBe(7)
    expect(surface.east[1]).toBeCloseTo(0, 3)
    expect(surface.south[0]).toBeLessThan(0)
  })

  it('is read round the middle of the holes, no wider than a few kilometres', () => {
    const wanted = groundToRead([site(), site(), site({ lat: 56 })])!
    expect(wanted.center).toEqual([-123, 54])
    expect(wanted.radius).toBe(4000)
    expect(groundToRead([])).toBeNull()
  })
})

describe('an estimate drawn smooth', () => {
  const cell = 2
  /** Cells of four numbers: a place and one value, which here need not be a chance. */
  const fieldOf = (cells: readonly number[], groundAt?: (east: number, south: number) => number): GradeField => {
    const model: GradeModel = { cell, cells: Float32Array.from(cells), cutoffs: [0] }
    return gradeField(model, 0, groundAt)
  }
  /** A ball of high grade, 9 m across the middle, in a box of lower. */
  const ball = (() => {
    const cells: number[] = []
    for (let i = -8; i < 8; i++)
      for (let j = -8; j < 8; j++)
        for (let k = -8; k < 8; k++) {
          const at = [i, j, k].map((step) => (step + 0.5) * cell)
          cells.push(...at, Math.max(0, 10 - Math.hypot(...at)))
        }
    return fieldOf(cells)
  })()
  const corners = ({ positions }: { positions: Float32Array }) =>
    Array.from({ length: positions.length / 3 }, (_, index) => positions.slice(index * 3, index * 3 + 3))

  it('closes one surface round the grade asked for, facing out', () => {
    const shell = shellOf(ball, 4)
    // The grade is 4 at 6 m from the middle.
    for (const at of corners(shell)) expect(Math.abs(Math.hypot(...at) - 6)).toBeLessThan(cell / 2)
    const sides = new Map<string, number>()
    let volume = 0
    const all = corners(shell)
    for (let at = 0; at < shell.indices.length; at += 3) {
      const [a, b, c] = [0, 1, 2].map((side) => shell.indices[at + side])
      for (const [from, to] of [
        [a, b],
        [b, c],
        [c, a],
      ])
        sides.set(`${from} ${to}`, (sides.get(`${from} ${to}`) ?? 0) + 1)
      const [p, q, r] = [all[a], all[b], all[c]]
      volume +=
        (p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0])) /
        6
    }
    for (const [side, times] of sides) expect([times, sides.get(side.split(' ').reverse().join(' '))]).toEqual([1, 1])
    expect(volume / ((4 / 3) * Math.PI * 6 ** 3)).toBeCloseTo(1, 0)
  })

  it('stops half a cell past the last one with an estimate, and is empty above every grade', () => {
    const one = fieldOf([1, 1, 1, 5])
    for (const at of corners(shellOf(one, 3))) for (const part of at) expect(Math.abs(part - 1)).toBeLessThanOrEqual(1)
    expect(shellOf(one, 6).indices).toHaveLength(0)
    expect(gradeBetween(one, 1, 1, 1)).toBe(5)
    expect(gradeBetween(one, 3, 1, 1)).toBeNaN()
  })

  it('does not fill empty space to join cells with only a corner in common', () => {
    const isolated = fieldOf([1, 1, 1, 1, 3, 3, 3, 1])
    // Each supported cell has six exposed faces, each face two triangles.
    expect(shellOf(isolated, 0.5).indices).toHaveLength(2 * 6 * 2 * 3)
  })

  it('has no pinholes in a layer thinner than the cells and at a slant to them', () => {
    const cells: number[] = []
    for (let i = -9; i < 9; i++)
      for (let j = -9; j < 9; j++)
        for (let k = -9; k < 9; k++) {
          const at = [i + 0.5, j + 0.5, k + 0.5]
          if (Math.hypot(...at) > 7) continue
          const away = Math.abs(at[0] * 0.42 + at[1] * 0.66 + at[2] * 0.62)
          cells.push(...at.map((part) => part * cell), away < 0.7 ? 4 : 1)
        }
    const shell = shellOf(fieldOf(cells), 3)
    // One closed surface with no hole through it: corners - lines + triangles is 2.
    expect(shell.positions.length / 3 - shell.indices.length / 2 + shell.indices.length / 3).toBe(2)
    for (const at of corners(shell)) expect(Math.abs(at[0] * 0.42 + at[1] * 0.66 + at[2] * 0.62)).toBeLessThan(3 * cell)
  })

  it('stays under the ground', () => {
    const under = fieldOf([1, 1, 1, 4, 1, 3, 1, 4, 3, 3, 1, 4], (east) => (east < 2 ? 2 : NaN))
    // Where the ground is not known nothing is left out.
    expect(under.cells).toEqual([
      [0, 0, 0, 4],
      [1, 1, 0, 4],
    ])
  })

  it('is cut where the slice is', () => {
    const slice: Slice = { bearing: 0, offset: 0, width: 50, through: [0, 0, 0] }
    const cut = sectionOf(ball, slice, 2)!
    const at = (share: number) => cut.chances[Math.floor(cut.rows / 2) * cut.columns + Math.floor(cut.columns * share)]
    expect(cut.origin[0]).toBeCloseTo(0)
    expect(at(0)).toBeLessThan(2)
    expect(at(0.5)).toBeGreaterThan(8)
    expect(sectionOf(ball, { ...slice, offset: 40 }, 2)).toBeNull()
  })

  it('fades a cut out at the edge of the estimate, and stops it at the ground', () => {
    const cells: number[] = []
    for (let i = -5; i < 5; i++)
      for (let j = -5; j < 5; j++) for (let k = -5; k < 5; k++) cells.push(...[i, j, k].map((at) => at * 2 + 1), 1)
    const slice: Slice = { bearing: 0, offset: 0, width: 50, through: [0, 0, 0] }
    const across = (cut: NonNullable<ReturnType<typeof sectionOf>>) => {
      const row = Math.floor(cut.rows / 2) * cut.columns
      return [...cut.cover.slice(row, row + cut.columns)]
    }
    const covers = across(sectionOf(fieldOf(cells), slice, 0.5)!)
    expect(covers[0]).toBeLessThan(0.25)
    expect(covers[Math.floor(covers.length / 2)]).toBe(1)
    expect(covers.some((cover) => cover > 0.2 && cover < 0.8)).toBe(true)
    const buried = sectionOf(
      fieldOf(cells, () => 0),
      slice,
      0.5,
    )!
    buried.cover.forEach((cover, at) => {
      const up = buried.origin[1] + ((Math.floor(at / buried.columns) + 0.5) / buried.rows) * buried.height
      if (up > 0) expect(cover).toBe(0)
    })
  })
})
