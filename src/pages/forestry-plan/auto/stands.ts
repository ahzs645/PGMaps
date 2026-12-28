/** The stands on a block a planner often draws out, from the forest inventory. DOM- and network-free. */
import { area, manyUnion, SQ_M_PER_HA, toAlbers, toLngLat } from '@/lib/geo/albersOverlay'
import { timberClass } from '@/lib/forestry/openGround/classes'
import type { VriPiece } from '@/lib/forestry/timberVolume/vriArea'
import type { RawFeature } from '@/lib/forestry/wfsReads'
import type { StandFacts } from './facts'

export const STAND_FIELDS = ['BCLCS_LEVEL_3', 'SOIL_MOISTURE_REGIME_1'] as const
/** The inventory calls the ground wetland, or its soil is wet all year (moisture regime 7 or 8). */
const isWet = (p: Record<string, unknown>) =>
  p.BCLCS_LEVEL_3 === 'W' || ['7', '8'].includes(String(p.SOIL_MOISTURE_REGIME_1 ?? '').trim())
const isLeafy = (p: Record<string, unknown>) => timberClass(p) === 3

export function standsOf(pieces: readonly VriPiece[], features: readonly RawFeature[]): StandFacts {
  const of = new Map(features.map((f) => [String(f.properties.FEATURE_ID), f.properties]))
  const joined = (is: (p: Record<string, unknown>) => boolean) => {
    const g = manyUnion(pieces.filter((p) => is(of.get(p.featureId) ?? {})).map((p) => toAlbers(p.geometry)))
    return { ha: area(g) / SQ_M_PER_HA, shape: g ? toLngLat(g) : undefined }
  }
  const [leafy, wet] = [joined(isLeafy), joined(isWet)]
  return {
    leafyHa: leafy.ha,
    ...(leafy.shape ? { leafy: leafy.shape } : {}),
    wetHa: wet.ha,
    ...(wet.shape ? { wet: wet.shape } : {}),
  }
}
