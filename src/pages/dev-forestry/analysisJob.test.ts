import { describe, expect, it } from 'vitest'
import { analysisBounds, buildStations, computeAnalysis } from './analysis'
import { runAnalysisJob, type AnalysisJobSources } from './analysisJob'
import { clampVegetationBounds, type VriStand } from './bcVegetationInventory'
import { demResolutionMeters, demTileRange, type ElevationSource } from '@/lib/forestry/terrain/terrain'
import { DEFAULT_ANALYSIS_SETTINGS, type AnalysisInput } from './types'

/** A ridge across the view between the eye and the landform's far half, so visibility is not all or nothing. */
const RIDGE: ElevationSource = { elevationAt: (lng) => (lng > 0.004 && lng < 0.006 ? 60 : 0) }

const box = (w: number, s: number, e: number, n: number): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ],
})

const input: AnalysisInput = {
  viewpoint: { mode: 'spot', coordinates: [[-0.03, 0]] },
  targets: [
    {
      id: 'landform',
      name: 'Landform',
      role: 'landscape',
      geometry: box(-0.01, -0.01, 0.02, 0.01),
      harvestYear: null,
      clearcutPercent: null,
    },
    {
      id: 'block',
      name: 'Block',
      role: 'block',
      geometry: box(0.008, -0.004, 0.014, 0.004),
      harvestYear: null,
      clearcutPercent: null,
    },
  ],
  settings: {
    ...DEFAULT_ANALYSIS_SETTINGS,
    observerHeightMeters: 40,
    sampleBudget: 300,
    screeningEnabled: true,
  },
  assessmentYear: 2026,
}

const stand = (geometry: GeoJSON.Polygon, treed: boolean): VriStand => ({
  featureId: 1,
  treed,
  nonVegetated: !treed,
  nonVegetatedLand: !treed,
  speciesCode: treed ? 'SX' : null,
  heightMeters: treed ? 25 : null,
  crownClosurePercent: treed ? 50 : null,
  ageYears: treed ? 90 : null,
  geometry,
})
const stands = [stand(box(-0.012, -0.012, 0.022, 0.012), true), stand(box(0.016, 0.006, 0.02, 0.01), false)]

const sources = (overrides: Partial<AnalysisJobSources> = {}): AnalysisJobSources => ({
  loadTerrain: async () => ({ grid: RIDGE, missingTileCount: 0 }),
  readVegetation: async () => ({ stands, truncated: false }),
  now: () => '2026-11-30T00:00:00.000Z',
  ...overrides,
})

const figures = (result: Awaited<ReturnType<typeof runAnalysisJob>>['result']) => ({
  perspective: result.perspectiveByStation,
  plan: result.planimetricAlteration,
  targets: result.targets.map((t) => [t.targetId, Array.from(t.visibleByStation), Array.from(t.visibleDistances)]),
})

describe('runAnalysisJob', () => {
  it('runs the same computeAnalysis the page always ran, on the inventory it read', async () => {
    const { result, inputs } = await runAnalysisJob(input, sources())
    const stations = buildStations(input)
    const range = demTileRange(analysisBounds(input, stations)!, input.settings.demZoom, 600)
    expect(inputs.range).toEqual(range)
    expect(inputs.terrain).toEqual({
      tileCount: range.tileCount,
      missingTileCount: 0,
      resolutionMeters: demResolutionMeters(stations[0].lat, input.settings.demZoom),
    })
    expect(inputs.forested).toEqual([stands[0].geometry])
    expect(inputs.canopy).toHaveLength(1)
    expect(inputs.context.vegetation).toEqual({
      status: 'complete',
      bounds: clampVegetationBounds(analysisBounds(input, stations)!),
      retrievedAt: '2026-11-30T00:00:00.000Z',
      source: 'BC VRI rank-1 WFS',
    })
    const direct = computeAnalysis(
      RIDGE,
      input,
      inputs.terrain,
      undefined,
      inputs.canopy,
      inputs.forested,
      inputs.context,
    )
    expect(figures(result)).toEqual(figures(direct))
    // The ridge hides part of the landform and timber screens some more: the run is not trivially all visible.
    const land = result.targets.find((t) => t.targetId === 'landform')!
    expect(new Set(land.visibleByStation)).toEqual(new Set([0, 1, 3]))
  })

  it('goes on without the inventory when its read fails, and says so', async () => {
    const { result, inputs } = await runAnalysisJob(
      input,
      sources({ readVegetation: () => Promise.reject(new Error('offline')) }),
    )
    expect(inputs.context.vegetation?.status).toBe('unavailable')
    expect(inputs.canopy).toEqual([])
    expect(result.targets.length).toBe(2)
  })

  it('refuses a run with more than a third of its terrain missing', async () => {
    const stations = buildStations(input)
    const range = demTileRange(analysisBounds(input, stations)!, input.settings.demZoom, 600)
    await expect(
      runAnalysisJob(input, sources({ loadTerrain: async () => ({ grid: RIDGE, missingTileCount: range.tileCount }) })),
    ).rejects.toThrow(/terrain tiles loaded/)
  })
})
