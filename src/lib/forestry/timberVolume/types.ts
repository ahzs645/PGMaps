/**
 * What a timber volume figure is, said with it: which quantity it estimates, under whose definition,
 * over how much of the area, with what left out. Two figures are compared only with these beside
 * them (`compare.ts`); a total is never stated without its supported area. DOM and network free.
 */

/** The quantity a method estimates. Different quantities are shown side by side, never subtracted. */
export type VolumeQuantity = 'net-inventory' | 'gross-stem' | 'gross-merchantable' | 'biomass-scenario' | 'unknown'

export const QUANTITY_LABELS: Record<VolumeQuantity, string> = {
  'net-inventory': 'Net merchantable volume',
  'gross-stem': 'Gross stem volume',
  'gross-merchantable': 'Gross merchantable volume',
  'biomass-scenario': 'Stem volume from biomass (scenario)',
  unknown: 'Volume, definition not given',
}

/**
 * Where a figure comes from: field plots measured in the area, a file the person brought, a published
 * inventory, a national map, or a stated scenario.
 */
export type VolumeEvidence = 'field' | 'inventory' | 'imported' | 'national' | 'scenario'

export interface VolumeExclusion {
  label: string
  ha: number
  /** Volume the source records on that ground, left out of the total; null where it records none. */
  m3: number | null
}

export interface VolumeEstimate {
  methodId: string
  label: string
  quantity: VolumeQuantity
  /** The utilization, live/dead and deductions, in words. */
  definition: string
  evidence: VolumeEvidence
  /** Volume over the supported area, m³; null where nothing could be summed. */
  totalM3: number | null
  /** Ground inside the area where the method gives a value, ha. */
  supportedHa: number
  /** The area asked about, ha (EPSG:3005). */
  areaHa: number
  /** Ground inside the area with no value: unmapped, no data, or a field the source leaves empty, ha. */
  missingHa: number
  /** Ground left out by a rule, and what the source records there. */
  excluded: VolumeExclusion[]
  /** Parts of the total that are partial, in words (dead volume unreported on most of the area). */
  partial: string[]
  /** Projection, acquisition or interpretation dates of what was summed. */
  dates: string[]
  source: string
  /** A design-based sampling error, for estimates from field plots; absent for a map. */
  uncertainty?: VolumeUncertainty
}

export interface VolumeUncertainty {
  /** Plots behind it. */
  n: number
  /** Standard error of the total, m³. */
  seM3: number
  /** 95% interval of the total (Student's t on n − 1 degrees of freedom), m³. */
  ci95: [number, number]
  /** What the interval assumes, in words. */
  basis: string
}

/** Volume per supported hectare, or null. */
export const estimateDensity = (e: Pick<VolumeEstimate, 'totalM3' | 'supportedHa'>) =>
  e.totalM3 !== null && e.supportedHa > 0 ? e.totalM3 / e.supportedHa : null

/** The share of the area the estimate speaks for: all but its missing ground. Ground it leaves out on purpose (non-treed stands) is known, not missing. */
export const estimateCoverage = (e: Pick<VolumeEstimate, 'missingHa' | 'areaHa'>) =>
  e.areaHa > 0 ? Math.max(0, Math.min(1, 1 - e.missingHa / e.areaHa)) : 0
