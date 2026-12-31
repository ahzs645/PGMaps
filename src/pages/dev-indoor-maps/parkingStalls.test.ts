import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Point } from '@/lib/mapSheet/drawOps'
import { readMarks } from './campusMarks'
import { hatchLines, mapToSite, readCampusSite, stallLines } from './campusSite'
import { lotAt, stallsOf } from './parkingStalls'
import { containsPoint } from './roomAreas'

const read = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
const site = readCampusSite(read('./campus-site.json'))
const lines = (count: number, [x, y]: Point = [0, 0], length = 6) =>
  Array.from({ length: count }, (_, i): Point[] => [
    [x + i * 2.7, y],
    [x + i * 2.7, y + length],
  ])

describe('the parking stalls', () => {
  it('are the spaces between the painted lines, from one end of a row to the other', () => {
    const stalls = stallsOf({ lines: lines(5), kerbs: [] })
    expect(stalls).toHaveLength(4)
    const steps = stalls.slice(1).map(([x], i) => Math.abs(x - stalls[i][0]))
    for (const step of steps) expect(step).toBeCloseTo(2.7)
  })

  it('count two rows nose to nose, but not the aisle, a line drawn twice or an island', () => {
    const row = lines(5)
    expect(stallsOf({ lines: [...row, ...lines(5, [0, 6.1])], kerbs: [] })).toHaveLength(8)
    expect(stallsOf({ lines: [...row, ...lines(3, [18, 0])], kerbs: [] })).toHaveLength(6)
    expect(stallsOf({ lines: [...row, ...lines(1, [2.9, 0])], kerbs: [] })).toHaveLength(4)
    const island: Point[] = [
      [0, 0],
      [2.7, 0],
      [2.7, 6],
      [0, 6],
    ]
    expect(stallsOf({ lines: row, kerbs: [island] })).toHaveLength(3)
    expect(stallsOf({ lines: row, kerbs: [], hatched: [island] })).toHaveLength(3)
    // Too narrow for a line of the row to be on each side of it.
    const narrow = island.map(([x, y]): Point => [x / 2.7, y])
    expect(stallsOf({ lines: row, kerbs: [], hatched: [narrow] })).toHaveLength(3)
  })

  it('stripe the ground where nobody parks, from side to side', () => {
    const [outline, ...stripes] = hatchLines([
      [0, 0],
      [6, 0],
      [6, 2],
      [0, 2],
    ])
    expect(outline).toHaveLength(5)
    expect(stripes.length).toBeGreaterThan(4)
    for (const [[ax, ay], [bx, by]] of stripes) {
      expect(Math.abs(bx - ax)).toBeCloseTo(Math.abs(by - ay))
      for (const [x, y] of [
        [ax, ay],
        [bx, by],
      ])
        expect(x > -0.01 && x < 6.01 && y > -0.01 && y < 2.01).toBe(true)
    }
  })

  it('count the ones along a kerb, between short ticks', () => {
    const ticks = [0, 6.5, 13].map((x): Point[] => [
      [x, 0],
      [x, 2.4],
    ])
    expect(stallsOf({ lines: ticks, kerbs: [] })).toHaveLength(2)
  })

  it('are counted for every lot, each found by its mark', () => {
    const marks = readMarks(read('./campus-marks.json')).filter(({ kind }) => kind === 'parking-lot')
    const counts = marks.map(({ at }) => {
      const lot = lotAt(site, at)!
      return [lot.id, stallsOf(lot).length]
    })
    // Counted one by one on a drawing of every lot.
    expect(Object.fromEntries(counts)).toEqual({
      A: 471,
      B: 414,
      C: 187,
      '03': 33,
      Lab: 9,
      Library: 10,
      Courtesy: 5,
      Residence: 154,
      // Two of each are accessible, with the striped ground between them.
      Residences: 8,
      Childcare: 6,
      South: 182,
      West: 86,
    })
    // These have no mark: the loop's are accessible stalls, which stay out of sight until they are asked for.
    const others = site.lots.filter(({ id }) => ['10', 'Plant', 'Neyoh'].includes(id))
    expect(others.map((lot) => [lot.id, stallsOf(lot).length])).toEqual([
      ['10', 3],
      ['Plant', 4],
      ['Neyoh', 2],
    ])
    expect(lotAt(site, site.origin)?.id).not.toBe('A')
  })

  const from = ([x, y]: Point, [ax, ay]: Point, [bx, by]: Point) => {
    const t = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)
    const on = Math.max(0, Math.min(1, t))
    return Math.hypot(ax + on * (bx - ax) - x, ay + on * (by - ay) - y)
  }
  const near = (at: Point, line: readonly Point[]) => Math.min(...line.slice(1).map((to, i) => from(at, line[i], to)))
  const long = (line: readonly Point[]) => line.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - line[i][0], y - line[i][1]), 0) // prettier-ignore
  const curbLines = (read('./campus-curbs.json').curbs as { kind: string; line: Point[] }[])
    .filter(({ kind }) => kind === 'raised')
    .map(({ line }) => line.map((at) => mapToSite(site, at)))

  it('have both halves of a double row on the line between them', () => {
    for (const { id, lines: all, unpainted } of site.lots) {
      const between = all.filter((line) => long(line) > 14)
      for (const line of all.filter((one, i) => one.length === 2 && long(one) <= 14 && !unpainted.includes(i)))
        for (const end of line)
          for (const spine of between) {
            const off = near(end, spine)
            if (off < 0.8) expect(off, `${id} ${end.join()}`).toBeLessThan(0.03)
          }
    }
  })

  it('have the short line of a stall along a kerb on its bar', () => {
    for (const { id, lines: all } of site.lots.filter((lot) => ['A', 'B', 'Courtesy', 'Neyoh'].includes(lot.id))) {
      const short = all.filter((line) => line.length === 2 && long(line) < 3.6)
      expect(short.length, id).toBeGreaterThan(4)
      for (const one of short) {
        const off = short
          .filter((other) => other !== one)
          .map((other) => Math.min(...one.map((end) => near(end, other)), ...other.map((end) => near(end, one))))
        expect(Math.min(...off), `${id} ${one.join()}`).toBeLessThan(0.03)
      }
    }
  })

  it('are painted on the asphalt, and end on the curb that they begin at', () => {
    const paved = (read('./campus-roads.json').features as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>[])
      .filter(({ properties }) => ['road', 'parking'].includes(properties!.kind))
      .flatMap(({ geometry }) => (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates))
      .map((part) => part.map((ring) => ring.map((at) => mapToSite(site, at as Point))))
    const on = (at: Point) =>
      paved.some(([outer, ...holes]) => containsPoint([outer], ...at) && !containsPoint(holes, ...at)) ||
      paved.some((part) => part.some((ring) => near(at, ring) < 0.1))
    for (const {
      properties,
      geometry,
    } of stallLines({ ...site, lots: site.lots.map((lot) => ({ ...lot, hatched: [] })) }).features) // prettier-ignore
      for (const line of geometry.coordinates)
        for (const at of line) expect(on(mapToSite(site, at as Point)), `${properties.lot} ${at.join()}`).toBe(true)
  })

  it('have the islands of a lot on the line of their curbs, and do not draw them as paint', () => {
    for (const { id, kerbs, lines: all, unpainted } of site.lots) {
      for (const at of kerbs.flat())
        expect(Math.min(...curbLines.map((line) => near(at, line))), `${id} ${at.join()}`).toBeLessThan(0.05)
      for (const i of unpainted) expect(all[i], id).toBeDefined()
      const drawn = stallLines(site).features.find((feature) => feature.id === id)!.geometry.coordinates
      const stripes = site.lots.find((lot) => lot.id === id)!.hatched
      if (!stripes.length) expect(drawn, id).toHaveLength(all.length - unpainted.length)
    }
  })
})
