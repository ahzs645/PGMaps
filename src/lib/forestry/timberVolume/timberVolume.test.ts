import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { joinShapes, type Shape } from '@/lib/geo/albersOverlay'
import { VRI_BASELINE_RULES } from '@/lib/forestry/vriVolume'
import type { RawFeature } from '@/lib/forestry/wfsReads'
import type { RasterWindow } from '@/lib/rasterSources/window'
import { commonFootprint } from './compare'
import { bestAvailable, methodStates, setAsideReason, VOLUME_METHODS } from './methods'
import { polygonEstimate, volumeFieldCandidates } from './polygonArea'
import { biomassToVolumeScale, rasterEstimate } from './rasterArea'
import { estimateCoverage, estimateDensity, type VolumeEstimate } from './types'
import { clipVriToArea, readVriForArea, vriEstimate } from './vriArea'

/** Read, not imported: a JSON module of this size costs `tsc -b` its memory (AGENTS.md, Traps anywhere). */
const readJson = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T
const saved = readJson<{
  bounds: [number, number, number, number]
  stands: { features: { geometry: GeoJSON.Geometry }[] }
}>('../../../pages/dev-lidar/volume/vri.generated.json')
const response = readJson<{ features: unknown[] }>('./fixtures/vri-093g086.json')

/** The 093G086 volume example's supported footprint: the union of its saved VRI pieces. */
const footprint = joinShapes(saved.stands.features.map((f) => f.geometry as Shape))
const features = response.features as unknown as RawFeature[]

describe('VRI over an area (093G086 example, against the research package)', () => {
  const { pieces, areaHa } = clipVriToArea(footprint, features)

  it('clips the 40 inventory polygons to the footprint as the package did', () => {
    expect(pieces).toHaveLength(30)
    expect(areaHa).toBeCloseTo(228.1697, 2)
    expect(pieces.reduce((s, p) => s + p.areaHa, 0)).toBeCloseTo(228.1697, 2)
  })

  it('sums net live volume on treed ground at each utilization, and leaves 22.5 cm unavailable', () => {
    const at = (utilization: 125 | 175 | 225) =>
      vriEstimate(pieces, areaHa, { ...VRI_BASELINE_RULES, utilization }).estimate
    const e175 = at(175)
    expect(e175.totalM3).toBeCloseTo(36_795.9, 0)
    expect(e175.supportedHa).toBeCloseTo(169.3886, 2)
    expect(estimateDensity(e175)).toBeCloseTo(217.23, 1)
    expect(at(125).totalM3).toBeCloseTo(37_036.36, 0)
    const e225 = at(225)
    expect(e225.totalM3).toBeNull()
    expect(e225.missingHa).toBeCloseTo(169.3886, 2)
  })

  it('lists the non-treed ground that still records volume, never adding it in', () => {
    const { estimate } = vriEstimate(pieces, areaHa, VRI_BASELINE_RULES)
    const withVolume = estimate.excluded.find((x) => x.label === 'Non-treed inventory with recorded volume')!
    expect(withVolume.m3).toBeCloseTo(194.19, 1)
    const treedAndNot = estimate.supportedHa + estimate.excluded.reduce((s, x) => s + x.ha, 0)
    expect(treedAndNot).toBeCloseTo(areaHa, 2)
    expect(estimate.dates).toEqual(['Projected to 2025-12-31'])
  })

  it('says dead volume is a partial sum where the inventory leaves it unreported', () => {
    const { estimate } = vriEstimate(pieces, areaHa, { ...VRI_BASELINE_RULES, dead: 'full' })
    expect(estimate.partial.join(' ')).toMatch(/Dead volume is unreported on 168\.\d\d ha/)
    expect(estimate.totalM3! - 36_795.9).toBeGreaterThan(0)
    expect(estimate.totalM3! - 36_795.9).toBeLessThan(40)
  })
})

describe('reading VRI for an area', () => {
  it('asks DataBC by the area’s own polygon, pages, and keeps each record once', async () => {
    const bodies: string[] = []
    const fetch = async (_url: string, init?: { body?: string }) => {
      bodies.push(init?.body ?? '')
      return { ok: true, status: 200, json: async () => ({ features: features.slice(0, 3) }) }
    }
    const { features: read, truncated } = await readVriForArea(footprint, fetch)
    expect(read).toHaveLength(3)
    expect(truncated).toBe(false)
    const body = new URLSearchParams(bodies[0])
    expect(body.get('CQL_FILTER')).toMatch(/^INTERSECTS\(GEOMETRY,SRID=4326;(MULTI)?POLYGON/)
    expect(body.get('propertyName')).toContain('LIVE_STAND_VOLUME_175')
  })
})

/** A WGS84 grid over the footprint, every cell `value`, for raster tests. */
function gridOver(value: number, cellDeg = 0.0005): RasterWindow {
  const [w, s, e, n] = saved.bounds
  const width = Math.ceil((e - w) / cellDeg) + 2,
    height = Math.ceil((n - s) / cellDeg) + 2
  return {
    epsg: 4326,
    corner: [w - cellDeg, n + cellDeg],
    cell: [cellDeg, -cellDeg],
    width,
    height,
    data: new Float32Array(width * height).fill(value),
    nodata: null,
    overview: 0,
    sources: ['test'],
  }
}

describe('a volume raster over an area', () => {
  it('sums value × cell ground by cell centre, and counts no-data as missing', () => {
    const e = rasterEstimate([gridOver(200)], footprint, {
      methodId: 'nrcan_ntems_gsv_2022',
      label: 'NTEMS',
      quantity: 'gross-stem',
      definition: 'Gross stem',
      evidence: 'national',
      source: 'test',
    })
    expect(e.supportedHa).toBeGreaterThan(220)
    expect(e.supportedHa).toBeLessThan(236)
    expect(estimateDensity(e)).toBeCloseTo(200, 6)
    const holes = gridOver(200)
    holes.data.fill(-9999, 0, Math.floor(holes.data.length / 2))
    holes.nodata = -9999
    const half = rasterEstimate([holes], footprint, { ...e, scale: 1, methodId: e.methodId, source: 'x' })
    expect(half.supportedHa).toBeLessThan(e.supportedHa)
    expect(half.missingHa).toBeGreaterThan(50)
  })

  it('counts ground two overlapping windows share once', () => {
    const one = rasterEstimate([gridOver(200)], footprint, {
      methodId: 'x',
      label: 'x',
      quantity: 'gross-stem',
      definition: '',
      evidence: 'national',
      source: 'test',
    })
    const twice = rasterEstimate([gridOver(200), gridOver(200)], footprint, {
      methodId: 'x',
      label: 'x',
      quantity: 'gross-stem',
      definition: '',
      evidence: 'national',
      source: 'test',
    })
    expect(twice.supportedHa).toBeCloseTo(one.supportedHa, 6)
    expect(twice.totalM3!).toBeCloseTo(one.totalM3!, 6)
  })

  it('turns biomass into stem volume only on stated factors', () => {
    expect(biomassToVolumeScale(0.7, 0.4)).toBeCloseTo(1.75, 9)
    expect(() => biomassToVolumeScale(1.4, 0.4)).toThrow(/stem fraction/)
  })

  it('compares VRI and a raster on the ground both cover', () => {
    const { pieces } = clipVriToArea(footprint, features)
    const { pieces: results } = vriEstimate(pieces, 228.17, VRI_BASELINE_RULES)
    const common = commonFootprint(
      results.map((p) => ({ geometry: p.geometry, density: p.result.density })),
      [gridOver(100)],
      footprint,
    )
    // Only treed ground has a VRI density: about 169 ha of the 228.
    expect(common.ha).toBeGreaterThan(160)
    expect(common.ha).toBeLessThan(178)
    expect(common.rasterM3 / common.ha).toBeCloseTo(100, 6)
    expect(common.polygonM3 / common.ha).toBeGreaterThan(190)
  })
})

describe('an imported polygon volume layer', () => {
  it('finds the volume field, area-weights it, and counts overlap once', () => {
    const [w, s, e, n] = saved.bounds
    const square = (x0: number, x1: number, vol: number | string | null): GeoJSON.Feature => ({
      type: 'Feature',
      properties: { NAME: 'x', VOL_HA: vol },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [x0, s - 0.01],
            [x1, s - 0.01],
            [x1, n + 0.01],
            [x0, n + 0.01],
            [x0, s - 0.01],
          ],
        ],
      },
    })
    const mid = (w + e) / 2
    const layer = [square(w - 0.01, mid, 300), square(mid - 0.002, e + 0.01, 100), square(w - 0.01, e + 0.01, null)]
    expect(volumeFieldCandidates(layer)[0]).toBe('VOL_HA')
    const { estimate } = polygonEstimate(footprint, layer, 'VOL_HA', {
      label: 'Licensee',
      quantity: 'net-inventory',
      definition: 'x',
      source: 'test',
    })
    expect(estimate.supportedHa).toBeCloseTo(estimate.areaHa, 1)
    expect(estimateDensity(estimate)).toBeGreaterThan(100)
    expect(estimateDensity(estimate)).toBeLessThan(300)
    expect(estimate.partial.join(' ')).toMatch(/overlap was counted once/)
  })
})

describe('choosing the best available figure', () => {
  const base: VolumeEstimate = {
    methodId: 'bc_vri_volume_lookup',
    label: 'VRI',
    quantity: 'net-inventory',
    definition: '',
    evidence: 'inventory',
    totalM3: 1000,
    supportedHa: 90,
    areaHa: 100,
    missingHa: 10,
    excluded: [],
    partial: [],
    dates: [],
    source: '',
  }
  it('leads with a local layer, then VRI, then national, among estimates of the requested quantity', () => {
    const national = {
      ...base,
      methodId: 'nrcan_ntems_gsv_2022',
      label: 'NTEMS',
      evidence: 'national' as const,
      supportedHa: 100,
    }
    const local = { ...base, methodId: 'bc_evri_lefi_volume_import', label: 'LEFI', evidence: 'imported' as const }
    expect(bestAvailable([national, base])!.estimate.label).toBe('VRI')
    expect(bestAvailable([national, base, local])!.estimate.label).toBe('LEFI')
    expect(bestAvailable([national, { ...base, supportedHa: 20, missingHa: 80 }])!.estimate.label).toBe('NTEMS')
    expect(bestAvailable([{ ...base, totalM3: null }])).toBeNull()
    expect(estimateCoverage(base)).toBeCloseTo(0.9)
  })

  it('never leads with a scenario, a file of unnamed definition, or another quantity', () => {
    const scenario = { ...base, label: 'CCI', evidence: 'scenario' as const, quantity: 'biomass-scenario' as const }
    const unnamed = { ...base, label: 'my.tif', evidence: 'imported' as const, quantity: 'unknown' as const }
    const gross = { ...base, label: 'NTEMS', evidence: 'national' as const, quantity: 'gross-stem' as const }
    expect(bestAvailable([scenario])).toBeNull()
    expect(bestAvailable([scenario, unnamed, gross])).toBeNull()
    expect(bestAvailable([unnamed, base])!.estimate.label).toBe('VRI')
    expect(bestAvailable([gross, base], { target: 'gross-stem' })!.estimate.label).toBe('NTEMS')
    expect(setAsideReason(scenario, 'net-inventory')).toMatch(/never the best figure/)
    expect(setAsideReason(unnamed, 'net-inventory')).toMatch(/no volume definition/)
    expect(setAsideReason(gross, 'net-inventory')).toMatch(/measures gross stem/i)
  })

  it('leads with field plots, the more precise field estimate first', () => {
    const u = (seM3: number) => ({ n: 9, seM3, ci95: [0, 0] as [number, number], basis: '' })
    const mean = { ...base, label: 'Plot mean', evidence: 'field' as const, uncertainty: u(400) }
    const corrected = { ...base, label: 'VRI corrected', evidence: 'field' as const, uncertainty: u(150) }
    expect(bestAvailable([base, mean, corrected])!.estimate.label).toBe('VRI corrected')
    expect(bestAvailable([base, mean])!.estimate.label).toBe('Plot mean')
  })

  it('gives every pathway a state', () => {
    const states = methodStates([base])
    expect(states).toHaveLength(VOLUME_METHODS.length)
    expect(states.find((s) => s.method.id === 'bc_vri_volume_lookup')!.status).toBe('partial')
    expect(states.find((s) => s.method.id === 'nrcan_ntems_gsv_2022')!.status).toBe('needs-file')
    expect(states.find((s) => s.method.id === 'bc_vdyp_natural_stands')!.status).toBe('outside')
    expect(states.find((s) => s.method.id === 'meta_wri_chmv2_height')!.status).toBe('needs-calibration')
    const none = methodStates([])
    expect(none.find((s) => s.method.id === 'bc_vri_volume_lookup')!.status).toBe('available')
    expect(methodStates([], { vriFailed: true }).find((s) => s.method.id === 'bc_vri_volume_lookup')!.status).toBe(
      'unavailable',
    )
    expect(methodStates([{ ...base, totalM3: null }]).find((s) => s.method.id === base.methodId)!.status).toBe(
      'no-values',
    )
  })
})
