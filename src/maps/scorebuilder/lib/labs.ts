import { localDayOf } from '@/lib/localDay'
/** The Labs landing page; each lab links back here instead of to its siblings. */
export const LABS_HOME_PATH = '/labs'

/**
 * The score builder's pipeline backs three separate pages. Each page fixes what the map
 * shows: the composite index, one metric's density, or the relationship between two
 * metrics. They share the study area, data sources, and region aggregation, but each
 * page shows only its own concept: a lab never links to another lab, only back to the
 * Labs page.
 */
export type ScoreLabKind = 'index' | 'density' | 'correlate'

export interface ScoreLabInfo {
  kind: ScoreLabKind
  path: string
  label: string
  title: string
  description: string
}

export const SCORE_LABS: readonly ScoreLabInfo[] = [
  {
    kind: 'index',
    path: '/score-builder',
    label: 'Index',
    title: 'Index Lab',
    description: 'Build transparent civic and environmental-health indices with adjustable weights and methods.',
  },
  {
    kind: 'density',
    path: '/density-lab',
    label: 'Density',
    title: 'Density Lab',
    description: 'Map one metric across the study area and find the regions where it is highest.',
  },
  {
    kind: 'correlate',
    path: '/correlation-lab',
    label: 'Correlation',
    title: 'Correlation Lab',
    description: 'Compare two metrics across regions and map where they agree or diverge.',
  },
]

export function getScoreLab(kind: ScoreLabKind): ScoreLabInfo {
  return SCORE_LABS.find((lab) => lab.kind === kind) ?? SCORE_LABS[0]
}

/** An export date describes the file. Field can also identify the snapshot
 * its measurements came from, even when the device is offline. */
export function labExportDetails(kind: ScoreLabKind, snapshot?: string) {
  const { title } = getScoreLab(kind)
  const stem = (kind === 'correlate' ? 'correlation' : kind) + '-lab'
  const date = snapshot ? 'Inputs ' + snapshot : 'Exported ' + localDayOf()
  return { title, stem: snapshot ? stem + '-' + snapshot : stem, subtitle: 'PGMaps ' + title + ' · ' + date }
}

export interface LabStudyArea {
  source: string
  level: string
}

/** A lab's path, opening on `area` when one is remembered. */
export function labHref(lab: ScoreLabInfo, area: LabStudyArea | null): string {
  if (!area) return lab.path
  return `${lab.path}?${new URLSearchParams({ src: area.source, level: area.level }).toString()}`
}

/**
 * True when `pathname` is this lab's page. Static hosts redirect `/density-lab` to
 * `/density-lab/` on a direct load or reload, so the trailing slash must not count.
 */
export function isOnLabPath(pathname: string, lab: ScoreLabKind): boolean {
  return pathname.replace(/\/+$/, '') === getScoreLab(lab).path
}

/**
 * `recipe=<key>` opens the Index Lab on an example or a preset. The lab then writes the recipe out in
 * full, so a link copied from the address bar keeps meaning the same thing if the recipe changes.
 */
export const RECIPE_URL_PARAM = 'recipe'

/** URL params that pin the lens metrics in the Density and Correlation labs. */
export const LAB_URL_PARAMS = {
  densityMetric: 'dm',
  correlateMetricX: 'cx',
  correlateMetricY: 'cy',
  correlateVisStyle: 'cstyle',
  correlateClusterVariable: 'ccv',
  /** `map=clusters`: the Index and Density labs colour regions by local Moran cluster. */
  clusterMap: 'map',
  clusterFdr: 'cfdr',
} as const

/** How the Correlation Lab colours the map. */
export type CorrelateVisStyle = 'bivariate' | 'residual' | 'clusters'
/** What the Correlation Lab's clusters and Moran scatter are read from. */
export type CorrelateClusterVariable = 'x' | 'y' | 'residual'
