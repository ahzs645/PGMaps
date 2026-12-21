import { toByteArray } from 'base64-js'
import { mapArtwork, type MapImageOptions, type MapImageLegend } from '@/lib/mapApps/labMapImage'
import { indexExportMetrics, indexReport, scoreEquation } from '@/lib/mapApps/labReport'
import { rankedWithConfidence } from '@/maps/scorebuilder/lib/scoreTrials'
import { summarizeScores } from '@/maps/scorebuilder/lib/scoreSummaries'
import { hasJoinedValues, modelInput, type Edits, type Model, type Results } from './model'
import type { ModelAnalysis } from './modelAnalysis'
import type { Frame } from './sources'
import { storySections } from './legend'

type Capture = { uri: string; attribution: string; project?: Frame }

function cleanCredit(text: string) {
  return text
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Project scenes can show a factor or a source surface instead of the
 * computed index. Preserve that active key and its credits in the export. */
export function prepareLabImage(capture: Capture, options: MapImageOptions, ratio: number) {
  const { project, uri } = capture
  const prefix = 'data:image/png;base64,'
  const data = uri.startsWith(prefix) ? uri.slice(prefix.length) : uri
  const head = toByteArray(data.slice(0, 32))
  if (head.length < 24 || head[0] !== 137 || head[1] !== 80 || head[2] !== 78 || head[3] !== 71)
    throw Error('The map did not return a PNG. Please try again.')
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength)
  const width = view.getUint32(16) / ratio,
    height = view.getUint32(20) / ratio
  if (width < 1 || height < 1) throw Error('Wait for the map to finish drawing.')
  const sections = project ? storySections(project) : []
  const primary = sections[0]
  const legend: MapImageLegend | null | undefined = !project
    ? options.legend
    : primary
      ? {
          kind: 'categories',
          title: primary.title || 'Map legend',
          items: primary.entries,
          note:
            sections.length > 1
              ? 'Additional layers · ' +
                sections
                  .slice(1)
                  .map((g) => g.title)
                  .filter(Boolean)
                  .join(', ')
              : undefined,
        }
      : null
  const credits = [
    capture.attribution,
    ...(project?.layers.map((l) => l.credit ?? l.style.layer.attribution ?? '') ?? []),
  ]
    .map(cleanCredit)
    .filter(Boolean)
  const attribution = [...new Set(credits)].join(' · ') || 'PGMaps · Local basemap'
  return { ...mapArtwork({ ...options, legend }, width, height, attribution), uri: prefix + data }
}

export function indexReportData(
  model: Model,
  edits: Edits,
  results: Results,
  captured: string,
  analysis?: ModelAnalysis,
) {
  const { settings, weights, metrics } = modelInput(model, edits)
  const scores = analysis?.scoredRegions ?? rankedWithConfidence(results, [])
  const active = indexExportMetrics(metrics, settings, weights)
  const summary = [
    'PGMaps-derived scores · Input snapshot ' + captured,
    results.length.toLocaleString() + ' ranked areas',
    edits.study ? 'Custom study area' : '',
    hasJoinedValues(edits) ? 'Model contains local area values' : '',
    active.some((m) => m.key.startsWith('cimd')) ? 'CIMD composites are derived by PGMaps' : '',
  ].filter(Boolean)
  return {
    ...indexReport(settings, active.length, summarizeScores(scores), scores),
    description: summary.join(' · '),
    equation: scoreEquation(active, settings, weights),
  }
}

export type LabReport = ReturnType<typeof indexReportData>
