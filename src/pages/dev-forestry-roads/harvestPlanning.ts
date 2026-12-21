import type { RoadProject } from './types'
import { DEFAULT_LANDING_OPTIONS, validateLandingOptions } from './landingSites'
import { MAX_VOLUME_PER_HA } from './cableVolume'

export interface HarvestPlanning {
  blockId: string
  machine: 'skidder' | 'forwarder' | 'cable' | 'mixed'
  targetUnit: 'ha' | 'm3' | 'percent'
  target: number
  density: number | null
  /** Overlay harvest polygons, first listed wins. Blank base density leaves gaps unknown. */
  areas: { id: string; density: number }[]
  widthM: number
  lengthM: number
  maxMeanSlopePercent: number
  maintenance: number | null
  deactivation: number | null
  extraction: number | null
  deckCost: number | null
  sightM: number
  radiusM: number
  hostWidthM: number
  flareM: number
  flareCost: number | null
  matchM: number
  spurs: boolean
}

export function defaultHarvestPlanning(blockId: string, project: Pick<RoadProject, 'settings'>): HarvestPlanning {
  const { widthM, lengthM, maxMeanSlopePercent } = DEFAULT_LANDING_OPTIONS
  return {
    blockId,
    machine: 'skidder',
    targetUnit: 'percent',
    target: 90,
    density: null,
    areas: [],
    widthM,
    lengthM,
    maxMeanSlopePercent,
    maintenance: null,
    deactivation: null,
    extraction: null,
    deckCost: null,
    sightM: 50,
    radiusM: Math.min(200, Math.max(3, project.settings.minRadius)),
    hostWidthM: 8,
    flareM: 0,
    flareCost: null,
    matchM: 0.25,
    spurs: false,
  }
}

export function parseHarvestPlanning(raw: unknown): HarvestPlanning {
  const p = raw as HarvestPlanning
  const id = (s: string) => typeof s === 'string' && !!s.trim() && s.length <= 200
  const n = (value: number, min = 0, max = 1e9) => Number.isFinite(value) && value >= min && value <= max
  if (
    !p ||
    !id(p.blockId) ||
    !['skidder', 'forwarder', 'cable', 'mixed'].includes(p.machine) ||
    !['ha', 'm3', 'percent'].includes(p.targetUnit) ||
    !n(p.target, 0.01, p.targetUnit === 'percent' ? 100 : 1e9) ||
    !n(p.sightM, 1, 500) ||
    !n(p.radiusM, 3, 200) ||
    !n(p.hostWidthM, 1, 60) ||
    !n(p.flareM, 0, 100) ||
    !n(p.matchM, 0, 10) ||
    typeof p.spurs !== 'boolean' ||
    (p.density !== null && !n(p.density, 0, MAX_VOLUME_PER_HA)) ||
    ![p.maintenance, p.deactivation, p.extraction, p.flareCost, p.deckCost].every((v) => v === null || n(v)) ||
    !Array.isArray(p.areas) ||
    p.areas.length > 100 ||
    p.areas.some((a) => !a || !id(a.id) || !n(a.density, 0, MAX_VOLUME_PER_HA)) ||
    new Set(p.areas.map((a) => a.id)).size !== p.areas.length
  )
    throw Error('Check harvest targets, deck dimensions, truck limits, volume areas and rates.')
  validateLandingOptions({
    ...DEFAULT_LANDING_OPTIONS,
    widthM: p.widthM,
    lengthM: p.lengthM,
    maxMeanSlopePercent: p.maxMeanSlopePercent,
  })
  const {
    blockId,
    machine,
    targetUnit,
    target,
    density,
    widthM,
    lengthM,
    maxMeanSlopePercent,
    maintenance,
    deactivation,
    extraction,
    deckCost,
    sightM,
    radiusM,
    hostWidthM,
    flareM,
    flareCost,
    matchM,
    spurs,
  } = p
  return {
    blockId,
    machine,
    targetUnit,
    target,
    density,
    areas: p.areas.map(({ id, density }) => ({ id, density })),
    widthM,
    lengthM,
    maxMeanSlopePercent,
    maintenance,
    deactivation,
    extraction,
    deckCost,
    sightM,
    radiusM,
    hostWidthM,
    flareM,
    flareCost,
    matchM,
    spurs,
  }
}
