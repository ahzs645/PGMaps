import {
  HEATMAP_OPTIONS,
  HEATMAP_REPORT_FIDELITY_OPTIONS,
  WALKABILITY_FACTOR_GROUPS,
  normalizeHeatmapOptions,
  type HeatmapOptionState,
  type HeatmapFactorWeightState,
} from './walkabilityFactors'

export const WALKABILITY_MODEL_PRESETS: Array<{
  key: string
  label: string
  description: string
  options: HeatmapOptionState
  weights?: Partial<HeatmapFactorWeightState>
}> = [
  {
    key: 'report',
    label: 'Report fidelity',
    description: 'Closest public-data reconstruction of the Pedestrian Network Study Mobility Index.',
    options: HEATMAP_REPORT_FIDELITY_OPTIONS,
  },
  {
    key: 'full',
    label: 'Full source model',
    description: 'Uses every available public and reconstructed factor without report-fidelity exclusions.',
    options: normalizeHeatmapOptions({
      dropGtfsHf: false,
      narrowCivic: false,
      narrowGrowth: false,
      dropPopAge: false,
      dropF0: false,
      dropC0: false,
      dropF8: false,
      dropSuppPoi: false,
      tightBuffer: false,
    }),
  },
  {
    key: 'access',
    label: 'Access emphasis',
    description: 'Prioritizes community destinations, services, parks, schools, and transit reach.',
    options: HEATMAP_REPORT_FIDELITY_OPTIONS,
    weights: Object.fromEntries(
      WALKABILITY_FACTOR_GROUPS.map((factor) => [
        factor.ref,
        ['Community activities', 'Community facilities', 'Community services', 'Environment mobility'].includes(
          factor.group,
        )
          ? 1.5
          : 0.5,
      ]),
    ),
  },
  {
    key: 'network',
    label: 'Network emphasis',
    description: 'Focuses on crossings, signals, transit corridors, and street-network association.',
    options: normalizeHeatmapOptions({ ...HEATMAP_REPORT_FIDELITY_OPTIONS, dropF0: false }),
    weights: Object.fromEntries(
      WALKABILITY_FACTOR_GROUPS.map((factor) => [
        factor.ref,
        ['Environment mobility', 'Environment routes'].includes(factor.group) ? 1.6 : 0.45,
      ]),
    ),
  },
]

function heatmapOptionsMatch(a: HeatmapOptionState, b: HeatmapOptionState) {
  return HEATMAP_OPTIONS.every((option) => a[option.key] === b[option.key])
}

function heatmapWeightsMatch(
  current: HeatmapFactorWeightState,
  expected: Partial<HeatmapFactorWeightState> | undefined,
) {
  return WALKABILITY_FACTOR_GROUPS.every((factor) => {
    const currentValue = Number(current[factor.ref] ?? 1)
    const expectedValue = Number(expected?.[factor.ref] ?? 1)
    return Math.abs(currentValue - expectedValue) < 0.001
  })
}

export function activeWalkabilityPreset(walkability: {
  heatmapOptionState: HeatmapOptionState
  heatmapFactorWeights: HeatmapFactorWeightState
}) {
  return (
    WALKABILITY_MODEL_PRESETS.find(
      (preset) =>
        heatmapOptionsMatch(walkability.heatmapOptionState, preset.options) &&
        heatmapWeightsMatch(walkability.heatmapFactorWeights, preset.weights),
    ) ?? null
  )
}
