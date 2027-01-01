import { readFileSync } from 'node:fs'
import initSqlJs from 'sql.js'
import { describe, expect, it } from 'vitest'
import { DEFAULT_DISTURBANCE_REPORT_OPTIONS, castorDisturbanceReport, disturbanceRun } from './disturbanceReport'
import { runCastor } from './engine'
import { castorConfig, importCastorSqlite } from './inputs'

const sample = readFileSync(new URL('../../../public/data/forestry-castor/simple_castordb.sqlite', import.meta.url))

describe('disturbance indicators on the upstream dataCastor sample', () => {
  it('counts treed area from the treed column and follows harvest and road recovery through a run', async () => {
    const sqlite = await initSqlJs({
      wasmBinary: new Uint8Array(
        readFileSync(new URL('../../../node_modules/sql.js/dist/sql-wasm.wasm', import.meta.url)),
      ).buffer,
    })
    const project = await importCastorSqlite(new Uint8Array(sample).buffer, 'Original sample', sqlite)
    // Every sample cell has treed = 1 (independently: SELECT sum(treed) FROM pixels → 10000).
    expect(project.pixels.every((pixel) => pixel.attributes?.treed === 1)).toBe(true)
    // An illustrative spur road along the grid's 50th row, built at the start: roadtype 1, roadstatus 0.
    for (const pixel of project.pixels)
      if (pixel.gridIndex! >= 4900 && pixel.gridIndex! < 5000)
        pixel.attributes = { ...pixel.attributes, roadtype: 1, roadstatus: 0 }
    project.harvestFlows = [1, 2, 3, 4].map((period) => ({
      id: `live-${period}`,
      compartment: 'all',
      period,
      targetM3: 50000,
      type: 'live' as const,
    }))
    const result = runCastor(project, castorConfig(project, { periods: 4, stepYears: 10 }))
    const report = castorDisturbanceReport(disturbanceRun(result, project), {
      ...DEFAULT_DISTURBANCE_REPORT_OPTIONS,
      habitatZone: 'zone1',
      recoveryYears: 30,
    })
    // After the road recovers no road is left, and fireCastor's escape model has no road distance.
    expect(report.notes).toHaveLength(1)
    expect(report.notes[0]).toMatch(/escape probability needs a distance/)
    const byPeriod = new Map(report.rows.map((row) => [row.period, row]))
    expect(byPeriod.size).toBe(5)
    for (const row of byPeriod.values()) {
      expect(row.totalArea).toBe(10000)
      expect(row.compartment).toBe('all')
      expect(row.criticalHabitat).toBe('1')
    }
    // The road is one 100-cell row until it recovers (elapsed - 0 < 30): periods 0–2 at 0, 10 and 20 years.
    expect([0, 1, 2, 3, 4].map((period) => byPeriod.get(period)!.road50)).toEqual([100, 100, 100, 0, 0])
    // 250 m: the road row and two rows either side (2 × 100 m and 2.5 not reached) = 5 rows.
    expect(byPeriod.get(0)!.road250).toBe(500)
    // Placeholder block ids ('pixel-N') are not blocks: only harvested cells count as cutblocks.
    const harvestedCells = new Set(result.harvestPixelList.map((row) => row.pixelId)).size
    expect(harvestedCells).toBeGreaterThan(0)
    expect(byPeriod.get(0)!.cut80).toBe(0)
    expect(byPeriod.get(4)!.cut80).toBe(harvestedCells)
    expect(byPeriod.get(4)!.c40r500).toBeGreaterThanOrEqual(byPeriod.get(4)!.cut40)
    expect(byPeriod.get(0)!.meanEscape).toBeGreaterThan(0)
    expect(byPeriod.get(4)!.meanEscape).toBeNull()

    // A permanent road (roadtype 0): harvest turns stands into young, open vegetation (class 4),
    // which the escape model scores higher than the stocked conifer it replaces.
    for (const pixel of project.pixels)
      if (pixel.attributes?.roadtype === 1) pixel.attributes = { ...pixel.attributes, roadtype: 0 }
    const escapeAt = (flows: typeof project.harvestFlows) => {
      const run = runCastor({ ...project, harvestFlows: flows }, castorConfig(project, { periods: 4, stepYears: 10 }))
      const rows = castorDisturbanceReport(disturbanceRun(run, project), DEFAULT_DISTURBANCE_REPORT_OPTIONS).rows
      return rows.find((row) => row.period === 4)!.meanEscape!
    }
    const harvested = escapeAt(project.harvestFlows)
    const unharvested = escapeAt([])
    expect(harvested).toBeGreaterThan(unharvested)
    expect(unharvested).toBeGreaterThan(0.05)
    expect(harvested).toBeLessThan(0.95)
  }, 60_000)
})
