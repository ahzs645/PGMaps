import { scoreRegionRows } from './scoring'
import { scoreRegionRowsWithHealthyPlanPriority } from './healthyPlanPriorityScoring'
import { scoreRegionRowsWithModulePercentiles } from './modulePercentileScoring'
import { scoreRegionRowsWithBcEnviroScreen } from './bcEnviroScreenScoring'

// Both the browser and Field run the published recipe and subsequent edits through this dispatch.
export function scoreProjectRegions(args: Parameters<typeof scoreRegionRows>[0]) {
  const { settings } = args
  switch (settings.aggregation) {
    case 'healthyPlanPairwisePriority':
      return scoreRegionRowsWithHealthyPlanPriority({
        ...args,
        demographicMetricKey: settings.healthyPlanPriority.demographicMetric,
        environmentMetricKey: settings.healthyPlanPriority.environmentMetric,
      })
    case 'modulePercentileRankedSum':
      return scoreRegionRowsWithModulePercentiles(args)
    case 'bcEnviroScreenProduct':
      return scoreRegionRowsWithBcEnviroScreen(args)
    default:
      return scoreRegionRows(args)
  }
}
