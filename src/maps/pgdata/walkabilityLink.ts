import {
  encodeWalkabilitySurfaceTuning,
  parseWalkabilitySurfaceTuning,
  isReportFidelityTuning,
  type WalkabilitySurfaceTuning,
} from '../scorebuilder/lib/walkabilitySurface'
import { WALKABILITY_SCORE_FIELDS } from './walkabilityFactors'

/** Only accept complete canonical tokens. Old links without a model still use the named preset. */
export function readWalkabilityLink(params: URLSearchParams) {
  const raw = params.get('walkabilityModel')
  const parsed = raw && raw.length <= 1024 ? parseWalkabilitySurfaceTuning(raw) : undefined
  return {
    choice: Math.max(0, Object.keys(WALKABILITY_SCORE_FIELDS).indexOf(params.get('walkability') ?? '')),
    enabled: params.get('walkabilityMode') !== 'community',
    variant: params.get('walkabilityHeatmap'),
    tuning: parsed?.enabled && encodeWalkabilitySurfaceTuning(parsed, true) === raw ? parsed : undefined,
  }
}

export function writeWalkabilityModel(params: URLSearchParams, tuning?: WalkabilitySurfaceTuning) {
  const token = tuning && !isReportFidelityTuning(tuning) ? encodeWalkabilitySurfaceTuning(tuning, true) : null
  if (token) params.set('walkabilityModel', token)
  else params.delete('walkabilityModel')
}
