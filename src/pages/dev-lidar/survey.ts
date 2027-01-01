import {
  groundCoverage,
  surveyClasses,
  surveyPlan,
  type SurveyEvidence,
  type SurveyGoal,
} from '@pgmaps/geo-toolkit/point-clouds/survey'
import type { CopcBlock, CopcIndex } from '@pgmaps/geo-toolkit/point-clouds/copc-index'
import type { WebMCPTool } from '@/lib/webmcp'
import type { LasHeader } from '@/lib/lidar/lasInspect'
import { isMetricCrs } from '@/lib/geo/projectedCrs'
import type { AnalysisSummary } from './types'

/** Deliberately excludes names, paths, URLs, WKT, coordinates and point payloads. */
export interface SurveyReview {
  scope: 'published' | 'file' | 'stream' | 'block' | 'index'
  evidence: SurveyEvidence
  las?: { version: string; pointFormat: number; uint32OriginalRow?: boolean }
  region?: { blocks: number; sources: number; blockSize: number; available?: number; writer?: 'rust' | 'pdal' }
}

const SAMPLE_HASH = 'f5246f351e8d5923bf8a5dfddc0753032dbe8cb6e687ae58818cc701cb398ecf'
const sampleDate = (hash: string) => (hash === SAMPLE_HASH ? '2024-07-13' : undefined)
const epsg = (value: number | null | undefined) => (value ? 'EPSG:' + value : undefined)
const units = (code: number | null | undefined) => (code && isMetricCrs(code) ? 'metres' : undefined)

/** Older manifests have a rounded supported-height figure. It can describe
 * ground only if the subsequent height filter removed no cells. */
export function publishedSurvey(summary: AnalysisSummary): SurveyReview {
  const measured = summary.ground_observed_cells,
    interpolated = summary.ground_interpolated_cells
  const coverage =
    measured !== undefined && interpolated !== undefined
      ? groundCoverage({
          measured,
          interpolated,
          footprint: summary.observed_cells,
          supportedPercent:
            summary.surface_cells_above_80m_excluded === 0 ? summary.ground_supported_percent : undefined,
        })
      : null
  const consistent =
    summary.ground_missing_cells === undefined || coverage?.missing.cells === summary.ground_missing_cells
  return {
    scope: 'published',
    evidence: {
      format: 'laz',
      points: summary.source_points,
      sourceHash: summary.source_sha256,
      acquired: sampleDate(summary.source_sha256),
      crs: summary.crs,
      horizontalUnit: summary.crs === 'EPSG:3157' ? 'metres' : undefined,
      verticalDatum: summary.vertical_datum,
      cellMetres: summary.resolution_m,
      classes: surveyClasses(summary.classification_counts, summary.source_points),
      coverage: coverage && consistent ? coverage : undefined,
    },
  }
}

export function fileSurvey(
  header: Pick<LasHeader, 'version' | 'format' | 'copc' | 'compressed' | 'points' | 'epsg' | 'verticalEpsg'> & {
    originalRow?: boolean
  },
  bytes?: number,
): SurveyReview {
  return {
    scope: 'file',
    las: { version: header.version, pointFormat: header.format, uint32OriginalRow: header.originalRow },
    evidence: {
      format: header.copc ? 'copc' : header.compressed ? 'laz' : 'las',
      points: header.points,
      bytes,
      crs: epsg(header.epsg),
      horizontalUnit: units(header.epsg),
      verticalDatum: epsg(header.verticalEpsg),
    },
  }
}

/** Index-wide evidence is only reported if every file contributes. */
export function regionSurvey(index: CopcIndex, available?: number, block?: CopcBlock): SurveyReview {
  const entries = block ? [block] : index.files
  const first = entries[0]
  const common = <T>(read: (entry: CopcBlock) => T) => {
    const value = read(first)
    return entries.every((entry) => read(entry) === value) ? value : undefined
  }
  const classes: Record<string, number> = {}
  const points = block?.points ?? index.points
  const complete = entries.every((entry) => entry.classes !== undefined)
  if (complete)
    for (const entry of entries)
      for (const [id, count] of Object.entries(entry.classes!)) classes[id] = (classes[id] ?? 0) + count
  const sourceHash = common((f) => f.sourceHash)
  return {
    scope: block ? 'block' : 'index',
    evidence: {
      format: block ? 'copc' : 'copc-index',
      points,
      bytes: block?.bytes ?? index.bytes,
      sourceHash,
      acquired: sourceHash ? sampleDate(sourceHash) : undefined,
      classes: complete ? surveyClasses(classes, points) : undefined,
      crs: epsg(common((f) => f.horizontalEpsg)),
      horizontalUnit: units(common((f) => f.horizontalEpsg)),
      verticalDatum: epsg(common((f) => f.verticalEpsg)),
    },
    region: {
      blocks: index.files.length,
      sources: index.sources,
      blockSize: index.blockSize,
      available,
      writer: common((f) => f.writer),
    },
  }
}

export const SURVEY_GOALS = {
  terrain: 'Ground terrain',
  canopy: 'Canopy height',
  buildings: 'Building candidates',
  streaming: 'Regional streaming',
} satisfies Record<SurveyGoal, string>

/** Keep host-specific suggestions identical in the sidebar and in WebMCP. */
export function processingRecommendation({ evidence, scope, region, las }: SurveyReview, goal: SurveyGoal) {
  const plan = surveyPlan(evidence, goal)
  const original = evidence.format === 'las' || evidence.format === 'laz'
  const sample = evidence.sourceHash === SAMPLE_HASH && evidence.crs === 'EPSG:3157'
  if (goal === 'terrain') {
    plan.steps.push(
      'With the original classified LAS or LAZ in metres, choose Terrain and slope only in LiDAR road restoration. Inspect measured, interpolated and missing cells before opening the DEM in Terrain & watersheds.',
    )
    if (sample)
      plan.steps.push(
        'Compare the published 1 m ground grid with the Rust rs_tile ground TIN from the original sheet. Use bare-earth.tif from rs_to_tif.py --split for drainage. Check gaps in each grid separately.',
      )
    plan.steps.push(
      'For Whitebox slope and hillshade use the original projected DEM. For drainage, fill a separate copy and check D8 outlets and gaps.',
    )
  } else if (goal === 'canopy') {
    if (original || sample)
      plan.steps.push(
        'For LidarBC sheets, use Canopy from your tiles or run Rust rs_tile on the original LAZ with neighbouring tiles. Compare treetop candidates on a plot with rs_trees.',
      )
  } else if (goal === 'buildings') {
    if (scope === 'published')
      plan.steps.push(
        'Review a patch in Buildings. Export its GLB for Blender or preview the full set as 3D Tiles on a flat map.',
      )
    else
      plan.steps.push(
        'Prepare footprints and reconstruct roof geometry for this survey separately. The Buildings exports cover the published BC sample.',
      )
  } else if (original) {
    // regional_copc.py stages the same numbered records for both writers.
    if (las && (las.version !== '1.4' || ![6, 7, 8].includes(las.pointFormat)))
      plan.checks.push(
        `This file uses LAS ${las.version} point format ${las.pointFormat}. Regional export requires LAS 1.4 point format 6, 7 or 8. Convert a copy only if the required attributes can be preserved.`,
      )
    if (las?.uint32OriginalRow)
      plan.checks.push(
        'This file already has original_row. Preserve it under another name in a copy before regional export.',
      )
    if (evidence.points !== undefined && evidence.points >= 2 ** 32)
      plan.checks.push(
        'Regional export requires fewer than 4,294,967,296 points per file. Split a copy first and keep a mapping to the original rows.',
      )
    if (!evidence.horizontalUnit)
      plan.checks.push('For the PGMaps regional grid, confirm a supported projected EPSG code in metres.')
    plan.steps.push(
      'With a compatible projected LAS 1.4 source in metres and no existing original_row field, build 500 m blocks with regional_copc.py --block-size 500. Use PDAL by default or choose the Rust writer with --copc-writer rust.',
    )
  } else if (region) {
    if (region.available !== undefined && region.available < region.blocks)
      plan.checks.push('Some blocks are missing locally. Select an available block or reopen the complete folder.')
    plan.steps.push(
      'Join processed records using the source SHA-256 and zero-based original_row. Use the offline verifier to check every attribute before archiving.',
    )
  }
  return plan
}

export function surveyTools(review: SurveyReview): WebMCPTool[] {
  const annotations = { readOnlyHint: true, consequentialHint: false, untrustedContentHint: true }
  return [
    {
      name: 'inspect_lidar_survey',
      title: 'Inspect LiDAR survey',
      description:
        'Read metadata for the selected survey, index or block only. Missing fields are unknown. No file access or network request.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations,
      execute(input, { signal }) {
        signal.throwIfAborted()
        if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).length)
          throw Error('Survey inspection takes no arguments.')
        // Give each caller its own copy. A client must not mutate what the page shows.
        return structuredClone(review)
      },
    },
    {
      name: 'recommend_lidar_processing',
      title: 'Recommend LiDAR processing',
      description:
        'Explain processing steps and limitations from the current survey evidence. Does not run any processing.',
      inputSchema: {
        type: 'object',
        properties: { goal: { type: 'string', enum: Object.keys(SURVEY_GOALS) } },
        required: ['goal'],
        additionalProperties: false,
      },
      annotations,
      execute(input, { signal }) {
        signal.throwIfAborted()
        if (
          !input ||
          Array.isArray(input) ||
          Object.keys(input).length !== 1 ||
          !Object.hasOwn(input, 'goal') ||
          typeof input.goal !== 'string' ||
          !Object.hasOwn(SURVEY_GOALS, input.goal)
        )
          throw Error('Choose terrain, canopy, buildings or streaming.')
        return { scope: review.scope, ...processingRecommendation(review, input.goal as SurveyGoal) }
      },
    },
  ]
}
