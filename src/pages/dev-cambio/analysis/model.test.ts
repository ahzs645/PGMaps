import { describe, expect, it } from 'vitest'
import { annualPeakFrequency, screenInfrastructure } from '@pgmaps/geo-toolkit/hydrology-analysis'
import { ElevationGrid, worldPixelToLngLat } from '@pgmaps/geo-toolkit/terrain'
import { drainage, readPeaks, readStudy, resultsFile, simulate, snap, teachingValley } from './model'
import { projectAssets, streamsGeoJSON, terrainStudy, terrainWindow } from './state/terrain'
import hope from './hope-08MF005.csv?raw'

describe('Hydrology studies', () => {
  it('matches the independent estimate for the Hope HYDAT snapshot, retaining gaps', () => {
    const fit = annualPeakFrequency(readPeaks(hope))
    expect(fit.n).toBe(68)
    expect(fit.missingYears).toEqual([1992, 2016, 2017])
    expect(fit.estimates.find((e) => e.years === 10)?.dischargeM3s).toBeCloseTo(11091.5223236288, 6)
    expect(fit.estimates.find((e) => e.years === 100)?.extrapolated).toBe(true)
    expect(() => readPeaks(hope + '2021,\n')).toThrow()
    expect(() => readPeaks(hope.replace('dischargeM3s', 'levelM'))).toThrow()
  })
  it('routes the demonstration catchment, changes exposure with flow and reproduces an exported study', () => {
    const study = teachingValley()
    const { flow } = drainage(study, study.thresholdM2)
    const outlet = study.outlet!
    expect(snap(flow, outlet - 1)).toBe(outlet)
    expect(flow.areaM2[outlet]).toBe(280350)
    const [low, high] = annualPeakFrequency(study.peaks!, [2, 50]).estimates.map((e) =>
      simulate(study, e.dischargeM3s, 0.038, 102.45),
    )
    expect(high.result!.wetAreaM2).toBeGreaterThan(low.result!.wetAreaM2)
    const exposure = screenInfrastructure(flow, study.assets, high.result!.depthM)
    expect(exposure[0].crossings).toHaveLength(1)
    expect(exposure[3].maxDepthM).toBeGreaterThan(0)
    expect(exposure[4].maxDepthM).toBe(0)
    const saved = resultsFile({
      study,
      flow,
      exposure,
      outlet,
      roughness: 0.038,
      tailwaterM: 102.45,
      period: 50,
      thresholdM2: study.thresholdM2,
      flood: high,
    })
    expect(readStudy(saved)).toMatchObject({ periodYears: 50, outlet })
    expect(JSON.parse(saved).analysis.hydraulic.depthM.length).toBe(study.grid.width * study.grid.height)
    expect(simulate(study, 25, 0.04, 700).result).toBeUndefined()
  })
  it('rejects excessive grids, bad elevations and duplicate assets', () => {
    const study = teachingValley()
    for (const extra of [
      { grid: { ...study.grid, width: 500 } },
      { grid: { ...study.grid, elevationM: [3] } },
      { assets: [study.assets[0], study.assets[0]] },
    ]) {
      expect(() => readStudy(JSON.stringify({ ...study, ...extra }))).toThrow()
    }
  })
  it('keeps the terrain read bounded and round-trips projected coordinates', async () => {
    const center: [number, number] = [-122.441, 52.505]
    const { range, origin } = terrainWindow(center)
    expect(range.tileCount).toBeLessThanOrEqual(4)
    const grid = new ElevationGrid(range)
    const control = new AbortController()
    const failed = () => Promise.resolve({ grid, missingTileCount: 1 })
    await expect(terrainStudy(center, control.signal, failed)).rejects.toThrow('Incomplete')
    grid.elevationAtWorldPixel = (_x, y) => 1000 - (y - origin.pixelY)
    const study = await terrainStudy(center, control.signal, async () => ({ grid, missingTileCount: 0 }))
    const { cellM } = study.grid
    const coords = worldPixelToLngLat(origin.pixelX + 8.5, origin.pixelY + 15.5, origin.zoom)
    const [site] = projectAssets(
      study,
      JSON.stringify({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: coords }, properties: { name: 'A' } }],
      }),
    )
    expect(site.path[0][0]).toBeCloseTo(8.5 * cellM)
    const exported = streamsGeoJSON(
      study,
      [{ cells: [15 * 224 + 8, 16 * 224 + 8], order: 1 }],
      drainage(study, study.thresholdM2).flow,
    )
    expect(exported.features[0].geometry.coordinates[0].slice(0, 2)).toEqual(coords)
    expect(exported.features[0].properties).toMatchObject({ edgeAffected: true, upstreamKm2: null })
    expect(simulate(study, 30, 0.04, 900).result).toBeUndefined()
    expect(() => readStudy(JSON.stringify({ ...study, reach: teachingValley().reach }))).toThrow('restricted')
  })
})
