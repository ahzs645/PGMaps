/**
 * Fuel types over an area: each VRI polygon typed (`fuelTypeOf`), clipped to the area in BC Albers and its
 * hectares summed by fuel type. Polygons the tool cannot type are counted apart, never folded into a type.
 * DOM and network free.
 */
import type { Polygon } from 'geojson'
import { area, intersection, SQ_M_PER_HA, toAlbers, type Shape } from '@/lib/geo/albersOverlay'
import type { RawFeature } from '@/lib/forestry/wfsReads'
import { fuelTypeOf, type FuelTypeResult, type FuelTypingOptions } from './fuelType'
import { vriFuelTypingInput } from './vri'

export interface TypedStand {
  featureId: string
  geometry: Shape
  result: FuelTypeResult
}

/** Every polygon of a read with its fuel type. */
export function typeStands(features: readonly RawFeature[], options: FuelTypingOptions): TypedStand[] {
  const out: TypedStand[] = []
  for (const f of features) {
    const g = f.geometry
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) continue
    out.push({
      featureId: String(f.properties?.FEATURE_ID ?? f.id ?? ''),
      geometry: g as Shape,
      result: fuelTypeOf(vriFuelTypingInput(f.properties ?? {}), options),
    })
  }
  return out
}

export interface FuelTypeArea {
  /** The fuel type, or the tool's error code for ground it could not type. */
  key: string
  isError: boolean
  areaHa: number
  stands: number
}

export interface FuelTypeSummary {
  /** The area's own hectares. */
  areaHa: number
  /** Hectares the inventory covers inside it. */
  coveredHa: number
  byType: FuelTypeArea[]
}

export const boundsPolygon = ([w, s, e, n]: [number, number, number, number]): Polygon => ({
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

/** Hectares by fuel type inside `shape`, largest first. */
export function summarizeFuelTypes(shape: Shape, stands: readonly TypedStand[]): FuelTypeSummary {
  const target = toAlbers(shape)
  const byKey = new Map<string, FuelTypeArea>()
  let covered = 0
  for (const stand of stands) {
    const inside = intersection(target, toAlbers(stand.geometry))
    const ha = area(inside) / SQ_M_PER_HA
    if (ha <= 0) continue
    covered += ha
    const isError = stand.result.fuelType === null
    const key = stand.result.fuelType ?? (stand.result.error ?? 'error').split(':')[0]
    const entry = byKey.get(key) ?? { key, isError, areaHa: 0, stands: 0 }
    entry.areaHa += ha
    entry.stands += 1
    byKey.set(key, entry)
  }
  return {
    areaHa: area(target) / SQ_M_PER_HA,
    coveredHa: covered,
    byType: [...byKey.values()].sort((a, b) => b.areaHa - a.areaHa),
  }
}

/** A block's fuel types in one line, for its saved check. Ground the inventory does not cover is stated. */
export function fuelTypeText(summary: FuelTypeSummary, { season, asOfYear }: FuelTypingOptions, truncated = false) {
  const ha = (n: number) => n.toFixed(n < 10 ? 2 : 1)
  const missing = summary.areaHa - summary.coveredHa
  return [
    summary.byType.map((t) => `${t.isError ? 'not typed' : t.key} ${ha(t.areaHa)} ha`).join(', ') ||
      'No inventory stands on this block',
    `${season} season, ages to ${asOfYear}`,
    missing > 0.05 && `${ha(missing)} ha without inventory`,
    truncated && 'read stopped at its cap',
    'VRI screening',
  ]
    .filter(Boolean)
    .join(' · ')
}
