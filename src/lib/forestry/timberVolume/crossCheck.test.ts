import { readFileSync } from 'node:fs'
/**
 * The same 093G086 stands through every VRI volume implementation in PGMaps: the timber volume
 * core, the AVAST tool's VRI fill (its own Albers geometry engine and rules) and the LiDAR volume
 * page's saved pieces. They must agree, so an estimate never depends on which tool computed it.
 */
import proj4 from 'proj4'
import { describe, expect, it } from 'vitest'
import { joinShapes, type Shape } from '@/lib/geo/albersOverlay'
import { BC_ALBERS } from '@/lib/geo/projectedCrs'
import {
  inventoryDensity,
  parseVriVolumeProperties,
  VRI_AVAST_RULES,
  VRI_BASELINE_RULES,
} from '@/lib/forestry/vriVolume'
import type { RawFeature } from '@/lib/forestry/wfsReads'
import {
  buildVriIndex,
  vriDensity,
  vriFeaturesFromGeoJson,
  vriFillCandidate,
  vriFillTotals,
} from '@/pages/dev-avast/vriFill'
import { DEFAULT_VRI_RULES } from '@/pages/dev-avast/vriFill'
import { bboxOf, multiPolygonArea, squareMetresToHa, toMultiPolygon } from '@/pages/dev-avast/geometry'
import type { Candidate } from '@/pages/dev-avast/types'
import { vriRows, vriTotals, type VriVolumeData } from '../../../pages/dev-lidar/volume/vri'
import { clipVriToArea, vriEstimate } from './vriArea'

/** Read, not imported: a JSON module of this size costs `tsc -b` its memory (AGENTS.md, Traps anywhere). */
const readJson = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T
const saved = readJson<{
  bounds: [number, number, number, number]
  stands: { features: { geometry: GeoJSON.Geometry }[] }
}>('../../../pages/dev-lidar/volume/vri.generated.json')
const response = readJson<{ features: unknown[] }>('./fixtures/vri-093g086.json')

const footprint = joinShapes(saved.stands.features.map((f) => f.geometry as Shape))
const features = response.features as unknown as RawFeature[]
const toAlbers = proj4('EPSG:4326', BC_ALBERS)
const project = (g: GeoJSON.Geometry): GeoJSON.Geometry => {
  const ring = (r: number[][]) => r.map((p) => toAlbers.forward(p as [number, number]))
  if (g.type === 'Polygon') return { type: 'Polygon', coordinates: g.coordinates.map(ring) }
  if (g.type === 'MultiPolygon') return { type: 'MultiPolygon', coordinates: g.coordinates.map((p) => p.map(ring)) }
  throw Error(g.type)
}
const avastRules = (utilization: 125 | 175, dead: 'none' | 'full', minAge: number) => ({
  ...DEFAULT_VRI_RULES,
  utilization,
  dead,
  minAge,
  applyFactor: false,
})

/** The AVAST tool's VRI fill over a block AVAST does not cover at all: every stand is VRI fill. */
function avastFill(rules: ReturnType<typeof avastRules>) {
  const vri = vriFeaturesFromGeoJson({
    type: 'FeatureCollection',
    features: features.map((f) => ({ ...f, geometry: project(f.geometry as GeoJSON.Geometry) })) as GeoJSON.Feature[],
  })
  const geometry = toMultiPolygon(project(footprint))
  const candidate: Candidate = {
    key: 'k',
    id: '093G086',
    operatingArea: '',
    sourceType: '',
    fieldHa: null,
    geometryHa: squareMetresToHa(multiPolygonArea(geometry)),
    geometry,
    bbox: bboxOf(geometry),
    sourceName: 'test',
  }
  const pieces = vriFillCandidate(candidate, [], buildVriIndex(vri), 0)
  const totals = vriFillTotals(pieces, new Map(vri.map((f) => [f.fid, f])), rules, null).get('k')!
  return { pieces, totals, candidate }
}

describe('one answer from every VRI implementation (093G086)', () => {
  const { pieces, areaHa } = clipVriToArea(footprint, features)

  it('clips to the same ground in the timber volume core and the AVAST engine', () => {
    const avast = avastFill(avastRules(175, 'none', 0))
    expect(avast.candidate.geometryHa).toBeCloseTo(areaHa, 1)
    expect(avast.pieces.reduce((s, p) => s + p.areaHa, 0)).toBeCloseTo(areaHa, 1)
  })

  it('gives the same net live volume at 17.5 and 12.5 cm', () => {
    for (const utilization of [175, 125] as const) {
      const core = vriEstimate(pieces, areaHa, { ...VRI_BASELINE_RULES, utilization }).estimate.totalM3!
      const avast = avastFill(avastRules(utilization, 'none', 0)).totals.uncoveredFillVolume
      const lidarPage = vriTotals(vriRows(saved as unknown as VriVolumeData, { ...VRI_BASELINE_RULES, utilization }))
      expect(Math.abs(avast - core) / core).toBeLessThan(0.001)
      expect(lidarPage.known_net_m3!).toBeCloseTo(core, 0)
    }
  })

  it('reproduces AVAST’s own derivation (17.5 cm, live + dead, 60+ years) stand by stand and in total', () => {
    for (const f of features) {
      const shared = inventoryDensity(
        parseVriVolumeProperties(f.properties as Record<string, unknown>),
        VRI_AVAST_RULES,
      )
      const [avastFeature] = vriFeaturesFromGeoJson({
        type: 'FeatureCollection',
        features: [{ ...f, geometry: project(f.geometry as GeoJSON.Geometry) }] as GeoJSON.Feature[],
      })
      // AVAST counts a missing value as 0 m³/ha; the shared rules keep it missing.
      expect(shared.density ?? 0).toBeCloseTo(vriDensity(avastFeature, avastRules(175, 'full', 60)), 6)
    }
    const core = vriEstimate(pieces, areaHa, VRI_AVAST_RULES).estimate.totalM3!
    const avast = avastFill(avastRules(175, 'full', 60)).totals
    expect(Math.abs(avast.uncoveredFillVolume - core) / core).toBeLessThan(0.001)
  })
})
