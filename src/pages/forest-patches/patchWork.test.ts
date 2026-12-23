import type { Polygon } from 'geojson'
import { describe, expect, it } from 'vitest'
import { periodCalculator } from './analysis'
import { outlinePrint, PatchWork } from './patchWork'
import type { Project } from './project'
import { DEGREES, pack, recordWork, unpack, workFrom } from './workFile'

/** A square some metres east and north of a place near Prince George. */
const square = (east: number, north: number, side: number): Polygon => {
  const [x, y] = [-122.7 + east / 65_600, 53.9 + north / 111_300]
  const [w, h] = [side / 65_600, side / 111_300]
  return {
    type: 'Polygon',
    coordinates: [
      [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
        [x, y],
      ],
    ],
  }
}
const project = (shapes: Polygon[], cut?: Polygon): Project => ({
  format: 'pgmaps-patches-v1',
  type: 'FeatureCollection',
  district: 'Prince George',
  ndu: 'McGregor Plateau',
  source: 'test',
  startYear: 2026,
  features: [
    ...shapes.map((geometry, i) => ({
      type: 'Feature' as const,
      geometry,
      properties: { id: `d:${i}`, scenario: 'reference' as const, year: 2015 },
    })),
    ...(cut
      ? [
          {
            type: 'Feature' as const,
            geometry: cut,
            properties: { id: 'b:1', scenario: 'proposed' as const, year: 2027 },
          },
        ]
      : []),
  ],
})
// Two that touch, one 60 m off, and one far away.
const openings = [square(0, 0, 500), square(500, 0, 500), square(1060, 0, 400), square(9000, 0, 700)].map((g) =>
  unpack(pack(g, DEGREES), DEGREES),
) as Polygon[]
const cut = square(1000, 460, 500)
const run = (p: Project, work?: PatchWork) => periodCalculator(p, 2031, 'proposed', work)(2031, 'proposed')

describe('kept patch work', () => {
  it('knows a copy of an outline, and not a moved one', () => {
    expect(outlinePrint(structuredClone(openings[0]))).toBe(outlinePrint(openings[0]))
    expect(outlinePrint(square(0.5, 0, 500))).not.toBe(outlinePrint(square(0, 0, 500)))
  })

  it('gives the same patches from work already done, and joins only what a new block touches', () => {
    const work = new PatchWork()
    const fresh = run(project(openings, cut))
    run(project(openings), work)
    const made: number[] = []
    work.onMade = (_key, _shapes, from) => made.push(from.length)
    expect(run(project(structuredClone(openings), cut), work)).toEqual(fresh)
    expect(made.length).toBeGreaterThan(0)
    made.length = 0
    run(project(structuredClone(openings), cut), work)
    expect(made).toEqual([])
  })

  it('writes the joins down and starts from them again', () => {
    const first = new PatchWork()
    const file = recordWork(first)
    const fresh = run(project(openings), first)
    const again = workFrom(JSON.parse(JSON.stringify(file)))
    const made: number[] = []
    again.onMade = (_key, _shapes, from) => from.length > 1 && made.push(from.length)
    const read = run(project(structuredClone(openings)), again)
    expect(made).toEqual([])
    expect(read.patches).toBe(fresh.patches)
    read.classes.forEach((c, i) => expect(c.ha).toBeCloseTo(fresh.classes[i].ha, 2))
    expect(() => workFrom({} as never)).toThrow(/patch file/)
  })

  it('leaves out a ring too thin to write, and a polygon whose outline is', () => {
    const thin = [
      [0, 0],
      [1e-9, 0],
      [0, 1e-9],
      [0, 0],
    ]
    const holed: Polygon = { type: 'Polygon', coordinates: [openings[0].coordinates[0], thin] }
    expect(pack(holed, DEGREES)[0]).toHaveLength(1)
    expect(pack({ type: 'Polygon', coordinates: [thin] }, DEGREES)).toEqual([])
  })
})
