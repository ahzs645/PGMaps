/**
 * BC VRI rank-1 volume over any area: every inventory polygon touching it (read by the area's own
 * polygons, paged, `wfsReads.ts`), clipped to it in BC Albers, and summed as Σ(piece ha × m³/ha)
 * under the shared rules (`inventoryDensity`, `vriVolume.ts`). A null stays a null: ground the
 * inventory leaves without a value is missing, never zero; ground a rule leaves out is listed with
 * the volume the inventory records there. A smaller area does not make VRI finer: each piece keeps
 * its whole stand's density. DOM free; `fetch` is passed in.
 */
import { area, intersection, SQ_M_PER_HA, toAlbers, toLngLat, type Shape } from '@/lib/geo/albersOverlay'
import { clampVegetationBounds, MAX_VEGETATION_FEATURES } from '@/lib/forestry/bcVegetationWfs'
import { readAcrossParts, TOGETHER, wfsRead, type Fetch, type RawFeature } from '@/lib/forestry/wfsReads'
import {
  inventoryDensity,
  parseVriVolumeProperties,
  vriUtilizationFor,
  type VriDensityResult,
  type VriVolumeAttributes,
  type VriVolumeRules,
} from '@/lib/forestry/vriVolume'
import type { VolumeEstimate, VolumeExclusion } from './types'

export const VRI_LAYER = 'pub:WHSE_FOREST_VEGETATION.VEG_COMP_LYR_R1_POLY'
export const VRI_SOURCE =
  'BC VRI rank-1 (VEG_COMP_LYR_R1_POLY), Forest Analysis and Inventory Branch, Open Government Licence – BC'

/** The fields the volume needs, and no more. */
export const VRI_AREA_FIELDS = [
  'GEOMETRY',
  'FEATURE_ID',
  'BCLCS_LEVEL_2',
  'REFERENCE_YEAR',
  'INTERPRETATION_DATE',
  'PROJECTED_DATE',
  'BASAL_AREA',
  'VRI_LIVE_STEMS_PER_HA',
  'PROJ_HEIGHT_1',
  'PROJ_AGE_1',
  'CROWN_CLOSURE',
  'SPECIES_CD_1',
  'LIVE_STAND_VOLUME_125',
  'LIVE_STAND_VOLUME_175',
  'LIVE_STAND_VOLUME_225',
  'DEAD_STAND_VOLUME_125',
  'DEAD_STAND_VOLUME_175',
  'DEAD_STAND_VOLUME_225',
  'EARLIEST_NONLOGGING_DIST_TYPE',
  'EARLIEST_NONLOGGING_DIST_DATE',
] as const

/** Inventory polygons one area reads at most; more is a truncated read, said so. */
export const VRI_AREA_MAX_FEATURES = 6000

/** Every VRI polygon touching the area, once each, and whether the read stopped at the cap. */
export async function readVriForArea(
  shape: Shape,
  fetch: Fetch,
  {
    signal,
    onPage,
    fields = VRI_AREA_FIELDS,
  }: {
    signal?: AbortSignal
    onPage?: (count: number) => void
    /** The attributes to ask for, when one read serves more than the volume. */
    fields?: readonly string[]
  } = {},
): Promise<{ features: RawFeature[]; truncated: boolean }> {
  let truncated = false
  const features = await readAcrossParts(
    shape,
    async (filter, seen) => {
      const read = await wfsRead({
        fetch,
        signal,
        layer: VRI_LAYER,
        filter,
        propertyName: fields.join(','),
        sortBy: 'FEATURE_ID',
        cap: Math.max(1, VRI_AREA_MAX_FEATURES - seen),
        onPage: (count) => onPage?.(seen + count),
      })
      truncated ||= read.truncated
      return read.features
    },
    'GEOMETRY',
    (f) => String(f.properties?.FEATURE_ID ?? f.id),
    false,
    TOGETHER,
  )
  return { features, truncated }
}

export interface VriPiece {
  featureId: string
  /** The part of the inventory polygon inside the area, WGS84. */
  geometry: Shape
  areaHa: number
  attributes: VriVolumeAttributes
}

/** Each inventory polygon's part inside the area, and the area's own size, in EPSG:3005 hectares. */
export function clipVriToArea(shape: Shape, features: readonly RawFeature[]) {
  const target = toAlbers(shape)
  const areaHa = area(target) / SQ_M_PER_HA
  const pieces: VriPiece[] = []
  for (const f of features) {
    const g = f.geometry
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) continue
    const inside = intersection(target, toAlbers(g))
    if (!inside) continue
    pieces.push({
      featureId: String(f.properties?.FEATURE_ID ?? f.id ?? ''),
      geometry: toLngLat(inside),
      areaHa: area(inside) / SQ_M_PER_HA,
      attributes: parseVriVolumeProperties(f.properties ?? {}),
    })
  }
  return { pieces, areaHa }
}

export interface VriPieceResult extends VriPiece {
  result: VriDensityResult
}

const ruleWords = (rules: VriVolumeRules) => {
  const utilization =
    rules.utilization === 'species' ? 'by species (pine 12.5 cm, others 17.5 cm)' : `${rules.utilization / 10} cm`
  const dead =
    rules.dead === 'none'
      ? 'live only'
      : rules.dead === 'full'
        ? 'live + reported dead'
        : 'live + dead on a shelf-life scenario'
  return `Net merchantable volume (VRI), ${utilization} DBH utilization, ${dead}${rules.minAge > 0 ? `, stands ${rules.minAge} years and older` : ''}; decay, waste and breakage already deducted`
}

/** The VRI estimate over the area under the rules, with each piece's own result. */
export function vriEstimate<P extends Pick<VriPiece, 'areaHa' | 'attributes'>>(
  pieces: readonly P[],
  areaHa: number,
  rules: VriVolumeRules,
  { truncated = false }: { truncated?: boolean } = {},
): { estimate: VolumeEstimate; pieces: (P & { result: VriDensityResult })[] } {
  const results = pieces.map((p) => ({ ...p, result: inventoryDensity(p.attributes, rules) }))
  let totalM3 = 0,
    supportedHa = 0,
    mappedHa = 0,
    unknownHa = 0,
    deadUnreportedHa = 0,
    assumedDeathHa = 0
  const excluded = new Map<string, VolumeExclusion>()
  const exclude = (label: string, ha: number, m3: number | null) => {
    const row = excluded.get(label) ?? { label, ha: 0, m3: null }
    row.ha += ha
    if (m3 !== null) row.m3 = (row.m3 ?? 0) + m3
    excluded.set(label, row)
  }
  for (const p of results) {
    mappedHa += p.areaHa
    const { result } = p
    if (result.density !== null) {
      totalM3 += result.density * p.areaHa
      supportedHa += p.areaHa
      if (result.status.startsWith('Known live volume only')) deadUnreportedHa += p.areaHa
      if (result.assumedDeathYears) assumedDeathHa += p.areaHa
      continue
    }
    // What the inventory records here, at the chosen utilization, though a rule leaves it out.
    const utilization = vriUtilizationFor(p.attributes.speciesCode, rules.utilization)
    const recorded = utilization !== null ? p.attributes.live[utilization] : null
    const m3 = recorded !== null ? recorded * p.areaHa : null
    if (result.status === 'Non-treed inventory polygon')
      exclude(
        recorded ? 'Non-treed inventory with recorded volume' : 'Non-treed (no volume recorded)',
        p.areaHa,
        recorded ? m3 : null,
      )
    else if (result.status === 'Excluded by age filter') exclude(`Younger than ${rules.minAge} years`, p.areaHa, m3)
    else {
      // Treed, but no value at this utilization, or no age where an age filter needs one: missing.
      unknownHa += p.areaHa
    }
  }
  const unmappedHa = Math.max(0, areaHa - mappedHa)
  const partial: string[] = []
  if (deadUnreportedHa > 0.005)
    partial.push(
      `Dead volume is unreported on ${deadUnreportedHa.toFixed(2)} ha: live volume only there, a partial sum.`,
    )
  if (assumedDeathHa > 0.005)
    partial.push(`On ${assumedDeathHa.toFixed(2)} ha the year of death is assumed (no disturbance date).`)
  if (truncated) partial.push('The inventory read stopped at its cap: part of the area was not read.')
  const dates = [
    ...new Set(results.map((p) => p.attributes.projectedDate?.slice(0, 10)).filter(Boolean) as string[]),
  ].sort()
  return {
    pieces: results,
    estimate: {
      methodId: 'bc_vri_volume_lookup',
      label: 'BC VRI published volume',
      quantity: 'net-inventory',
      definition: ruleWords(rules),
      evidence: 'inventory',
      totalM3: supportedHa > 0 ? totalM3 : null,
      supportedHa,
      areaHa,
      missingHa: unmappedHa + unknownHa,
      excluded: [...excluded.values()].sort((a, b) => b.ha - a.ha),
      partial,
      dates: dates.map((d) => `Projected to ${d}`),
      source: VRI_SOURCE,
    },
  }
}

/**
 * Every VRI polygon in a view, for the density map: a BBOX read (longitude first in CQL, as the
 * shared rule has it), the box clamped to `clampVegetationBounds` and the answer to
 * `MAX_VEGETATION_FEATURES`. A view map, not a total: its edges cut stands, so nothing is summed.
 */
export async function readVriForView(
  bounds: [number, number, number, number],
  fetch: Fetch,
  { signal }: { signal?: AbortSignal } = {},
) {
  const [w, s, e, n] = clampVegetationBounds(bounds)
  return wfsRead({
    fetch,
    signal,
    layer: VRI_LAYER,
    filter: `BBOX(GEOMETRY,${w},${s},${e},${n},'EPSG:4326')`,
    propertyName: VRI_AREA_FIELDS.join(','),
    sortBy: 'FEATURE_ID',
    cap: MAX_VEGETATION_FEATURES,
  })
}

/** Inventory polygons as a density map: each with its m³/ha under the rules, or null. */
export function vriDensityFeatures(
  features: readonly RawFeature[],
  rules: VriVolumeRules,
): GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon> {
  return {
    type: 'FeatureCollection',
    features: features.flatMap((f) => {
      const g = f.geometry
      if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) return []
      const attributes = parseVriVolumeProperties(f.properties ?? {})
      const result = inventoryDensity(attributes, rules)
      return [
        {
          type: 'Feature' as const,
          geometry: g,
          properties: {
            id: attributes.featureId,
            density: result.density,
            status: result.status,
            species: attributes.speciesCode,
            age: attributes.ageYears,
          },
        },
      ]
    }),
  }
}
