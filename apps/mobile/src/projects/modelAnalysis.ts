import { indexExportMetrics } from '@/lib/mapApps/labReport'
import { labExportDetails } from '@/maps/scorebuilder/lib/labs'
import { scoreProjectRegions } from '@/maps/scorebuilder/lib/scoreProjectRegions'
import {
  REFERENCE_PRESET,
  perturbedTrialWeights,
  rankedWithAudit,
  rankedWithConfidence,
  rankForTrials,
  scenarioComparisonOf,
  stressTestSteps,
  type RankRegions,
  type TrialRegion,
} from '@/maps/scorebuilder/lib/scoreTrials'
import { regionGeoJson, scoredRegionsCsv } from '@/maps/scorebuilder/lib/scoredRows'
import type { ClusterExportColumns } from '@/maps/scorebuilder/lib/spatialPatternView'
import type { ScoreBuilderRegion } from '@/maps/scorebuilder/types'
import type { LabInput, LabSelection } from '../maps/labs'
import { modelInput, type Edits, type Model, type Results } from './model'

/** Run only on request. Give Hermes a chance to process cancellation and
 * paint progress between trials, even on the 4,347-region climate models. */
export async function analyseModel(
  model: Model,
  edits: Edits,
  results: Results,
  signal: AbortSignal,
  progress: (completed: number, total: number) => void,
  pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
) {
  if (!results.length || signal.aborted) return
  const input = modelInput(model, edits)
  const { weights, metrics } = input
  const settings = { ...input.settings, sensitivity: true }
  const trials: TrialRegion[][] = []
  const perturbations = perturbedTrialWeights(weights, metrics)
  const total = perturbations.length + metrics.filter((m) => weights[m.key] !== 0).length + 3
  const rank: RankRegions = (weights, method = settings) => rankForTrials({ ...input, weights, settings: method })
  let completed = 0
  progress(0, total)
  await pause()
  if (signal.aborted) return
  const referenceRegionScores = scoreProjectRegions({ ...input, weights: REFERENCE_PRESET.weights })
  const rankedRegions = rankedWithAudit(results, referenceRegionScores)
  for (const altered of perturbations) {
    trials.push(rank(altered).map(({ region, score }) => ({ region, score })))
    progress(++completed, total)
    await pause()
    if (signal.aborted) return
  }
  const run = stressTestSteps({ rankedRegions, trials, weights, settings, metrics, rank })
  let step = run.next()
  while (!step.done) {
    progress(++completed, total)
    await pause()
    if (signal.aborted) return
    step = run.next()
  }
  const scoredRegions = rankedWithConfidence(rankedRegions, step.value)
  const scenario = scenarioComparisonOf({
    label: REFERENCE_PRESET.label,
    referenceRegionScores,
    scoredRegions,
    trials,
    sensitivity: true,
  })
  return { scoredRegions, scenario }
}
export type ModelAnalysis = NonNullable<Awaited<ReturnType<typeof analyseModel>>>

export function lensExport(
  format: 'csv' | 'geojson',
  input: LabInput,
  selection: LabSelection,
  clusters?: ClusterExportColumns | null,
) {
  const { model, kind, spatial } = input
  const density = kind === 'density'
  const keys = density ? [selection.density] : [selection.x, selection.y]
  const options = {
    filenameStem: labExportDetails(kind, input.captured).stem + '-regions',
    inputSnapshot: input.captured,
    metrics: model.definitions.filter((metric) => keys.includes(metric.key)),
    aggregation: model.settings.aggregation,
    includeScores: false as const,
    clusters,
  }
  const byId = new Map(spatial.map((region) => [region.id, region]))
  const rows = model.rows.map((row) => {
    const region = byId.get(row.region.id)
    if (format === 'geojson' && !region?.feature) throw Error('Load the lab map to share polygons.')
    return { ...row, region: region ?? row.region }
  })
  return {
    name: options.filenameStem,
    data: format === 'csv' ? scoredRegionsCsv(rows, options) : JSON.stringify(regionGeoJson(rows, options)),
  }
}

export function modelExport(
  format: 'csv' | 'geojson',
  model: Model,
  edits: Edits,
  results: Results,
  captured: string,
  regions: ScoreBuilderRegion[],
  analysis?: ModelAnalysis,
  clusters?: ClusterExportColumns | null,
) {
  const { weights, settings, metrics } = modelInput(model, edits)
  const byId = new Map(regions.map((region) => [region.id, region]))
  const scores = analysis?.scoredRegions ?? rankedWithConfidence(results, [])
  const rows = scores.map((row) => {
    const region = byId.get(row.region.id)
    if (format === 'geojson' && !region?.feature) throw Error('Load the index map to share polygons.')
    return {
      ...row,
      region: region ?? row.region,
      comparisonUniverseLabel: edits.study
        ? 'Custom study area · ' + model.rows.length + ' ' + row.region.level + ' regions'
        : row.comparisonUniverseLabel,
    }
  })
  const options = {
    filenameStem: model.slug + '-' + captured,
    inputSnapshot: captured,
    metrics: indexExportMetrics(metrics, settings, weights),
    aggregation: settings.aggregation,
    includeScores: true,
    clusters,
  }
  return {
    name: options.filenameStem,
    data: format === 'csv' ? scoredRegionsCsv(rows, options) : JSON.stringify(regionGeoJson(rows, options)),
  }
}
