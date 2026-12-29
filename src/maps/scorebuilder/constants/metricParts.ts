import type { ScoreMetricKey } from '../types'
import { AREA_MEASURE_PARTS } from './areaMeasureMetrics'

/**
 * The metrics that are worked out from other metrics (`useScoreBuilderMetricRows.ts`), and which ones.
 * An equation that weighs a composite and one of its parts counts that part twice.
 */
export const METRIC_PARTS: Readonly<Partial<Record<ScoreMetricKey, readonly ScoreMetricKey[]>>> = {
  serviceAccessComposite: ['parkWalk10Access', 'parkWalk20Access', 'coolingWalk15Access', 'frequentTransitStopAccess'],
  parkTransit20Access: ['parkWalk20Access', 'frequentTransitStopAccess'],
  shadeGap: ['canopyProxyRatio', 'coolingWalk15Access', 'cimdComposite'],
  cimdComposite: [
    'cimdResidentialInstability',
    'cimdEconomicDependency',
    'cimdSituationalVulnerability',
    'cimdEthnoCulturalComposition',
  ],
  ...AREA_MEASURE_PARTS,
}
