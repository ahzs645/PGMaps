import { numericDomain } from '@pgmaps/geo-toolkit/scales'
import type { SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import { RAMPS, type Ramp, type Range } from '../attributes'
import type { Cloud } from '../cloud'
import { overlayFrame, type OverlayStyle } from './sampleOverlay'
import { clampModes, countModes, sourceDefaults, type CountLimits, type CountMode } from './sourceScale'
import { addressIndex, type SourceFilter } from './sourceScene'

export interface SourceSettings {
  camera: SceneCamera
  ramp: Ramp
  reverse: boolean
  mode: CountLimits
  shading: CountMode
  custom: Range | null
  filter: SourceFilter
  dots: OverlayStyle
  rendering: 'cubes' | 'centres'
  /** Original published grid address. Display indices change whenever a filter changes. */
  cell: number | null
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

/** Read display settings without building a scene, colour distribution or sample geometry. */
export function readSourceSettings(cloud: Cloud, hash: string): SourceSettings {
  const raw = hash.replace(/^#/, '')
  const available = cloud.voxels && !cloud.local && !cloud.detailTile && /^[#&]/.test(hash) && raw.length <= 2000
  const p = new URLSearchParams(available ? raw : '')
  const matches = (key: string, value: string) => !p.has(key) || (p.getAll(key).length === 1 && p.get(key) === value)
  const sameSurvey = matches('plot', cloud.id) && matches('panel', 'counts')
  const get = (key: string) => {
    if (!sameSurvey) return ''
    const values = p.getAll(key)
    return values.length === 1 ? values[0] : ''
  }
  const initial = defaults(cloud)
  const settings: SourceSettings = {
    camera: readCamera(get('svcamera')) ?? HOME,
    ramp: (Object.keys(RAMPS) as Ramp[]).find((key) => key === get('svpalette')) ?? 'Forest',
    reverse: get('svreverse') === '1',
    mode: clampModes.find(({ value }) => value === get('svlimits'))?.value ?? initial.limits,
    shading: countModes.find(({ value }) => value === get('svshading'))?.value ?? initial.mode,
    custom: null,
    filter: { counts: null, starts: null },
    dots: 'off',
    rendering: get('svmode') === 'centres' ? 'centres' : 'cubes',
    cell: null,
  }
  const data = cloud.voxels
  if (!data || !sameSurvey || !p.size) return settings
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
  const overlay = get('svoverlay')
  if (overlay === 'white' || overlay === 'rgb') {
    const frame = overlayFrame(cloud)
    if (frame && (overlay === 'white' || frame.rgb)) settings.dots = overlay
  }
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
export function encodeSourceSettings(cloud: Cloud, settings: SourceSettings) {
  if (!cloud.voxels || cloud.local || cloud.detailTile) return ''
  const p = new URLSearchParams()
  const initial = defaults(cloud)
  const { rendering, dots, filter, ramp, reverse, mode, custom, shading, camera, cell } = settings
  if (rendering === 'centres') p.set('svmode', rendering)
  if (dots !== 'off') p.set('svoverlay', dots)
  if (filter.counts) p.set('svcounts', String(filter.counts))
  if (filter.starts) p.set('svheight', String(filter.starts))
  if (ramp !== 'Forest') p.set('svpalette', ramp)
  if (reverse) p.set('svreverse', '1')
  if (shading !== initial.mode) p.set('svshading', shading)
  if (mode !== initial.limits) p.set('svlimits', mode)
  if (mode === 'custom' && custom) p.set('svcustom', String(custom))
  const params = [camera.azimuth, camera.elevation, camera.zoom, camera.panX, camera.panY]
  const position = params.map((v) => Number(v.toFixed(4))).join(',')
  if (position !== [HOME.azimuth, HOME.elevation, HOME.zoom, HOME.panX, HOME.panY].join(',') && readCamera(position))
    p.set('svcamera', position)
  if (cell !== null) p.set('svcell', String(cell))
  return p.size ? '&' + p.toString() : ''
}

export function sourceCode(cloud: Cloud, hash: string): string {
  return encodeSourceSettings(cloud, readSourceSettings(cloud, hash))
}
