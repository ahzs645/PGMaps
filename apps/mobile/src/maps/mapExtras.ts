import { inReportRange, validRange, type Range } from '@/lib/mapApps/reportRange'
import { explorerLayers } from '@/lib/mapApps/explorer'
import { DEFAULT_PARK_LAYERS } from '@/maps/parks/constants'
import { EXPLORER_DATASETS, datasetById, explorerHeatColors } from '@/maps/explorer/constants'
import type { ExplorerDatasetId } from '@/maps/explorer/types'
import type { MapAppId } from '@/lib/mapApps/catalogue'
import type { AreaLevel } from '@/lib/mapApps/boundaries'
import type { Place } from '@/lib/mapApps/places'
import {
  CRTC_TECHNOLOGIES,
  CRTC_WIRELESS_COVERAGE_GEOJSON_URL,
  prepareWirelessCoverage,
  type NetworkAvailabilityFeatureCollection,
} from '@/maps/networks/wirelessCoverage'
import { readDataset, type Dataset } from './datasets'
import { transitRoutes } from './local'
import { withParams } from './mapLink'
import { reader } from './source'

export type ExtraId = Exclude<ExplorerDatasetId, keyof typeof explorerLayers>
const sources: Record<ExtraId, [MapAppId, AreaLevel?]> = {
  airMonitors: ['air'],
  crime: ['crime'],
  icbcCrashes: ['icbc'],
  wildlifeAccidents: ['wars'],
  transitRoutes: ['transit'],
  bcAssessment: ['assessment'],
  censusDa: ['census', 'da'],
  censusCt: ['census', 'ct'],
  censusCsd: ['census', 'csd'],
  censusCd: ['census', 'cd'],
  censusDb: ['census', 'db'],
}

export const explorerOptions = EXPLORER_DATASETS.filter((d): d is typeof d & { id: ExtraId } => d.id in sources)
const baseLayers = new Set<string>(Object.values(explorerLayers).map((d) => d.layer))
const datasetIds = new Map(
  EXPLORER_DATASETS.map(({ id, label }) => [
    id in explorerLayers ? explorerLayers[id as keyof typeof explorerLayers].layer : label,
    id,
  ]),
)

/** Only the five original Field layers have an Explorer snapshot contract.
 * In particular, combining layers must never turn BC Assessment or crime into a pack. */
export function downloadableExplorer(rows: Place[]) {
  return rows.filter((place) => baseLayers.has(place.layer))
}

export async function readExplorerLayer(id: ExtraId, signal: AbortSignal) {
  const [mode, level] = sources[id]
  const { places: rows, note }: Dataset =
    id === 'transitRoutes' ? { places: await transitRoutes(reader(signal)) } : await readDataset(mode, signal, level)
  const { label, color } = datasetById(id)
  if (!rows.length) throw Error('No records returned.')
  return { places: rows.map((place) => ({ ...place, layer: label, color })), note }
}

export function explorerHeat(layer: string) {
  const id = datasetIds.get(layer)
  return id && id in explorerHeatColors ? explorerHeatColors[id as keyof typeof explorerHeatColors] : undefined
}

export { validRange, type Range }
export function explorerInRange(rows: Place[], range: Range) {
  if (!range.from && !range.to) return rows
  return rows.filter((p) => {
    const id = datasetIds.get(p.layer)
    if (id === 'restaurants') return p.facts?.inspections?.some((i) => inReportRange(i.date, range))
    if (id === 'crime' || id === 'wildlifeAccidents') return inReportRange(p.facts?.day, range)
    return true
  })
}

/** The layers a link shows: which of the opening layers to hide, and which others to load.
 * No list is the opening view. Names this app does not have are left out. */
export function linkedExplorerLayers(datasets?: readonly string[]) {
  if (!datasets) return { hidden: [], extra: [] }
  const shown = (id: string) => datasets.includes('all') || datasets.includes(id)
  return {
    hidden: Object.entries(explorerLayers).flatMap(([id, { layer }]) => (shown(id) ? [] : [layer])),
    extra: explorerOptions.flatMap(({ id }) => (shown(id) ? [id] : [])),
  }
}

const parkLayers = { parks: 'Parks', trails: 'Trails', amenities: 'Amenities' } as const

/** The Parks layers off the map: those a link leaves out, or those off when the site's Parks map opens. */
export function hiddenParkLayers(asked?: string | null): string[] {
  const listed = asked?.split(',').filter(Boolean)
  const shown: readonly string[] = listed?.length ? listed : DEFAULT_PARK_LAYERS
  return Object.entries(parkLayers).flatMap(([id, layer]) => (shown.includes(id) ? [] : [layer]))
}

/** Which layers a map opens without. */
export const openingHidden = (map: string): string[] => (map === 'parks' ? hiddenParkLayers() : [])

/** The Parks map with the layers on show. A link cannot name a map with none. */
export function parksWebLink(url: string, hidden: readonly string[]) {
  const shown = Object.entries(parkLayers).flatMap(([id, layer]) => (hidden.includes(layer) ? [] : [id]))
  return withParams(url, (params) => {
    if (shown.length && shown.join(',') !== DEFAULT_PARK_LAYERS.join(',')) params.set('layers', shown.join(','))
  })
}

/** Carry public filter choices to /explorer. Never add personal search text or local data. */
export function explorerWebLink(url: string, visible: readonly string[], range: Range, heat: boolean) {
  const ids = visible.flatMap((layer) => datasetIds.get(layer) ?? []).sort()
  const query = new URLSearchParams()
  if (ids.join(',') !== Object.keys(explorerLayers).sort().join(',')) query.set('datasets', ids.join(',') || 'none')
  if (heat) query.set('heatmap', '1')
  if (range.from) query.set('from', range.from)
  if (range.to) query.set('to', range.to)
  const params = query.toString()
  return params ? url + (url.includes('?') ? '&' : '?') + params : url
}

export async function readWirelessCoverage(signal: AbortSignal) {
  const geojson = await reader(signal).json<NetworkAvailabilityFeatureCollection>(CRTC_WIRELESS_COVERAGE_GEOJSON_URL)
  const data = prepareWirelessCoverage(geojson)
  const supported = data.features.filter(
    (f) =>
      (f.geometry?.type === 'Polygon' || f.geometry?.type === 'MultiPolygon') &&
      CRTC_TECHNOLOGIES.some((tech) => tech === f.properties.technology),
  )
  if (!supported.length) throw Error('No wireless coverage returned.')
  return {
    json: JSON.stringify({ ...data, features: supported }),
    technologies: CRTC_TECHNOLOGIES.flatMap((tech) => {
      const feature = supported.find((f) => f.properties.technology === tech)
      return feature ? [{ tech, year: feature.properties.year ?? feature.properties.Year }] : []
    }),
  }
}
