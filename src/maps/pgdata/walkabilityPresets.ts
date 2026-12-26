import {
  HEATMAP_OPTIONS,
  HEATMAP_REPORT_FIDELITY_OPTIONS,
  WALKABILITY_FACTOR_GROUPS,
  normalizeHeatmapOptions,
  type HeatmapOptionState,
  type HeatmapFactorWeightState,
} from './walkabilityFactors'

/** The shipped grids in plain words. Their manifest names them by the study's factor codes. */
const GRID_NAMES: Record<string, string> = {
  full: 'Full source model',
  no_gtfs_hf: 'Without the frequent transit bonus',
  narrow_civic: 'Closest civic facilities only',
  narrow_growth: 'Closest growth areas only',
  report_fidelity: 'Report fidelity',
  rf_drop_f0: 'Report fidelity, without crosswalks',
  rf_drop_c0: 'Report fidelity, without daycares',
  rf_drop_f8: 'Report fidelity, without intercity bus',
  rf_drop_supp_poi: 'Report fidelity, without extra housing and entertainment',
  rf_tight_buffer_10m: 'Report fidelity, 10 m around areas',
  most_conservative: 'Most conservative',
}
export const walkabilityGridName = (grid: { key: string; label: string }) => GRID_NAMES[grid.key] ?? grid.label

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
