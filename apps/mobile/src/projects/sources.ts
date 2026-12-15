import type { LegendSymbol } from '@/lib/mapApps/legend'
import { webMapLayers } from './arcgis'
import type { SceneLayer, LayerDefinition } from '@/lib/mapApps/projectScene'
import { readQueryInParts } from '@/lib/arcgisQueryParts'
import { researchLocationDisplayName } from '@/maps/project-explorer/adapters/researchLocationNames'
import type { ResearchRecordsLocation } from '@/maps/project-explorer/adapters/researchRecordsTypes'
import type { Reader } from '../maps/source'
import { publicPath } from '../offline/versions'
import type { View } from '../offline/area'
import { joinCimd } from './presets'
import { ClimateBlocks, portalGrid } from './climate'

export type StoryKeyEntry = { label: string; color: string; symbol?: LegendSymbol }
export type PaintedLayer = {
  style: SceneLayer
  source?: GeoJSON.FeatureCollection
  readings?: Record<string, { score: number; detail: string }>
  raster?: { tiles: string[]; tileSize?: number; minzoom?: number; maxzoom?: number; opacity: number }
  units?: string
  legend?: StoryKeyEntry[]
  credit?: string
}
export type Frame = {
  chapter?: number
  explorer?: import('./book').Book['explorer']
  layers: PaintedLayer[]
  pins: GeoJSON.FeatureCollection
  sceneLegend?: StoryKeyEntry[]
}
function allowed(path: string) {
  return (
    publicPath(path) ||
    /^https:\/\/(?:data\.map\.ahmad\.sh|services1\.arcgis\.com|maps\.gov\.bc\.ca|projects\.ahmadjalil\.com)\//.test(
      path,
    )
  )
}
async function collection(r: Reader, l: LayerDefinition): Promise<GeoJSON.FeatureCollection> {
  if (l.locations) {
    const rows = await r.json<ResearchRecordsLocation[]>(l.data)
    return {
      type: 'FeatureCollection',
      features: rows.flatMap(({ coordinates: c, name, totalPublications, resourceTypes, id }) => {
        if (!c || !Number.isFinite(c.lon) || !Number.isFinite(c.lat)) return []
        const dominant = Object.entries(resourceTypes ?? {}).sort((a, b) => b[1] - a[1])[0]?.[0]
        return [
          {
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: [c.lon, c.lat] },
            properties: {
              id,
              name: researchLocationDisplayName({ id, name }),
              dominant,
              count: totalPublications + (totalPublications === 1 ? ' publication' : ' publications'),
            },
          },
        ]
      }),
    }
  }
  const fc = l.parts
    ? await readQueryInParts(l.data, l.parts, (path) => r.json(path), r.signal)
    : await r.json<GeoJSON.FeatureCollection>(l.data)
  if (fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) throw Error('No map features returned.')
  if (l.cimd) joinCimd(fc, await r.json('/data/cimd/prince_george_cimd_2021.json'))
  const { attributes: join, restrict } = l
  if (restrict) fc.features = fc.features.filter((f) => restrict.values.includes(f.properties?.[restrict.key]))
  if (join) {
    if (!allowed(join.data)) throw Error('Unknown attribute source.')
    const attrs = await r.json<Record<string, Record<string, unknown>[]>>(join.data)
    const rows = attrs[join.recordsProperty ?? 'records']
    if (!Array.isArray(rows)) throw Error('Missing attribute table.')
    const byId = new Map(rows.map((row) => [String(row[join.attributeProperty]), row]))
    fc.features = fc.features.map((f) => {
      const extra = byId.get(String(f.properties?.[join.boundaryProperty]))
      return extra ? { ...f, properties: { ...f.properties, ...extra } } : f
    })
  }
  return fc
}
export const sourceKey = (l: LayerDefinition) =>
  JSON.stringify([l.data, l.attributes, l.restrict, l.parts, l.locations, l.cimd])
// Keep only sources in the current frame. An aborted frame never replaces the last visible one.
export class SceneSources {
  private climate = new ClimateBlocks()
  private shown = new Map<string, GeoJSON.FeatureCollection>()
  async load(r: Reader, styles: SceneLayer[], view?: View) {
    const next = new Map<string, GeoJSON.FeatureCollection>()
    const layers: PaintedLayer[] = []
    for (const style of styles) {
      const l = style.layer
      if (r.signal.aborted) throw Error('Cancelled')
      if (!allowed(l.data)) throw Error('Unsupported project source.')
      if (l.webMap) layers.push(...(await webMapLayers(r, style, view)))
      else if (l.format === 'pmtiles') {
        if (!l.sourceLayer || !l.data.startsWith('https://data.map.ahmad.sh/')) throw Error('Invalid vector archive.')
        layers.push({ style })
      } else if (l.format === 'climate-grid') {
        layers.push({ style, source: await this.climate.surface(r, style, view), units: l.climate?.units })
      } else if (l.numeric) {
        const { paint, ...rest } = await portalGrid(r, style)
        layers.push({ style: { ...style, fillColor: paint }, ...rest })
      } else {
        const key = sourceKey(l)
        const source = this.shown.get(key) ?? next.get(key) ?? (await collection(r, l))
        next.set(key, source)
        layers.push({ style, source })
      }
    }
    if (r.signal.aborted) throw Error('Cancelled')
    this.shown = next
    return layers
  }
}
export function featureDetails({ style, units, readings }: PaintedLayer, p: Record<string, unknown>) {
  const { layer: l } = style
  const title =
    units && typeof p.value === 'number'
      ? p.value.toLocaleString('en-CA', { maximumFractionDigits: 3 }) + ' ' + units
      : String(p[l.selectionTitleProperty ?? l.labelProperty] ?? p[l.labelProperty] ?? p[l.idProperty] ?? style.label)
  const measure = l.measure
  const row = readings?.[String(p[l.idProperty])]
  const value = row ? row.score : measure ? p[measure.property] : undefined
  const reading = measure
    ? typeof value === 'number'
      ? (value.toLocaleString('en-CA', { maximumFractionDigits: 4 }) + ' ' + measure.units).trim()
      : 'No value'
    : undefined
  const rows = [
    style.label,
    reading,
    row?.detail ?? (l.selectionDetailProperty ? p[l.selectionDetailProperty] : null),
    style.category ? p[style.category.property] : null,
    l.climate
      ? [l.climate.horizon, l.climate.percentile, l.climate.season, l.climate.measure].filter(Boolean).join(' · ')
      : null,
    p.cellId,
  ]
  return {
    title,
    detail:
      [...new Set(rows.filter((x) => x != null && x !== '' && x !== title).map(String))].join('\n') ||
      'Selected map feature',
  }
}

/** Use the same visible features and titles as a tap on the project map. */
export function explorerRows(frame: Frame): import('@/lib/mapApps/places').Place[] {
  if (!frame.explorer) return []
  const rows = frame.layers.flatMap((layer) =>
    (layer.source?.features ?? []).flatMap(({ properties, geometry }) => {
      if (!geometry || !properties) return []
      const { title, detail } = featureDetails(layer, properties)
      const lines = detail.split('\n').filter((line) => line !== layer.style.label)
      return [
        {
          title,
          geometry,
          layer: layer.style.label,
          detail: frame.explorer === 'locations' ? lines.slice(0, 1) : lines,
        },
      ]
    }),
  )
  return rows.sort((a, b) => {
    const count = frame.explorer === 'locations' ? parseInt(b.detail[0]) - parseInt(a.detail[0]) : 0
    return count || a.title.localeCompare(b.title)
  })
}
