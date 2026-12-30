import type { AtlasData } from '@pgmaps/atlas/model'
import type { PlanTile } from '@/maps/project-story/editorial/adapters/praguePlans'
import type { ProjectGlobeMap } from '@/lib/mapApps/projectMaps'
import { atlasIndicators, flightLayers, linkedAreas, type Choice, type Filters } from './linkedViews'
import { loadRecords, portalTiles } from './explorerData'
import { powerDetails, powerPaint } from './bcPower'
import { loadResearchLayer, type ResearchLayer } from './researchMaps'
import { researchBoundaryData } from '@/maps/project-explorer/adapters/researchMap'
import { areaLayer, type AreaPanel } from './areaData'
import type { Book } from './book'
import { bcDaManifest, daCode, overviewPaths } from '@/lib/studyArea/bcDa'
import { baseEdits, type Edits, type Model } from './model'
import type { LegendEntry, LegendSection } from '@/lib/mapApps/legend'
import { ArcgisCache, webMapLayers } from './arcgis'
import type { SceneLayer, LayerDefinition } from '@/lib/mapApps/projectScene'
import { readQueryInParts } from '@/lib/arcgisQueryParts'
import type { Reader } from '../maps/source'
import { publicPath } from '../offline/versions'
import type { View } from '../offline/area'
import { joinCimd } from './presets'
import { indexPointData } from './indexPoints'
import { mobilityGrid, mobilityLayer, gridInputs, liveGrid, gridFeatures, gridRecipe } from './walkability'
import { climateReading, scenarioName } from '@/maps/project-story/adapters/climateBands'
import { ClimateBlocks, portalGrid } from './climate'
import { preparePoints } from './pointData'
import { observationArchive, probeObservationTiles, type ObservationTiles } from '@/lib/mapApps/observationTiles'

export type StoryKeyEntry = LegendEntry
export type PaintedLayer = {
  minZoom?: number
  area?: AreaPanel
  style: SceneLayer
  tiles?: ObservationTiles
  facets?: {
    region?: { title: string; count: number; description?: string }
    preview?: string
    title?: string
    ranking?: { title: string; limit: number }
    filtered: boolean
    types: { id: string; label: string; color: string; count: number; selected: boolean }[]
    locations: { id: string; name: string; count: number; selected: boolean; excluded: boolean }[]
    timeline: boolean
    decades: { decade: number; total: number; selected: boolean }[]
  }
  recordColors?: string[]
  proportional?: boolean
  warning?: string
  missingRaster?: boolean
  controls?: Choice[]
  records?: {
    label: string
    rows: (import('@/lib/mapApps/places').Place & {
      recordId: string | number
      tags: string[]
      sites: { id: string; name: string }[]
    })[]
  }
  search?: string
  summary?: string
  source?: GeoJSON.FeatureCollection
  readings?: Record<string, { score: number; detail: string }>
  raster?: {
    tiles: string[]
    tileSize?: number
    minzoom?: number
    maxzoom?: number
    opacity: number
    plan?: { images: PlanTile[]; catalogue: string }
  }
  scenario?: string
  units?: string
  sourceOpacity?: number
  legend?: StoryKeyEntry[]
  legendColumns?: LegendSection['columns']
  credit?: string
}
export type ProjectDisplay =
  | { kind: 'globe'; config: ProjectGlobeMap; hub?: string; destination?: string; routes: boolean; airports: boolean }
  | { kind: 'atlas'; data: AtlasData }
export type Frame = {
  areaFocus?: import('./useAreaFrame').AreaFocus
  selectArea?: (id?: string) => void
  search?: import('../components/native/Sheet.types').SheetProps['search']
  selectCategory?: (layer: string, properties: GeoJSON.GeoJsonProperties) => boolean
  focusRecord?: (id: string) => void
  display?: ProjectDisplay
  chapter?: number
  explorer?: import('./book').Book['explorer']
  layers: PaintedLayer[]
  pins: GeoJSON.FeatureCollection
  sceneLegend?: StoryKeyEntry[]
}
function allowed(path: string) {
  return (
    publicPath(path) ||
    /^https:\/\/ddcnorth\.com\/assets\/stories\/from-map-to-decision\/[a-z0-9_-]+\.geojson$/.test(path) ||
    /^https:\/\/(?:data\.map\.ahmad\.sh|services1\.arcgis\.com|maps\.gov\.bc\.ca|projects\.ahmadjalil\.com)\//.test(
      path,
    )
  )
}
async function collection(r: Reader, l: LayerDefinition, model?: Model): Promise<GeoJSON.FeatureCollection> {
  if (model && l.geometry === 'point') return indexPointData(r, l, model)
  if (model && l.id === mobilityLayer.id) return mobilityGrid(model.slug)
  if (l.data === bcDaManifest) {
    if (!model?.chunks?.length) throw Error('The regional census inputs need an update.')
    const paths = new Set(overviewPaths(await r.json(bcDaManifest)))
    const wanted = new Set(model.rows.map((row) => row.region.id.split(':').at(-1)))
    const features: GeoJSON.Feature[] = []
    for (const path of model.chunks) {
      if (r.signal.aborted) throw Error('Cancelled')
      if (!paths.has(path)) throw Error('The census overview has changed. Update the app to load these boundaries.')
      const chunk = await r.json<GeoJSON.FeatureCollection>(path)
      for (const f of chunk.features) {
        const code = daCode(f.properties)
        if (wanted.delete(code))
          features.push({
            ...f,
            properties: { boundaryCode: code, boundaryName: f.properties?.boundaryName ?? 'DA ' + code },
          })
      }
    }
    if (wanted.size) throw Error('The boundary coverage does not match the index.')
    return { type: 'FeatureCollection', features }
  }
  const fc = l.parts
    ? await readQueryInParts(l.data, l.parts, (path) => r.json(path), r.signal)
    : await r.json<GeoJSON.FeatureCollection>(l.data)
  if (fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) throw Error('No map features returned.')
  if (l.cimd) joinCimd(fc, await r.json('/data/cimd/prince_george_cimd_2021.json'))
  const { attributes: join, restrict } = l
  if (l.id === 'watershed' && restrict && restrict.values.length === 1)
    return researchBoundaryData(fc, restrict.key, String(restrict.values[0]))
  if (restrict)
    fc.features = fc.features.filter((f) =>
      restrict.values.some((v) => String(v) === String(f.properties?.[restrict.key])),
    )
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
export const sourceKey = (l: LayerDefinition) => JSON.stringify([l.data, l.attributes, l.restrict, l.parts, l.cimd])
// Keep only sources in the current frame. An aborted frame never replaces the last visible one.
export class SceneSources {
  constructor(
    private readonly book?: Book,
    private readonly archiveUrl?: (path: string) => string,
  ) {}
  private readonly archives = new Map<string, ObservationTiles>()
  private masks?: ReturnType<typeof gridInputs>
  private atlasData?: AtlasData
  display(filters: Filters = {}, hidden: string[] = []): ProjectDisplay | undefined {
    const globe = this.book?.project?.globeMap
    if (globe)
      return {
        kind: 'globe',
        config: globe,
        hub: filters.hub,
        destination: filters.destination,
        routes: !hidden.includes('routes'),
        airports: !hidden.includes('airports'),
      }
    if (this.atlasData) {
      const data = this.atlasData
      return {
        kind: 'atlas',
        data: { ...data, initial: atlasIndicators(data, filters) },
      }
    }
  }
  private atlas?: ReturnType<typeof linkedAreas>
  private research = new Map<string, ResearchLayer>()
  private records?: Awaited<ReturnType<typeof loadRecords>>
  private climate = new ClimateBlocks()
  private arcgis = new ArcgisCache()
  private portalGrids = new Map<string, Awaited<ReturnType<typeof portalGrid>>>()
  private shown = new Map<string, GeoJSON.FeatureCollection>()
  retryMissingImagery() {
    this.arcgis.retryMissing()
  }
  async load(r: Reader, styles: SceneLayer[], view?: View, filters: Filters = {}, edits: Edits = baseEdits) {
    const p = this.book?.project
    const w = p?.workspace
    if (r.signal.aborted) throw Error('Cancelled')
    if (p?.globeMap) return flightLayers(p.globeMap, styles, filters)
    const next = new Map<string, GeoJSON.FeatureCollection>()
    const grids = new Map<string, Awaited<ReturnType<typeof portalGrid>>>()
    const layers: PaintedLayer[] = []
    for (const style of styles) {
      const l = style.layer
      if (r.signal.aborted) throw Error('Cancelled')
      if (p?.portalMap && l.data === p.portalMap.endpoint) {
        layers.push(...portalTiles(p.portalMap, style))
        continue
      }
      if (!allowed(l.data)) throw Error('Unsupported project source.')
      if (p?.researchMap && p.researchMap !== 'bc-power') {
        const paint = this.research.get(l.data) ?? (await loadResearchLayer(r, l.data))
        if (r.signal.aborted) throw Error('Cancelled')
        this.research.set(l.data, paint)
        layers.push(paint(style, filters))
        continue
      }
      if (w?.type === 'linked-maps') {
        if (!publicPath(w.data)) throw Error('Unknown linked map.')
        if (!this.atlas) {
          const data = await r.json<AtlasData>(w.data)
          const atlas = linkedAreas(data, w)
          if (r.signal.aborted) throw Error('Cancelled')
          this.atlasData = { ...data, initial: w.initial }
          this.atlas = atlas
        }
        layers.push(this.atlas(style, filters))
        continue
      }
      if (w?.type === 'map-explorer' && l.id === 'records') {
        if (!this.records) {
          const records = await loadRecords(r, w)
          if (r.signal.aborted) throw Error('Cancelled')
          this.records = records
        }
        layers.push(this.records(style, filters))
        continue
      }
      if (l.webMap) layers.push(...(await webMapLayers(r, style, view, this.arcgis)))
      else if (l.format === 'pmtiles') {
        if (!l.sourceLayer || !l.data.startsWith('https://data.map.ahmad.sh/')) throw Error('Invalid vector archive.')
        layers.push({ style })
      } else if (l.format === 'climate-grid') {
        layers.push({
          style,
          ...(await this.climate.surface(r, style, view, this.book?.workspace.layers)),
          units: l.climate?.units,
        })
      } else if (l.numeric) {
        const grid = this.portalGrids.get(l.data) ?? (await portalGrid(r, style))
        grids.set(l.data, grid)
        const { paint, ...rest } = grid
        layers.push({ style: { ...style, fillColor: paint }, ...rest })
      } else {
        if (this.archiveUrl && !l.restrict && !l.parts && !l.cimd && !l.measure) {
          const archive = observationArchive(l)
          if (archive) {
            const tiles =
              this.archives.get(archive.path) ??
              (await probeObservationTiles(archive, this.archiveUrl(archive.path), r.signal))
            if (tiles) {
              this.archives.set(archive.path, tiles)
              layers.push({ style, tiles })
              continue
            }
          }
        }
        const model = this.book?.model
        const recipe = l.id === mobilityLayer.id && model ? gridRecipe(model, edits) : undefined
        const key = sourceKey(l) + (recipe ? JSON.stringify(recipe) : '')
        let source = this.shown.get(key) ?? next.get(key)
        if (!source) {
          try {
            if (recipe && model && JSON.stringify(recipe) !== JSON.stringify(gridRecipe(model, baseEdits))) {
              // Coalesce slider changes. Keep the displayed grid until its replacement is complete.
              await new Promise((resolve) => setTimeout(resolve, 125))
              if (r.signal.aborted) throw Error('Cancelled')
              source = gridFeatures(await liveGrid((this.masks ??= gridInputs()), recipe, r.signal))
            } else {
              source = await collection(r, l, model)
              if (l.geometry === 'point' && this.book) await preparePoints(this.book, source, l.data, r.signal)
            }
          } catch (error) {
            if (w?.type === 'map-explorer' && l.id === 'watershed' && !r.signal.aborted) {
              layers.push({
                style,
                source: { type: 'FeatureCollection', features: [] },
                warning: 'The watershed boundary is unavailable.',
                legend: [],
              })
              continue
            }
            if (!this.book?.model || l.geometry !== 'point' || r.signal.aborted) throw error
            // A failed optional source must not take the regional scores down with it.
            layers.push({
              style,
              source: { type: 'FeatureCollection', features: [] },
              warning: style.label + ' could not be loaded.',
              legend: [],
            })
            continue
          }
        }
        next.set(key, source)
        if (p?.researchMap === 'bc-power') {
          layers.push(powerPaint(style, source))
          continue
        }
        const level = w?.type === 'area-explorer' ? w.levels.find((level) => level.data === l.data) : undefined
        layers.push(
          level && w?.type === 'area-explorer' ? areaLayer(w, level, source, style, filters) : { style, source },
        )
      }
    }
    if (r.signal.aborted) throw Error('Cancelled')
    this.shown = next
    this.portalGrids = grids
    return layers
  }
}
export function featureDetails({ style, units, readings, scenario }: PaintedLayer, p: Record<string, unknown>) {
  const { layer: l } = style
  if (l.data.startsWith('/data/bc-power/')) {
    const info = powerDetails(l.data, p)
    if (info) return info
  }
  if (l.climate && typeof p.value === 'number' && typeof p.cellId === 'string') {
    const { title, period, method, cell, stored } = climateReading(
      { ...l.climate, value: p.value, cellId: p.cellId },
      scenario ?? scenarioName(),
    )
    return { title, detail: [period, method, cell, stored].join('\n') }
  }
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
    style.category ? (p.categoryLabel ?? p[style.category.property]) : null,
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
  const rows = frame.layers
    .filter((layer) => layer.style.layer.id !== 'watershed')
    .flatMap((layer) =>
      (layer.source?.features ?? []).flatMap(({ properties, geometry }) => {
        if (!geometry || !properties) return []
        const { title, detail } = featureDetails(layer, properties)
        const lines = detail.split('\n').filter((line) => line !== layer.style.label)
        return [
          {
            title,
            geometry,
            layer: layer.style.label,
            detail:
              frame.explorer === 'locations'
                ? lines.slice(0, 1)
                : frame.explorer === 'areas'
                  ? lines.slice(0, 3)
                  : lines,
          },
        ]
      }),
    )
  if (frame.explorer === 'areas') return rows
  return rows.sort((a, b) => {
    const count = frame.explorer === 'locations' ? parseInt(b.detail[0]) - parseInt(a.detail[0]) : 0
    return count || a.title.localeCompare(b.title)
  })
}
