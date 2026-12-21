import { describe, expect, it } from 'vitest'
import { emptyPlan, samplePlan } from '../block-planning/plan'
import type { ProjectParts } from '../block-planning/store'
import { giveRoad, joinDesign, parseDesign, reachText } from './design'
import { currentNotes, projectRoads, roadFor, selection } from './selection'

const square = (x: number, y: number, size = 0.004): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [x, y],
      [x + size, y],
      [x + size, y + size],
      [x, y + size],
      [x, y],
    ],
  ],
})
const road = {
  name: 'Main',
  project: 'Access',
  geometry: {
    type: 'LineString' as const,
    coordinates: [
      [-122.51, 53.902],
      [-122.498, 53.902],
    ],
  },
}
const design = { source: 'Road design · Access', road, blocks: [{ name: 'Bench', geometry: square(-122.5, 53.9) }] }
const empty: ProjectParts = { plan: emptyPlan(2026), rows: [], roads: [] }

describe('a design that joins the plan', () => {
  it('reads only complete work', () => {
    expect(parseDesign(JSON.parse(JSON.stringify(design)))).toEqual(design)
    expect(parseDesign({ ...design, road: { ...road, geometry: { type: 'LineString', coordinates: [] } } })).toBeNull()
    expect(parseDesign({ source: 'x', blocks: [] })).toBeNull()
    expect(parseDesign({ source: 'x', blocks: [null] })).toBeNull()
  })

  it('keeps a road that has no block, then gives it to one drawn later', () => {
    const waiting = joinDesign(
      empty,
      { ...design, blocks: [] },
      { blocks: [], year: 2027, road: { keep: true, serves: null } },
      'today',
    )
    expect(waiting.roads).toEqual([road])
    expect(waiting.rows).toEqual([])
    const drawn = joinDesign(
      waiting,
      { ...design, road: undefined },
      { blocks: [0], year: 2027, road: { keep: false, serves: null } },
      'today',
    )
    const used = giveRoad(drawn, road, drawn.pick!, 'today')
    expect(used.roads).toEqual([])
    expect(roadFor(used.rows, used.pick!)).toEqual(road)
    expect(projectRoads(used.roads, used.rows)).toEqual([road])
  })

  it('adds the block and its road together, once', () => {
    const choice = { blocks: [0], year: 2027, road: { keep: true, serves: { added: 0 } } }
    const joined = joinDesign(empty, design, choice, 'today')
    expect(joined.plan.blocks).toHaveLength(1)
    expect(selection(joined.plan, joined.pick!.blockId, joined.plan.reviewSchedule)?.year).toBe(2027)
    expect(currentNotes(joined.rows, joined.plan, joined.pick!)[0]).toMatchObject({ tool: 'road-design', road })
    expect(joinDesign(joined, design, choice, 'later').plan.blocks).toHaveLength(1)
  })

  it('measures the road against the boundary', () => {
    expect(reachText(road, design.blocks[0].geometry)).toMatch(/^1\d\d m of it inside the block$/)
    expect(reachText(road, square(-122.49, 53.9))).toMatch(/^stops \d+ m short of the block$/)
  })

  it('refuses a road for a block the schedule does not cut', () => {
    const plan = samplePlan()
    const { pick } = selection(plan, plan.blocks[0].id, plan.reviewSchedule)!
    expect(() => giveRoad({ ...empty, plan }, road, { ...pick, revision: 'old' }, 'today')).toThrow('harvest year')
  })
})
