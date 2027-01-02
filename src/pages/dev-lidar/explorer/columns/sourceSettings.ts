import { numericDomain } from '@pgmaps/geo-toolkit/scales'
import type { SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import { RAMPS, type Ramp, type Range } from '../attributes'
import type { Cloud } from '../cloud'
import { columnLift } from './sourcePlacement'
import { clampModes, countModes, sourceDefaults, type CountLimits, type CountMode } from './sourceScale'
import { addressIndex, type SourceFilter } from './sourceScene'

export interface SourceSettings {
  ramp: Ramp
  reverse: boolean
  mode: CountLimits
  shading: CountMode
  custom: Range | null
  filter: SourceFilter
  rendering: 'cubes' | 'centres'
  /** Cubes with a gap around each, so the returns inside them can be seen. */
  small: boolean
  /** Original published grid address. Display indices change whenever a filter changes. */
  cell: number | null
}

/** What links of the former voxel page had besides: a camera of their own and dots for the returns. */
interface PageSettings {
  camera: SceneCamera
  dots: 'off' | 'rgb' | 'white'
}

// Match the explorer camera without importing the workbench or its worker entry points.
const HOME: SceneCamera = { azimuth: -30, elevation: 28, zoom: 1, panX: 0, panY: 0 }
const defaults = (cloud: Cloud) => sourceDefaults(cloud.id === 'nazko' ? '3794' : cloud.id)
const decimal = /^-?\d+(?:\.\d+)?$/

function readCamera(value: string): SceneCamera | null {
  const parts = value.split(',')
  if (parts.length !== 5 || !parts.every((part) => decimal.test(part))) return null
  const [azimuth, elevation, zoom, panX, panY] = parts.map(Number)
  if (
    Math.abs(azimuth) > 180 ||
    Math.abs(elevation) > 90 ||
    zoom < 0.5 ||
    zoom > 30 ||
    Math.abs(panX) > 10000 ||
    Math.abs(panY) > 10000
  )
    return null
  return { azimuth, elevation, zoom, panX, panY }
}

function readRange(value: string, bounds: Range, step: number): Range | null {
  const parts = value.split(',')
  if (parts.length !== 2 || !parts.every((part) => decimal.test(part))) return null
  const [a, b] = parts.map(Number)
  return a >= bounds[0] && b <= bounds[1] && a <= b && Number.isInteger(a / step) && Number.isInteger(b / step)
    ? [a, b]
    : null
}

/** One value of each setting, from a link that is about this plot and opens this layer. */
function linkReader(cloud: Cloud, hash: string) {
  const raw = hash.replace(/^#/, '')
  const available = cloud.voxels && !cloud.local && !cloud.detailTile && /^[#&]/.test(hash) && raw.length <= 2000
  const p = new URLSearchParams(available ? raw : '')
  const matches = (key: string, value: string) => !p.has(key) || (p.getAll(key).length === 1 && p.get(key) === value)
  const named = p.getAll('with').length === 1 && p.get('with')!.split(',').includes('source')
  const ours = p.size > 0 && matches('plot', cloud.id) && (named || matches('panel', 'counts'))
  return (key: string) => {
    const values = ours ? p.getAll(key) : []
    return values.length === 1 ? values[0] : ''
  }
}

function readPage(cloud: Cloud, hash: string): PageSettings {
  const get = linkReader(cloud, hash)
  const overlay = get('svoverlay')
  const known = overlay === 'white' || (overlay === 'rgb' && cloud.rgb?.length === cloud.positions.length)
  return {
    camera: readCamera(get('svcamera')) ?? HOME,
    // The page checked each return against the grid, so it offered dots only where the two were known to line up.
    dots: known && cloud.xy?.length && columnLift(cloud) ? overlay : 'off',
  }
}

/** Read display settings without building a scene or a colour distribution. */
export function readSourceSettings(cloud: Cloud, hash: string): SourceSettings {
  const get = linkReader(cloud, hash)
  const initial = defaults(cloud)
  const settings: SourceSettings = {
    ramp: (Object.keys(RAMPS) as Ramp[]).find((key) => key === get('svpalette')) ?? 'Forest',
    reverse: get('svreverse') === '1',
    mode: clampModes.find(({ value }) => value === get('svlimits'))?.value ?? initial.limits,
    shading: countModes.find(({ value }) => value === get('svshading'))?.value ?? initial.mode,
    custom: null,
    filter: { counts: null, starts: null },
    rendering: get('svmode') === 'centres' ? 'centres' : 'cubes',
    small: get('svgap') === '1' || readPage(cloud, hash).dots !== 'off',
    cell: null,
  }
  const data = cloud.voxels
  if (!data) return settings
  const {
    grid,
    voxel_size_m: [size],
    band_count,
  } = data.summary
  const filter = settings.filter
  if (get('svcounts') || get('svcustom')) {
    const full = numericDomain(data.counts)!
    filter.counts = readRange(get('svcounts'), full, 1)
    if (settings.mode === 'custom') settings.custom = readRange(get('svcustom'), full, 1)
  }
  filter.starts = readRange(get('svheight'), [0, (band_count - 1) * size], size)
  const id = get('svcell')
  if (/^\d{1,10}$/.test(id)) {
    const index = addressIndex(data.ids, Number(id))
    const start = Math.floor(Number(id) / (grid.width * grid.height)) * size
    const { counts, starts } = filter
    if (
      index >= 0 &&
      (!counts || (data.counts[index] >= counts[0] && data.counts[index] <= counts[1])) &&
      (!starts || (start >= starts[0] && start <= starts[1]))
    )
      settings.cell = Number(id)
  }
  return settings
}

/** Only the active display is shared. No local data, point coordinates or source URLs. */
export function encodeSourceSettings(cloud: Cloud, settings: SourceSettings, page?: PageSettings) {
  if (!cloud.voxels || cloud.local || cloud.detailTile) return ''
  const p = new URLSearchParams()
  const initial = defaults(cloud)
  const { rendering, small, filter, ramp, reverse, mode, custom, shading, cell } = settings
  if (rendering === 'centres') p.set('svmode', rendering)
  if (page && page.dots !== 'off') p.set('svoverlay', page.dots)
  else if (small) p.set('svgap', '1')
  if (filter.counts) p.set('svcounts', String(filter.counts))
  if (filter.starts) p.set('svheight', String(filter.starts))
  if (ramp !== 'Forest') p.set('svpalette', ramp)
  if (reverse) p.set('svreverse', '1')
  if (shading !== initial.mode) p.set('svshading', shading)
  if (mode !== initial.limits) p.set('svlimits', mode)
  if (mode === 'custom' && custom) p.set('svcustom', String(custom))
  const { azimuth, elevation, zoom, panX, panY } = page?.camera ?? HOME
  const position = [azimuth, elevation, zoom, panX, panY].map((v) => Number(v.toFixed(4))).join(',')
  if (position !== Object.values(HOME).join(',')) p.set('svcamera', position)
  if (cell !== null) p.set('svcell', String(cell))
  return p.size ? '&' + p.toString() : ''
}

/** The layer's settings in a link, as the layer writes them. */
export const sourceLayerCode = (cloud: Cloud, hash: string) =>
  encodeSourceSettings(cloud, readSourceSettings(cloud, hash))

/** The same for a link of the former voxel page, which also kept a camera and dots for the returns. */
export const sourceCode = (cloud: Cloud, hash: string) =>
  encodeSourceSettings(cloud, readSourceSettings(cloud, hash), readPage(cloud, hash))

/** How a link of the former voxel page set up the rest of the scene. Null for any other link. */
export function sourcePageView(cloud: Cloud, hash: string) {
  if (!cloud.voxels || new URLSearchParams(hash.slice(1, 2001)).get('panel') !== 'counts') return null
  const { camera, dots } = readPage(cloud, hash)
  return { camera, hidePoints: dots === 'off', colour: dots === 'rgb' ? ('rgb' as const) : null }
}
