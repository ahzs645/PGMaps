import clip from 'polygon-clipping'
import { rasterDeps } from '@/components/raster-data/rasterDeps'
import { rasterSource } from '@/lib/rasterSources/catalogue'
import { groundCellM, readSourceWindows } from '@/lib/rasterSources/read'
import { windowCellOf } from '@/lib/rasterSources/window'
import { vegetationLayer as vriLayer, vegetationFilter, vegetationColumns } from './province'
import { wfsRead, type RawFeature } from '@/lib/forestry/wfsReads'
import { albersToLngLat } from '@/lib/geo/bcAlbers'
import { gunzipSync, strFromU8 } from 'fflate'
import {
  bounds,
  frame,
  lonLat,
  projected,
  rectangle,
  unpack,
  type Example,
  type Shape,
  type Surface,
  type Frame,
  type Stand,
  type Mix,
} from './grid'
import type { Settings, Inventory } from './inventory'
import type { Forest } from './model'
import forestUrl from './inputs/forest.gz?url'
import quesnel from './inputs/quesnel.gz?url'
import thompson from './inputs/thompson.gz?url'
import omineca from './inputs/omineca.gz?url'
import qCloud from './inputs/quesnel-returns.gz?url'
import tCloud from './inputs/thompson-returns.gz?url'
import oCloud from './inputs/omineca-returns.gz?url'

export type Source = Example['value'] | 'local' | 'paired' | 'satellite'
export interface Request {
  shape: Shape
  source: Source
  surface?: File
  terrain?: File
  settings: Settings
  layer?: File
  vri: boolean
}
export type Reply = { inventory: Inventory } | { error: string }
const clouds = { quesnel: qCloud, thompson: tCloud, omineca: oCloud }
const urls = { quesnel, thompson, omineca }
async function asset(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw Error('Could not load the BC inventory assets. Retry with a connection.')
  const bytes = new Uint8Array(await response.arrayBuffer())
  return JSON.parse(strFromU8(bytes[0] === 31 && bytes[1] === 139 ? gunzipSync(bytes) : bytes))
}
export const loadModel = (): Promise<Forest> => asset(forestUrl)
function extent({ x, y, width, height }: Frame) {
  return rectangle(x, y - height, x + width, y)
}
async function raster(f: Frame, file?: File) {
  const box = bounds(lonLat(extent(f)))
  const online = rasterSource('meta-chm-v2')!
  const windows = await readSourceWindows(
    file ? { ...online, access: { kind: 'files' } } : online,
    box,
    { maxCells: 8000000, targetCellM: 0, files: file ? [file] : [] },
    rasterDeps(AbortSignal.timeout(90000)),
  )
  const w = windows[0]
  if (!w) throw Error('This raster misses the boundary. Select a GeoTIFF that covers the property.')
  if (
    w.overview ||
    groundCellM(w.epsg, Math.abs(w.cell[0]), box[1]) > 1.1 ||
    groundCellM(w.epsg, Math.abs(w.cell[1]), box[1]) > 1.1
  )
    throw Error('Use a height raster with 1 m cells or finer at native resolution.')
  const index = windowCellOf(w)
  const z = new Float32Array(f.width * f.height).fill(NaN)
  for (let i = 0; i < z.length; i++) {
    const [x, y] = index(...albersToLngLat(f.x + (i % f.width) + 0.5, f.y - Math.floor(i / f.width) - 0.5))
    if (x < 0 || y < 0 || x >= w.width || y >= w.height) continue
    const value = w.data[Math.floor(y) * w.width + Math.floor(x)]
    if (value !== w.nodata && Number.isFinite(value)) z[i] = value
  }
  return { z, names: w.sources }
}
async function vegetation(f: Frame): Promise<Stand[]> {
  const bb = bounds(lonLat(extent(f)))
  const { features, truncated } = await wfsRead({
    fetch,
    signal: AbortSignal.timeout(15000),
    layer: vriLayer,
    filter: vegetationFilter(bb),
    propertyName: vegetationColumns,
    sortBy: 'FEATURE_ID',
    cap: 1000,
  })
  if (truncated) throw Error('Reduce the property extent to read all VRI polygons.')
  return toStands(f, features)
}
async function localVri(f: Frame, file: File) {
  if (file.size > 20_000_000) throw Error('Use a WGS84 VRI GeoJSON smaller than 20 MB.')
  const input = JSON.parse(await file.text())
  if (!Array.isArray(input.features) || input.features.length >= 1000)
    throw Error('Use a complete rank-one VRI GeoJSON with fewer than 1,000 stands.')
  const stands = toStands(f, input.features)
  if (!stands.length) throw Error('No VRI polygon overlaps the property window.')
  return stands
}
function toStands(f: Frame, features: RawFeature[]): Stand[] {
  return features.flatMap(({ geometry: g, properties: p }) => {
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) return []
    if (!p || p.FEATURE_ID == null || !('SPECIES_CD_1' in p)) throw Error('Use the rank-one VRI export in WGS84.')
    const polygons = clip.intersection(extent(f), projected({ type: 'Feature', geometry: g, properties: {} }))
    if (!polygons.length) return []
    const number = (key: string) => (typeof p[key] === 'number' ? p[key] : null)
    const mix: Mix = {}
    for (let i = 1; i <= 6; i++) {
      const k = p['SPECIES_CD_' + i],
        v = number('SPECIES_PCT_' + i)
      if (typeof k === 'string' && v) mix[k] = v
    }
    const parts = ['WHOLE_STEM', 'BRANCH', 'BARK', 'FOLIAGE'].map((k) => number(k + '_BIOMASS_PER_HA'))
    return [
      {
        id: String(p.FEATURE_ID),
        polygons,
        mix,
        zone: typeof p.BEC_ZONE_CODE === 'string' ? p.BEC_ZONE_CODE : null,
        year: number('REFERENCE_YEAR'),
        height: number('PROJ_HEIGHT_1'),
        age: number('PROJ_AGE_1'),
        closure: number('CROWN_CLOSURE'),
        basal: number('BASAL_AREA'),
        live: number('VRI_LIVE_STEMS_PER_HA'),
        dead: number('VRI_DEAD_STEMS_PER_HA'),
        biomass: parts.every((v) => v !== null) ? parts.reduce((a, b) => a + b, 0) : null,
      },
    ]
  })
}
export async function readSurface(input: Request): Promise<Surface> {
  const { source, surface, terrain, shape } = input
  const f = frame(shape)
  if (source !== 'local' && source !== 'paired' && source !== 'satellite') {
    const [input, echoes] = await Promise.all([asset(urls[source]), asset(clouds[source]).catch(() => undefined)])
    const s = unpack(input)
    if (echoes) {
      s.echoes = echoes
      s.sources.push(echoes.url)
    }
    if (clip.difference(shape, extent(s)).length)
      throw Error('Outside this 360 m sample. Choose local files or the satellite estimate.')
    return s
  }
  const estimated = source === 'satellite'
  if (!estimated && (!surface || (source === 'paired' && !terrain)))
    throw Error('Select the required GeoTIFF files before running.')
  const { z: canopy, names: sources } = await raster(f, estimated ? undefined : surface)
  const ground = source === 'paired' ? await raster(f, terrain) : null
  if (ground) sources.push(...ground.names)
  for (let i = 0; i < canopy.length; i++) {
    const v = canopy[i] - (ground ? ground.z[i] : 0)
    canopy[i] = v >= -1 && v <= 80 ? Math.max(0, v) : NaN
  }
  const stands = input.layer ? await localVri(f, input.layer) : input.vri ? await vegetation(f).catch(() => []) : []
  if (stands.length) sources.push(input.layer?.name ?? vriLayer)
  return { ...f, canopy, ground: ground?.z, sources, stands, estimated }
}
