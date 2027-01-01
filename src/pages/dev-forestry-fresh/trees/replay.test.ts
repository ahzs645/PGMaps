import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { elapsed, landingNames, machineAt, markingRules, standProjection, type TreeCase } from './replay'

function example(site: string): TreeCase {
  return JSON.parse(readFileSync(new URL(`../data/trees-${site}.json`, import.meta.url), 'utf8'))
}

describe.each([
  ['q', 103],
  ['pg', 120],
] as const)('%s harvest replay', (id, count) => {
  const data = example(id)
  it('joins each cut list to distinct original stems and balances the landing in all 12 runs', () => {
    expect(data.trees).toHaveLength(count)
    const source = new Map(data.trees.map((stem) => [stem.tree_id, stem]))
    expect(source.size).toBe(count)
    expect(data.runs).toHaveLength(12)
    for (const rule of Object.keys(markingRules)) {
      const alternatives = data.runs.filter((r) => r.key === rule)
      expect(new Set(alternatives.map((r) => r.site))).toEqual(new Set(Object.keys(landingNames)))
      const expected = new Set(alternatives[0].trees.map((t) => t.tree_id))
      for (const run of alternatives) {
        expect(run.cut).toBe(expected.size)
        expect(run.cut + run.retained).toBe(count)
        expect(new Set(run.trees.map((t) => t.tree_id))).toEqual(expected)
        expect(
          run.trees.every((t) => source.has(t.tree_id) && t.processed_s >= 0 && t.processed_s <= run.makespan_s),
        ).toBe(true)
        expect(run.dispatched_m3 + run.residual_m3).toBeCloseTo(run.volume_m3, 6)
        expect(machineAt(run.events, 'H2', run.makespan_s).position).toEqual(run.landing)
      }
    }
  })
  it('keeps the projected bases, crowns and all three landings in frame', () => {
    for (const view of ['west', 'east', 'overhead'] as const) {
      const { stems, project } = standProjection(data, view)
      expect(stems.every(({ x, y, height }) => x >= 0 && x <= 560 && y >= height && y <= 384)).toBe(true)
      for (const run of data.runs) {
        const { x, y } = project(run.landing)
        expect(x > 10 && x < 550 && y > 20 && y < 370).toBe(true)
      }
    }
  })
  it('interpolates recorded travel and drops future segments when rewound', () => {
    const events = data.runs[0].events
    const travel = events.find((e) => e.machine === 'H2' && e.type === 'travel_empty')!
    const halfway = machineAt(events, 'H2', (travel.start_s + travel.end_s) / 2)
    expect(halfway.travel).toHaveLength(1)
    expect(halfway.travel[0].empty).toBe(true)
    expect(halfway.position!.x).toBeCloseTo((travel.x0 + travel.x1) / 2)
    expect(halfway.position!.y).toBeCloseTo((travel.y0 + travel.y1) / 2)
    expect(machineAt(events, 'H2', travel.start_s).position).toEqual({ x: travel.x0, y: travel.y0 })
    expect(machineAt(events, 'H2', -1).travel).toHaveLength(0)
    expect(elapsed(12542.1)).toBe('209:02')
  })
})
