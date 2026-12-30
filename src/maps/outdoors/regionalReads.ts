/** DataBC reads, display rules and status shared by the Outdoors planner and Field. */
import type { ViewWindow } from '@pgmaps/geo-toolkit/map/view-window'
import type { ViewReadState } from '@/lib/geo/useWindowAnswer'
import {
  type LayerAnswer,
  readWfs,
  CUTBLOCK_READ,
  DEPTH_BANDS,
  forestRoadReads,
  MAX_READ_DETAIL_ZOOM,
  OPENNESS_COLORS,
  parseCampSites,
  parseCoastalLaunches,
  parseCutblocks,
  parseDepthCharts,
  parseDepthContours,
  parseForestRoads,
  parseRecLaunches,
  parseStands,
  readArcgis,
} from './bcLayers'

export type LayerStatus =
  | { state: 'off' }
  | { state: 'zoom-in' }
  | { state: 'loading' }
  | { state: 'ready'; count: number; truncated: boolean }
  | { state: 'error'; message: string }

/** A read's answer as the sidebar states it. A failed read keeps the last answer on the map. */
export function statusOf<P>(read: ViewReadState<LayerAnswer<P>>): LayerStatus {
  if (read.belowMinZoom) return { state: 'zoom-in' }
  if (read.error && !read.loading) return { state: 'error', message: read.error }
  if (read.loading || !read.data) return { state: 'loading' }
  return { state: 'ready', count: read.data.collection.features.length, truncated: read.data.truncated }
}

/** A WFS layer reads at full detail at every zoom, so one window serves every zoom it holds. */
export const ONE_LEVEL = () => 0
/** An ArcGIS layer is generalised to the zoom it is read at, up to `MAX_READ_DETAIL_ZOOM`. */
export const detailLevel = (_view: unknown, zoom: number) => Math.min(Math.floor(zoom), MAX_READ_DETAIL_ZOOM)

export const OPENNESS_COLOR = [
  'match',
  ['get', 'openness'],
  ...Object.entries(OPENNESS_COLORS).flat(),
  OPENNESS_COLORS.timber,
]
export const readStands = async (window: ViewWindow, signal: AbortSignal) =>
  parseStands(await readWfs('stands', window.bounds, signal))

export const loadCampSites = async (signal: AbortSignal) =>
  parseCampSites(await readWfs('campSites', undefined, signal))
export const loadRecLaunches = async (signal: AbortSignal) =>
  parseRecLaunches(await readWfs('recLaunches', undefined, signal))
export const loadCoastalLaunches = async (signal: AbortSignal) =>
  parseCoastalLaunches(await readWfs('coastalLaunches', undefined, signal))

export const readDepthCharts = async (window: ViewWindow, signal: AbortSignal) =>
  parseDepthCharts(await readWfs('depthCharts', window.bounds, signal))
export const loadDepthContours = async (signal: AbortSignal) =>
  parseDepthContours(await readWfs('depthContours', undefined, signal))

/** `step` reads "this colour until the depth reaches the next band's start". */
export const DEPTH_COLOR = [
  'step',
  ['get', 'depthM'],
  DEPTH_BANDS[0].color,
  ...DEPTH_BANDS.slice(1).flatMap((band) => [band.fromM, band.color]),
]

export const readForestRoads = async (window: ViewWindow, signal: AbortSignal) => {
  const zoom = Number(window.level)
  const answer = await readArcgis(forestRoadReads(zoom), window.bounds, zoom, signal)
  return { collection: parseForestRoads(answer.features), truncated: answer.truncated }
}

export const readCutblocks = (currentYear: number) => async (window: ViewWindow, signal: AbortSignal) => {
  const zoom = Number(window.level)
  const answer = await readArcgis([CUTBLOCK_READ], window.bounds, zoom, signal)
  return { collection: parseCutblocks(answer.features, currentYear), truncated: answer.truncated }
}

export const roadPaint = {
  color: ['case', ['get', 'fsr'], '#ea580c', '#fbbf24'],
  width: ['case', ['get', 'fsr'], 2.6, 1.4],
  opacity: ['case', ['get', 'retired'], 0.45, 0.95],
} satisfies Record<string, ['case', ['get', string], string | number, string | number]>
