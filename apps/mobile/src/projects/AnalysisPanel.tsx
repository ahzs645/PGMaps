import { indexImageLegend, type MapImageLegend } from '@/lib/mapApps/labMapImage'
import { labExportDetails } from '@/maps/scorebuilder/lib/labs'
import { summarizeScores } from '@/maps/scorebuilder/lib/scoreSummaries'
import type { ToolProps } from '../tools/registry'
import { LabMapExports } from './LensMapExport'
import { indexReportData } from './labExport'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { useEffect, useRef, useState } from 'react'
import { Alert } from 'react-native'
import { PERTURBATION_TRIALS } from '@/maps/scorebuilder/lib/scoreTrials'
import type { ClusterExportColumns } from '@/maps/scorebuilder/lib/spatialPatternView'
import type { ScoreBuilderRegion } from '@/maps/scorebuilder/types'
import { Supporting } from '../components/native/Supporting'
import { analyseModel, modelExport, type ModelAnalysis } from './modelAnalysis'
import { hasJoinedValues, type Edits, type Model, type Results } from './model'
import { layerBoundaries } from './projectStudy'
import type { PaintedLayer } from './sources'

type Run = { results: Results; progress: string; analysis?: ModelAnalysis }

export function AnalysisPanel({
  host,
  clusterLegend,
  model,
  edits,
  results,
  captured,
  layer,
  regions,
  clusters,
}: {
  model: Model
  host: ToolProps
  clusterLegend?: MapImageLegend | null
  edits: Edits
  results: Results
  captured: string
  layer?: PaintedLayer
  regions?: ScoreBuilderRegion[]
  clusters?: ClusterExportColumns | null
}) {
  const task = useRef<AbortController | null>(null)
  const { title, stem, subtitle } = labExportDetails('index', captured)
  const [state, set] = useState<Run>()
  const current = state?.results === results ? state : undefined
  const analysis = current?.analysis
  const progress = current?.progress
  useEffect(() => () => task.current?.abort(), [results])
  async function run() {
    if (progress) {
      task.current?.abort()
      set(undefined)
      return
    }
    const { signal } = (task.current = new AbortController())
    try {
      const completed = await analyseModel(model, edits, results, signal, (n, total) =>
        set({ results, progress: n + ' / ' + total }),
      )
      if (completed && !signal.aborted) set({ results, progress: '', analysis: completed })
    } catch (error) {
      if (!signal.aborted) {
        set(undefined)
        Alert.alert('Could not test sensitivity', String(error))
      }
    }
  }
  return (
    <FieldGroup.Section title="Sensitivity and export">
      <ListItem
        testID="model-sensitivity"
        onPress={() => void run()}
        supportingText={
          <Supporting>
            {progress
              ? 'Testing ' + progress
              : PERTURBATION_TRIALS + ' weight trials, each factor omitted in turn and three other normalizations.'}
          </Supporting>
        }
      >
        {progress ? 'Cancel analysis' : analysis ? 'Run again' : 'Test sensitivity'}
      </ListItem>
      {analysis ? (
        <>
          <Text>
            {analysis.scenario.stableTopShare === null || analysis.scenario.averageRankShift === null
              ? 'Weight trials not tested.'
              : 'First place held in ' +
                Math.round(100 * analysis.scenario.stableTopShare) +
                '% of weight trials. Mean rank change ' +
                analysis.scenario.averageRankShift.toFixed(1) +
                '.'}
          </Text>
          <Supporting>Rank and score ranges for the highest scores</Supporting>
          {analysis.scoredRegions.slice(0, 5).map(({ region, rankInterval, scoreInterval, rankConfidence }) => (
            <ListItem
              key={region.id}
              supportingText={
                <Supporting>
                  {'Rank ' +
                    rankInterval.join('–') +
                    ' · Score ' +
                    scoreInterval.map((n) => n.toFixed(1)).join('–') +
                    ' · ' +
                    rankConfidence}
                </Supporting>
              }
            >
              {region.name}
            </ListItem>
          ))}
        </>
      ) : null}
      {hasJoinedValues(edits) ? (
        <Supporting>
          Ranked files contain results and active area values. Source points and original files stay on this device.
        </Supporting>
      ) : null}
      <LabMapExports
        host={host}
        disabled={!!progress}
        polygons={!!(regions || layer)}
        table={(format) => {
          const boundaries = regions ?? (layer ? layerBoundaries(model, layer) : [])
          return modelExport(format, model, edits, results, captured, boundaries, analysis, clusters)
        }}
        options={{
          title: regions ? title : (host.selected?.title ?? title),
          subtitle,
          filename: stem + '-map.png',
          legend: clusterLegend ?? indexImageLegend(model.paletteProfile, model.settings, summarizeScores(results)),
        }}
        report={() => indexReportData(model, edits, results, captured, analysis)}
      />
      <FieldGroup.SectionFooter>
        <Text>
          {results.length.toLocaleString() +
            ' ranked areas · Active factors' +
            (analysis ? ' · Sensitivity results' : '') +
            ' · Inputs ' +
            captured}
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
