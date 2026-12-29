import { describe, expect, it } from 'vitest'
import type { Fetch } from '@/lib/forestry/wfsReads'
import { addBlock, setEntry } from '../block-planning/edits'
import { emptyPlan, type Shape } from '../block-planning/plan'
import type { ProjectParts } from '../block-planning/store'
import { alsoCut, readClosed, roadTakenOut, takeOut, withCut, withoutCut } from './cut'
import { currentNotes, selection, type Note } from './selection'

const box = (west: number, east: number, south = 54, north = 54.004): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ],
})
// About 23 ha.
const block = box(-122.5, -122.492)

describe('taking closed ground out of a block', () => {
  it('leaves the rest, with the hectares that went', () => {
    const cut = takeOut(block, [box(-122.494, -122.48)])
    expect(cut.parts).toBe(1)
    expect(cut.hectares / (cut.hectares + cut.closedHa)).toBeCloseTo(0.75, 2)
    expect(cut.smallHa).toBeLessThan(0.01)
    expect(takeOut(cut.geometry!, [box(-122.494, -122.48)]).closedHa).toBeLessThan(0.01)
  })
  it('counts the pieces it splits into, and drops the ones too small to harvest', () => {
    expect(takeOut(block, [box(-122.497, -122.495, 53.99, 54.01)]).parts).toBe(2)
    const sliver = takeOut(block, [box(-122.4999, -122.495, 53.99, 54.01)])
    expect(sliver.parts).toBe(1)
    expect(sliver.smallHa).toBeGreaterThan(0.1)
  })
  it('leaves no hair-thin strip along the edge, and moves nothing else', () => {
    // The closed ground stops about 2 m short of the block's south edge.
    const cut = takeOut(block, [box(-122.494, -122.48, 54.00002, 54.01)])
    expect(cut.parts).toBe(1)
    expect(cut.smallHa).toBeGreaterThan(0.01)
    const corners = cut.geometry!.coordinates.flat(3) as number[]
    expect(Math.max(...corners.filter((_, i) => i % 2 === 0))).toBeLessThan(-122.4938)
    expect(Math.min(...corners.filter((_, i) => i % 2 === 0))).toBeCloseTo(-122.5, 6)
  })
  it('keeps a small part the block already had, clear of the closed ground', () => {
    const small = box(-122.488, -122.4875, 54, 54.0006)
    const two: Shape = { type: 'MultiPolygon', coordinates: [block.coordinates, small.coordinates] }
    const cut = takeOut(two, [box(-122.51, -122.498)])
    expect(cut.parts).toBe(2)
    expect(cut.smallHa).toBeLessThan(0.01)
  })
  it('offers to leave out a piece too small to log alone', () => {
    const cut = takeOut(block, [box(-122.4995, -122.497, 53.99, 54.01)])
    expect(cut.sizes).toHaveLength(2)
    expect(cut.sizes[1]).toBeLessThan(2)
    expect(cut.larger?.parts).toBe(1)
    expect(takeOut(block, [box(-122.497, -122.495, 53.99, 54.01)]).larger).toBeUndefined()
  })
  it('measures the road left in the ground taken out', () => {
    const road: GeoJSON.LineString = {
      type: 'LineString',
      coordinates: [
        [-122.5, 54.002],
        [-122.492, 54.002],
      ],
    }
    const rest = takeOut(block, [box(-122.494, -122.48)]).geometry!
    expect(roadTakenOut(road, block, rest)).toBeGreaterThan(120)
    expect(roadTakenOut(road, block, block)).toBe(0)
  })
  it('says when nothing is left', () => {
    expect(takeOut(block, [box(-122.51, -122.48, 53.99, 54.01)])).toMatchObject({ geometry: null, parts: 0 })
  })
  it('cuts nothing when the map cannot be read, or no longer shows the ground', async () => {
    const { signal } = new AbortController()
    const none: Fetch = async () =>
      Response.json({ type: 'FeatureCollection', features: [], numberMatched: 0, totalFeatures: 0 })
    await expect(readClosed(['uwr-no-harvest'], block, none, signal)).rejects.toThrow(/no longer shows/)
    const down: Fetch = async () => new Response('', { status: 404 })
    await expect(readClosed(['uwr-no-harvest'], block, down, signal)).rejects.toThrow()
  })
})

describe('the cut in the plan', () => {
  const made = addBlock(emptyPlan(2026), 'Ridge', block)
  const schedule = made.plan.reviewSchedule
  const plan = setEntry(made.plan, schedule, made.id, { year: 2030 })
  const { pick } = selection(plan, made.id, schedule)!
  const road: Note = {
    tool: 'road-design',
    pick,
    summary: 'Main · 620 m',
    date: 'today',
    road: {
      name: 'Main',
      project: 'p',
      geometry: {
        type: 'LineString',
        coordinates: [
          [-122.5, 54],
          [-122.49, 54],
        ],
      },
    },
  }
  const volume: Note = { tool: 'timber-volume', pick, summary: '1 m³ over 1 ha', date: 'today' }
  const parts = { plan, rows: [road, volume], roads: [], rulings: [] } as unknown as ProjectParts
  const rest = takeOut(block, [box(-122.494, -122.48)]).geometry as Shape

  it('is a version of its own, with the year and the road kept and the other checks left behind', () => {
    const cut = withCut(parts, made.id, schedule, rest, 'Without the habitat')
    const now = selection(cut.parts.plan, made.id, schedule)!
    expect(now.block.shapes).toHaveLength(2)
    expect([now.shape.name, now.year]).toEqual(['Without the habitat', 2030])
    expect(currentNotes(cut.parts.rows, cut.parts.plan, now.pick).map((n) => n.tool)).toEqual(['road-design'])
    const twice = withCut(cut.parts, made.id, schedule, rest, 'Without the habitat')
    expect(selection(twice.parts.plan, made.id, schedule)!.shape.name).toBe('Without the habitat (2)')
  })
  it('names the schedules it reaches, and keeps a version another one uses', () => {
    const other = { id: 'later', name: 'Later', follows: { schedule, years: 10 }, entries: {} }
    const both = { ...parts, plan: { ...plan, schedules: [...plan.schedules, other] } }
    expect(alsoCut(both.plan, made.id, schedule)).toContain('Later')
    const { parts: cut, ...undo } = withCut(both, made.id, schedule, rest, 'Without the habitat')
    const copied = { ...cut, plan: setEntry(cut.plan, 'later', made.id, { year: 2040, shape: undo.shapeId }) }
    const back = withoutCut(copied, made.id, schedule, undo)
    expect(selection(back.plan, made.id, schedule)!.shape.id).not.toBe(undo.shapeId)
    expect(selection(back.plan, made.id, 'later')!.shape.id).toBe(undo.shapeId)
  })
  it('goes back to what it was', () => {
    const { parts: cut, ...undo } = withCut(parts, made.id, schedule, rest, 'Without the habitat')
    const back = withoutCut(cut, made.id, schedule, undo)
    expect(back.plan).toEqual(plan)
    expect(back.rows).toEqual(parts.rows)
  })
})
