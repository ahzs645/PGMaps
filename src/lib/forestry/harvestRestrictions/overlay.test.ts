import { describe, expect, it } from 'vitest'
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import { reader } from '@/lib/geo/albersOverlay'
import { compareRefs, overlayDesignations, summarize, type DesignationRef, type DesignationShape } from './overlay'
import { HARVEST_RESTRICTION_SOURCES } from './sources'

// Small fixtures in BC Albers metres near Prince George, so each area is exact.
const X = 1_200_000
const Y = 1_000_000
const box = (x0: number, y0: number, x1: number, y1: number, hole?: [number, number, number, number]): Geometry =>
  reader.read({
    type: 'Polygon',
    coordinates: [
      [
        [X + x0, Y + y0],
        [X + x1, Y + y0],
        [X + x1, Y + y1],
        [X + x0, Y + y1],
        [X + x0, Y + y0],
      ],
      ...(hole
        ? [
            [
              [X + hole[0], Y + hole[1]],
              [X + hole[0], Y + hole[3]],
              [X + hole[2], Y + hole[3]],
              [X + hole[2], Y + hole[1]],
              [X + hole[0], Y + hole[1]],
            ],
          ]
        : []),
    ],
  })

const source = (alias: string) => HARVEST_RESTRICTION_SOURCES.find((s) => s.alias === alias)!
const ref = (alias: string, primaryKey: string | null = '1', name: string | null = null): DesignationRef => {
  const s = source(alias)
  return { rank: s.rank, alias, description: s.description, classRank: s.classRank, primaryKey, name }
}
const shape = (r: DesignationRef, geometry: Geometry): DesignationShape => ({ ref: r, geometry })

// A 1 ha square: OGMA (legal) on the left half, VQO partial retention on the top half, and a
// no-harvest winter range on the bottom-left quarter.
const footprint = box(0, 0, 100, 100)
const uwr = shape(ref('uwr_no_harvest', '7', 'u-2-001'), box(0, 0, 50, 50))
const ogma = shape(ref('ogma_legal', '42'), box(-20, -20, 50, 120))
const vqo = shape(ref('vqo_partretain', '3', 'Fraser'), box(0, 50, 200, 200))

const round = (v: number) => Math.round(v * 1e6) / 1e6

describe('overlayDesignations', () => {
  const summary = summarize(overlayDesignations(footprint, [vqo, ogma, uwr]))

  it('counts each hectare once, in the class of its highest-ranked designation', () => {
    expect(summary.footprintHa).toBeCloseTo(1, 9)
    expect(summary.byClass.map((c) => [c.classRank, round(c.ha)])).toEqual([
      [1, 0],
      [2, 0.5],
      [3, 0],
      [4, 0.25],
      [5, 0],
      [6, 0.25],
    ])
    expect(summary.byClass.reduce((s, c) => s + c.ha, 0)).toBeCloseTo(summary.footprintHa, 9)
  })

  it('names the deciding designation type, as the SQL’s first list entry', () => {
    expect(summary.byType.map((t) => [t.alias, round(t.ha)])).toEqual([
      ['uwr_no_harvest', 0.25],
      ['ogma_legal', 0.25],
      ['vqo_partretain', 0.25],
    ])
  })

  it('keeps the overlaps as whole ordered lists', () => {
    expect(summary.overlaps.map((o) => [o.types.map((m) => m.alias), round(o.ha)])).toEqual([
      [['uwr_no_harvest', 'ogma_legal'], 0.25],
      [['ogma_legal', 'vqo_partretain'], 0.25],
    ])
  })

  it('gives each designation its gross area and the part it decides', () => {
    expect(summary.designations.map((d) => [d.ref.alias, round(d.grossHa), round(d.decidesHa)])).toEqual([
      ['uwr_no_harvest', 0.25, 0.25],
      ['ogma_legal', 0.5, 0.25],
      ['vqo_partretain', 0.5, 0.25],
    ])
  })

  it('does not depend on the order the records arrive in', () => {
    const again = summarize(overlayDesignations(footprint, [uwr, vqo, ogma]))
    expect(again.byClass.map((c) => round(c.ha))).toEqual(summary.byClass.map((c) => round(c.ha)))
    expect(again.overlaps.map((o) => o.types.map((m) => m.alias))).toEqual(
      summary.overlaps.map((o) => o.types.map((m) => m.alias)),
    )
  })

  it('ignores a designation off the footprint and leaves a footprint with none as class 6', () => {
    const away = shape(ref('park_provincial'), box(500, 500, 600, 600))
    const s = summarize(overlayDesignations(footprint, [away]))
    expect(s.byClass.find((c) => c.classRank === 6)!.ha).toBeCloseTo(1, 9)
    expect(s.designations).toEqual([])
  })

  it('lists overlapping records of one source by primary key, then name, as text (nulls last)', () => {
    const a = shape(ref('ogma_legal', '10'), box(0, 0, 100, 100))
    const b = shape(ref('ogma_legal', '9'), box(0, 0, 100, 100))
    const c = shape(ref('ogma_legal', null), box(0, 0, 100, 100))
    const [piece] = overlayDesignations(footprint, [c, b, a])
    expect(piece.members.map((m) => m.primaryKey)).toEqual(['10', '9', null])
    expect([ref('ogma_legal', 'b'), ref('ogma_legal', 'a')].sort(compareRefs).map((r) => r.primaryKey)).toEqual([
      'a',
      'b',
    ])
  })

  it('measures a footprint with a hole, and a park that outranks everything', () => {
    const holed = box(0, 0, 100, 100, [25, 25, 75, 75])
    const park = shape(ref('park_provincial', '1', 'Park'), box(0, 0, 100, 10))
    const s = summarize(overlayDesignations(holed, [ogma, park]))
    expect(s.footprintHa).toBeCloseTo(0.75, 9)
    expect(round(s.byClass[0].ha)).toBe(0.1) // the park's strip
    // OGMA's half less the hole's quarter-of-a-half (25 × 50 m) and less the park's strip.
    expect(round(s.byClass[1].ha)).toBe(round(0.5 - 0.125 - 0.05))
    expect(round(s.byClass[5].ha)).toBe(round(0.75 - 0.1 - 0.325))
    expect(s.overlaps.map((o) => o.types.map((m) => m.alias))).toEqual([['park_provincial', 'ogma_legal']])
  })
})
