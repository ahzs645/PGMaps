import { describe, expect, it, vi } from 'vitest'
import { blockFile, entryOf } from '@/pages/block-planning/fieldPlan'
import { offsetCoordinate } from '@/pages/dev-forestry-roads/engine'
import type { RoadProject } from '@/pages/dev-forestry-roads/types'
import type { LngLat } from '@/lib/geo/mapSketch'
import { draftFeatures, forestSurvey } from '../src/forestry/siteReview'
import {
  addCheck,
  blockFromBoundary,
  cutSummary,
  defer,
  issueDraft,
  newDraft,
  pegRoad,
  roadProject,
  scheduleCut,
} from '../src/forestry/design'
import { readFieldPack } from '../src/pack/readPack'

// Only the test loads the full web project reader. Its browser DEM loader
// creates a persistent cache at module scope. Parsing may never fetch tiles.
vi.mock('@/lib/forestry/terrain/demLoader', () => ({
  loadElevationGrid: () => {
    throw Error('Parsing tried to fetch terrain')
  },
}))

const start: LngLat = [-122.71, 53.92]
const north = offsetCoordinate(start, 0, 200)
const corner = offsetCoordinate(north, 90, 200)
const east = offsetCoordinate(start, 90, 200)
const boundary = [start, north, corner, east]
const draft = newDraft('trial', 2026)
const points = boundary.slice(0, 3)
let counter = 0
const id = () => 'issue-' + ++counter
const now = new Date('2026-12-04T12:00Z')

describe('Proposed blocks, isolated from observed harvests', () => {
  it('refuses open, repeated, crossing and out-of-province boundaries', () => {
    expect(() => blockFromBoundary(draft.plan, points.slice(0, 2), '')).toThrow(/three/)
    expect(() => blockFromBoundary(draft.plan, [...points, start], '')).toThrow(/repeats/)
    expect(() => blockFromBoundary(draft.plan, [start, corner, north, east], '')).toThrow(/cross/)
    expect(() =>
      blockFromBoundary(
        draft.plan,
        [
          [10, 50],
          [11, 50],
          [11, 51],
        ],
        '',
      ),
    ).toThrow(/British Columbia/)
  })
  it('carries deferred years and area into web block files', async () => {
    const base = blockFromBoundary(draft.plan, boundary, 'Trial')
    const block = base.blocks[0].id
    const plan = scheduleCut(defer(base, 5), block, 2031)
    const deferred = plan.schedules[2].id
    expect(cutSummary(plan, deferred, 2031)).toEqual({ count: 0, grossHa: 0 })
    expect(cutSummary(plan, deferred, 2036).grossHa).toBeCloseTo(4, 1)
    expect(entryOf(scheduleCut(plan, block, null), deferred, block).year).toBeNull()
    expect(() => scheduleCut(plan, block, 2032)).toThrow()
    expect(JSON.parse(blockFile(plan, 'geojson')).features[0].properties).toMatchObject({
      cut_Proposed: 2031,
      'cut_Deferred 5 years': 2036,
      'cut_No further harvest': null,
    })
    const { parsePlan } = await import('@/pages/block-planning/plan')
    const reopened = parsePlan(JSON.parse(blockFile(plan, 'plan')))
    expect(reopened.baseline).toEqual([])
    expect(reopened.blocks).toEqual(plan.blocks)
    expect(entryOf(reopened, deferred, block).year).toBe(2036)
  })
  it('keeps a draft, releasing site data on closing and reopening the sheet', () => {
    const memory = {}
    const first = forestSurvey(memory)
    first.focus(start, 15)
    first.update({ draft: { ...draft, boundary } })
    const next = forestSurvey(memory).get()
    expect(next.site).toBeUndefined()
    expect(next.draft?.boundary).toBe(boundary)
  })
})

describe('Field → road designer', () => {
  it('applies the designer’s geometry checks to the full line, including a saved sketch', () => {
    expect(() => pegRoad(draft.road, [start, start])).toThrow(/duplicate/)
    expect(() => pegRoad(draft.road, [start, corner, north, east])).toThrow(/cross/)
    expect(() => pegRoad(draft.road, [start, north, offsetCoordinate(north, 90, 4)])).toThrow(/25 m/)
    const a = pegRoad(draft.road, points)
    expect(a.curves[0].radius).toBe(25)
    expect(pegRoad(a, points, 60).curves[0].radius).toBe(60)
  })
  it('shows the fitted line and explicit field checks, freezing pending check locations', () => {
    const a = pegRoad(draft.road, points)
    const road = addCheck(a, { kind: 'landing', chainage: 100 })
    expect(() => pegRoad(road, [start, north])).toThrow(/pending checks/)
    expect(() => addCheck(road, { kind: 'rock', chainage: 800 })).toThrow(/station/)
    const preview = draftFeatures({ ...draft, road }, false)
    expect(preview.features.find((f) => f.properties?.kind === 'road')?.geometry).toEqual({
      type: 'LineString',
      coordinates: a.centre?.line,
    })
    expect(preview.features.find((f) => f.properties?.kind === 'check')?.geometry.type).toBe('Point')
  })
  it('reopens a real project and preserves the issued field geometry after later edits', async () => {
    const checked = addCheck(pegRoad(draft.road, points), { kind: 'crossing', chainage: 190 })
    const first = issueDraft(checked, [], now, id)
    const held = readFieldPack(first.kml).issue
    expect(held.checks[0].id).toBe(first.issue.checks[0].id)
    const after = pegRoad(first.road, [start, east])
    expect(after.checks).toEqual([])
    const next = issueDraft(addCheck(after, { kind: 'other', chainage: 10 }), [held], now, id)
    expect(next.issue.label).toBe('FR-02')
    // Load the real browser reader only in Vitest. Its other exports use browser-only file APIs.
    const { parseProject } = await vi.importActual<{ parseProject: (raw: string) => RoadProject }>(
      '@/pages/dev-forestry-roads/project',
    )
    const reopened = parseProject(JSON.stringify(roadProject(after)))
    expect(reopened.terrain.kind).toBe('regional')
    expect(reopened.alignments[0].points).toEqual(after.alignment.points)
    expect(reopened.fieldReview?.issues[0].centreline).toEqual(held.centreline)
    expect(reopened.fieldReview?.issues[0].id).toEqual(held.id)
  })
})
