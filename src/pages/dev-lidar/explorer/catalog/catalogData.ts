import { distanceKm } from '@pgmaps/geo-toolkit/calculations'
import type { ForestData } from '../../forestry'
import { geographic } from '../../imports/coordinates'
import type { InventoryData } from '../../inventory/types'
import { toMetric } from '@/lib/lidar/sourceGrids'
import { NAZKO, NAZKO_COUNT, NAZKO_SOURCE, type Cloud } from '../cloud'
import { revelstokeSite, centre as siteCentre, lonLat, siteOf, type Site } from '../overview/location/site'
import { isRevelstoke, REVELSTOKE } from '../overview/related/surveys'

export const SURVEYS = {
  pg: { name: 'Prince George', date: '2024-07-13', crs: 3157, size: 50, source: 'LiDAR BC 093G086' },
  nazko: { name: 'Nazko', date: '2024-10-05', crs: 3005, size: 100, source: 'UAV · Irwin · 3Dtrees 3794' },
  '3792': {
    name: 'Revelstoke · ' + REVELSTOKE['3792'].stage,
    date: '2024-04-06',
    crs: 26911,
    size: 79,
    source: 'UAV · Irwin · 3Dtrees 3792',
  },
  '3793': {
    name: 'Revelstoke · ' + REVELSTOKE['3793'].stage,
    date: '2025-05-10',
    crs: 26911,
    size: 79,
    source: 'UAV · Irwin · 3Dtrees 3793',
  },
} as const
export type Survey = keyof typeof SURVEYS
export type XY = [number, number]
export type Bounds = [number, number, number, number]
export type PlotOrder = 'distance' | 'name' | 'count' | 'date'
export interface PlotRanges {
  from?: string
  through?: string
  points?: [number, number] | null
}
export interface CatalogPlot {
  id: string
  label: string
  survey: Survey
  centre: XY | null
  origin: XY | null
  count: number | null
  sourceCount: number | null
  models: string[]
  apices: [number, number, number][]
  distance: number | null
  site?: Site
  companion?: boolean
}

// Southwest corner of the optional public 100 m grid, EPSG:3005. Only used when the asset is present.
const nazkoOrigin: XY = [1163610.5119417312, 886088.8889310315]
const coreMethods = ['sat', 'forainet', 'fora-fixed', 'fora-variable']
const names = new Intl.Collator('en-CA', { numeric: true })

/** Only the explorer's bundled assets can be opened. Inventory records add metadata, never plots. */
export function catalogPlots(ids: readonly string[], cloud: Cloud, inventory: InventoryData | null): CatalogPlot[] {
  const rows = ids.map((id): CatalogPlot => {
    const current = cloud.id === id
    if (isRevelstoke(id)) {
      const site = current ? siteOf(cloud) : revelstokeSite(id)
      const [x, y] = site.bounds
      return {
        id,
        survey: id,
        label: SURVEYS[id].name,
        centre: lonLat(siteCentre(site.bounds), site.crs),
        origin: [x, y],
        sourceCount: REVELSTOKE[id].count,
        count: current && cloud.ids.length ? cloud.ids.length : null,
        models: current ? cloud.models.map((m) => m.id).filter((key) => key === 'sat' || key === 'fm') : ['fm', 'sat'],
        distance: null,
        companion: !current && isRevelstoke(cloud.id),
        site,
        apices: [],
      }
    }
    const survey = id === NAZKO ? 'nazko' : 'pg'
    const feature = inventory?.support.features.find((item) => item.properties?.id === id)
    const corner = feature?.geometry.coordinates[0][0]
    const origin: XY | null = current
      ? cloud.origin
      : id === NAZKO
        ? nazkoOrigin
        : corner
          ? (toMetric(corner[0], corner[1]).map(Math.round) as XY)
          : null
    const { size, crs } = SURVEYS[survey]
    const centre = origin ? (geographic([origin[0] + size / 2, origin[1] + size / 2], 'EPSG:' + crs) as XY) : null
    // The catalogue opens the overview, even when the current view is a detailed 20 m crop.
    const count = id === NAZKO ? NAZKO_COUNT : current ? cloud.ids.length : (feature?.properties?.returns ?? null)
    const candidates = inventory?.crowns.features.filter((item) => item.properties.chunk === id) ?? []
    const apices: CatalogPlot['apices'] = []
    for (const { properties: p } of candidates) {
      if (!origin || p.method !== 'sat') continue
      const [x, y] = toMetric(p.lon, p.lat)
      apices.push([x - origin[0], y - origin[1], p.height_m])
    }
    const models = current
      ? cloud.models.map((model) => model.id)
      : id === NAZKO
        ? ['fm', 'sat']
        : feature
          ? coreMethods.filter(
              (method) =>
                method === 'sat' || method === 'forainet' || candidates.some((f) => f.properties.method === method),
            )
          : []
    return {
      id,
      label: id === NAZKO ? 'Nazko forest' : 'BC core ' + id,
      survey,
      origin,
      centre,
      count,
      models,
      apices,
      sourceCount: id === NAZKO ? NAZKO_SOURCE : count,
      distance: null,
    }
  })
  const from = rows.find((p) => p.id === cloud.id)?.centre
  for (const p of rows) if (from && p.centre && !p.companion) p.distance = distanceKm(from, p.centre) * 1000
  return rows
}

export const MODEL_NAMES: Record<string, string> = {
  fm: 'ForestMamba',
  sat: 'SegmentAnyTree',
  forainet: 'ForAINet',
  'fora-fixed': 'FORA fixed',
  'fora-variable': 'FORA variable',
}

export function matchesPlot(p: CatalogPlot, query: string, model: string, ranges: PlotRanges = {}) {
  if (model && !p.models.includes(model)) return false
  const s = SURVEYS[p.survey]
  // Dates use the survey's ISO calendar day. Never substitute a thumbnail's sample size for the source count.
  if ((ranges.from && s.date < ranges.from) || (ranges.through && s.date > ranges.through)) return false
  if (ranges.points && (p.sourceCount === null || p.sourceCount < ranges.points[0] || p.sourceCount > ranges.points[1]))
    return false
  const text = [
    p.label,
    s.name,
    s.source,
    s.date,
    'EPSG:' + s.crs,
    ...p.models,
    p.site?.tiles?.length ? 'structural metrics tiles' : '',
    ...p.models.map((key) => MODEL_NAMES[key]),
    p.site
      ? 'Revelstoke Community Forest British Columbia ULS DJI L2 LAS LAZ GPS RGB intensity normalized height preview prediction confidence'
      : p.survey === 'nazko'
        ? 'preview RGB intensity tiles species'
        : 'core elevation original',
  ]
    .join(' ')
    .toLowerCase()
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((token) => text.includes(token))
}

export function sortPlots(plots: CatalogPlot[], order: PlotOrder) {
  return [...plots].sort((a, b) => {
    let delta = 0
    // The paired flights cover the same stand. There is no verified sub-metre inter-flight distance.
    if (order === 'distance') {
      const rank = (p: CatalogPlot) => (p.distance === 0 ? 0 : p.companion ? 1 : 2)
      delta = rank(a) - rank(b) || (a.distance ?? Infinity) - (b.distance ?? Infinity)
    }
    if (order === 'count') delta = (b.sourceCount ?? -1) - (a.sourceCount ?? -1)
    if (order === 'date') delta = SURVEYS[b.survey].date.localeCompare(SURVEYS[a.survey].date)
    return delta || names.compare(a.label, b.label)
  })
}

/** Include partial intersections. Coordinates in separate survey grids must never be compared. */
export function inView(plot: CatalogPlot, survey: Survey, bounds: Bounds | null) {
  if (plot.survey !== survey || !plot.origin) return false
  if (!bounds) return true
  if (plot.site) {
    const [w, s, e, n] = plot.site.bounds
    return w <= bounds[2] && e >= bounds[0] && s <= bounds[3] && n >= bounds[1]
  }
  const [x, y] = plot.origin
  const size = SURVEYS[survey].size
  return x <= bounds[2] && x + size >= bounds[0] && y <= bounds[3] && y + size >= bounds[1]
}

export interface MapCell {
  x: number
  y: number
  value: number | null
}

export function canopyCells(data: ForestData, source: string): MapCell[] {
  if (data.schema_version !== 1 || data.source_sha256 !== source || !data.plots.features.length) {
    throw Error('Canopy grid and inventory source differ')
  }
  return data.plots.features.map(({ properties: p }) => ({
    x: p.centre_utm[0] - 25,
    y: p.centre_utm[1] - 25,
    value: p.sampled_m2 > 0 && Number.isFinite(p.canopy_percent) ? p.canopy_percent : null,
  }))
}
