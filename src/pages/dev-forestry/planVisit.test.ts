import { beforeEach, describe, expect, it, vi } from 'vitest'
import { applyPlanVisit, rememberPlanSite, reviewPlanVisit, untouchedPlanSite, visualPlanSummary } from './planVisit'
import { runFigures } from './runFigures'
import { createEmptyScene, createSampleScene, parseScene } from './scene'
import type { AnalysisResult } from './types'

const block = {
  name: 'North bench',
  schedule: 'Deferred',
  shape: 'Revised',
  year: 2036,
  geometry: {
    type: 'Polygon' as const,
    coordinates: [
      [
        [-122, 54],
        [-122.02, 54],
        [-122, 54.02],
        [-122, 54],
      ],
    ],
  },
}
const proposal = {
  ...block,
  road: {
    name: 'Spur A',
    project: 'Access alternatives',
    geometry: {
      type: 'LineString' as const,
      coordinates: [
        [-122, 53.99],
        [-122.01, 53.99],
        [-122.02, 53.98],
      ],
    },
  },
}

describe('using a saved road for a visual check', () => {
  it('stands at the viewpoint found for the block, unless there is a road or a viewpoint already', () => {
    const viewpoint = { name: 'Viewpoint 5', lng: -122.1, lat: 54.05 }
    const seated = applyPlanVisit(createEmptyScene(), { ...block, viewpoint }).scene
    expect(seated.viewpoint).toMatchObject({ mode: 'spot', name: 'Viewpoint 5', coordinates: [[-122.1, 54.05]] })
    expect(applyPlanVisit(createEmptyScene(), { ...proposal, viewpoint }).scene.viewpoint.name).toBe('Spur A')
    const chosen = { ...createEmptyScene(), viewpoint: { ...seated.viewpoint, name: 'Mine' } }
    expect(applyPlanVisit(chosen, { ...block, viewpoint }).scene.viewpoint.name).toBe('Mine')
  })

  it('starts a separate site with the proposed year and independent copies of the block and viewing corridor', () => {
    const sample = createSampleScene()
    const review = reviewPlanVisit(sample, proposal)
    expect(review.detail).toContain('Spur A')
    expect(review.detail).toContain('Access alternatives')
    const { scene, target, fresh } = applyPlanVisit(sample, proposal)
    expect(fresh).toBe(true)
    expect(scene.assessmentYear).toBe(2036)
    expect(scene.targets).toEqual([target])
    expect(scene.viewpoint).toMatchObject({
      mode: 'corridor',
      name: 'Spur A',
      coordinates: proposal.road.geometry.coordinates,
    })
    expect(scene.addedRoads).toBeUndefined()
    scene.viewpoint.coordinates[0][0] = -121
    target.geometry.coordinates[0][0] = [-121, 54]
    expect(proposal.road.geometry.coordinates[0][0]).toBe(-122)
    expect(block.geometry.coordinates[0][0][0]).toBe(-122)
    expect(reviewPlanVisit(scene, proposal).present).toBe(false)
  })
  it('adds a route to an existing scheduled block once and preserves reviewer edits on reload', () => {
    const { scene, target } = applyPlanVisit(createEmptyScene(), block)
    target.harvestSystem = 'partial'
    const restored = parseScene(scene)!
    expect(reviewPlanVisit(restored, proposal).action).toBe('Add road to scene')
    const copied = applyPlanVisit(restored, proposal)
    expect(copied.fresh).toBe(false)
    expect(copied.scene.targets).toHaveLength(1)
    expect(copied.target.harvestSystem).toBe('partial')
    const reopened = parseScene(copied.scene)!
    expect(reviewPlanVisit(reopened, proposal).present).toBe(true)
    expect(applyPlanVisit(reopened, proposal).scene).toBe(reopened)
  })
  it('leaves an edited road alone and offers another site for a conflicting version', () => {
    const { scene } = applyPlanVisit(createEmptyScene(), proposal)
    expect(reviewPlanVisit(scene, { ...proposal, year: 2046 }).fresh).toBe(true)
    scene.viewpoint.coordinates.reverse()
    expect(reviewPlanVisit(scene, proposal).present).toBe(false)
    const updated = applyPlanVisit(scene, proposal)
    expect(updated.fresh).toBe(true)
    expect(scene.viewpoint.coordinates[0]).toEqual([-122.02, 53.98])
    expect(updated.scene.viewpoint.coordinates[0]).toEqual([-122, 53.99])
    const road = { ...proposal.road, geometry: { ...proposal.road.geometry, coordinates: [[0, 0]] } }
    expect(() => applyPlanVisit(scene, { ...proposal, road })).toThrow('centreline')
  })
  it('only keeps a current, ready, single-proposal result with its station and disturbance basis', () => {
    const { scene, target } = applyPlanVisit(createEmptyScene(), proposal)
    scene.targets.push({ ...target, id: 'landform', name: 'North slope', role: 'landscape' })
    const run = {
      stations: [{ distanceAlongMeters: 0 }, { distanceAlongMeters: 125.4 }],
      assessmentStationIndex: 1,
      quality: { numericalReady: true, existingInventory: 'complete' },
      inputSnapshot: { assessmentYear: 2036 },
      perspectiveAlteration: { cumulativePercent: 4.75 },
    } as AnalysisResult
    const figures = runFigures(run)
    const summary = visualPlanSummary(scene, proposal, run, figures)
    expect(summary).toContain('2036 · North slope · Spur A at 125 m')
    expect(summary).toContain('4.75% cumulative perspective alteration')
    expect(summary).toContain('DataBC openings')
    expect(visualPlanSummary(scene, proposal, null, figures)).toBeNull()
    expect(visualPlanSummary(scene, proposal, run, runFigures(run, { stale: true }))).toBeNull()
    expect(visualPlanSummary(scene, proposal, run, { ...figures, state: 'provisional' })).toBeNull()
    expect(visualPlanSummary({ ...scene, assessmentYear: 2037 }, proposal, run, figures)).toBeNull()
    expect(visualPlanSummary({ ...scene, targets: [...scene.targets, target] }, proposal, run, figures)).toBeNull()
    scene.viewpoint.coordinates.reverse()
    expect(visualPlanSummary(scene, proposal, run, figures)).toBeNull()
  })
})

describe('a site the plan starts by itself', () => {
  const nothingElse = { views: 0, attachments: 0, ownPhotos: 0, workspaceRecords: false }
  beforeEach(() => {
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    })
    return () => vi.unstubAllGlobals()
  })
  it('stands apart from the open site', () => {
    const open = applyPlanVisit(createEmptyScene(), block).scene
    const other = { ...block, name: 'East flat', year: 2040 }
    const { scene, fresh } = applyPlanVisit(open, other, true)
    expect(fresh).toBe(true)
    expect(scene.targets.map((t) => t.name)).toEqual(['East flat'])
    expect(scene.assessmentYear).toBe(2040)
  })
  it('is known until someone changes it or adds to it', () => {
    const { scene } = applyPlanVisit(createEmptyScene(), block)
    expect(untouchedPlanSite({ scene, ...nothingElse })).toBe(false)
    rememberPlanSite(scene)
    expect(untouchedPlanSite({ scene: parseScene(JSON.parse(JSON.stringify(scene)))!, ...nothingElse })).toBe(true)
    expect(untouchedPlanSite({ scene, ...nothingElse, views: 1 })).toBe(false)
    expect(untouchedPlanSite({ scene: { ...scene, assessmentYear: 2041 }, ...nothingElse })).toBe(false)
  })
})
