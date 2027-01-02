import { numericDomain } from '@pgmaps/geo-toolkit/scales'
import type { SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import { RAMPS, type Range } from '../attributes'
import type { Cloud } from '../cloud'
import { sourcePageView } from '../columns/sourceSettings'
import { displayTileValue, TILE_METRICS, tileValue, type TileMetric } from '../tileMetrics'
import type { TileMode } from '../viewState'
import type { ReturnStyle } from './OverlayControls'
import type { Product } from './products'
import type { Sheet, StackSettings } from './stack'

// Keep the decoder independent of the workbench and its worker imports.
const HOME: SceneCamera = { azimuth: -30, elevation: 28, zoom: 1, panX: 0, panY: 0 }

type Style = Pick<Sheet, 'ramp' | 'range' | 'mask' | 'reverse'>
interface Preferences {
  order: { id: string; visible: boolean }[]
  active: string
  styles: Map<string, Style>
  metric?: { key: TileMetric; mode: TileMode }
  /** The selected tile, numbered from 1 in the south-west. */
  tile?: number
  canopy?: string
  settings: StackSettings
  points: ReturnStyle
  camera: SceneCamera
}

function frameWidth(cloud: Cloud) {
  return Math.ceil(cloud.origin[0] + cloud.size) - Math.floor(cloud.origin[0])
}

function defaults(cloud: Cloud): Preferences {
  return {
    order: [],
    active: '',
    styles: new Map(),
    points: { visible: false, colour: 'height', size: 2 },
    settings: { mode: 'relief', gap: Math.round(frameWidth(cloud) * 0.26), gain: 1, markMissing: false },
    camera: HOME,
  }
}

// Only these model IDs and product IDs can ever leave the page. In particular
// an imported file's name, identifier, selected cell and style stay in memory.
function canopyModels(cloud: Cloud) {
  return cloud.models.filter(
    (m) =>
      m.semantic?.length === cloud.ids.length &&
      (m.id === 'fm' || m.id === 'sat' || (m.id === 'forainet' && cloud.elevation)),
  )
}

/** The plot's own sheets, known before anything is gridded. */
export function nativeIds(cloud: Cloud) {
  const ids = new Set<string>()
  if (cloud.rasters?.chm) ids.add('chm-source')
  if (cloud.rasters?.dsm || cloud.elevation || cloud.id === 'nazko') ids.add('dsm')
  if (cloud.rasters?.dsm || (!cloud.elevation && cloud.id !== 'nazko')) ids.add('height')
  if (cloud.rasters?.dtm || cloud.elevation) ids.add('dtm')
  if (canopyModels(cloud).length) ids.add('chm')
  if (cloud.tiles?.length && !cloud.detailTile) ids.add('tiles')
  return ids
}

const flag = (v: string) => v === '1' || v === '0'
const finite = (v: string) => v.length > 0 && v.length <= 25 && Number.isFinite(Number(v)) && String(Number(v)) === v

/** Check native grids and tile fields directly. Sampled maxima are constrained by
 * the return bounds here and by their exact grid when the panel is mounted. */
function validRange(cloud: Cloud, id: string, range: Range, metric: Preferences['metric']) {
  const [lo, hi] = range
  if (!Number.isFinite(Math.fround(lo)) || !Number.isFinite(Math.fround(hi))) return false
  if (id === 'tiles' && cloud.tiles) {
    const { key, mode } = metric ?? { key: 'n_trees', mode: 'fm' }
    const values = cloud.tiles
      .map((t) => displayTileValue(key, tileValue(t, key, mode)))
      .filter((n): n is number => n !== null)
    if (!values.length) return false
    const min = Math.min(...values),
      max = Math.max(...values)
    const span = Math.max(-min, max)
    return mode === 'delta' ? lo >= -span && hi <= span : lo >= min && hi <= max
  }
  const key = id === 'chm-source' ? 'chm' : id === 'dsm' || id === 'dtm' ? id : null
  const grid = key && cloud.rasters?.[key]
  if (grid) {
    let min = Infinity,
      max = -Infinity
    for (const value of grid.values) {
      if (value === null || value === grid.noData || !Number.isFinite(value)) continue
      min = Math.min(min, value)
      max = Math.max(max, value)
    }
    return lo >= min && hi <= max
  }
  if (id === 'chm' || id === 'height' || (id === 'dsm' && !cloud.elevation))
    return lo >= cloud.heightRange[0] && hi <= cloud.heightRange[1]
  if (cloud.elevation && (id === 'dsm' || id === 'dtm')) {
    let min = Infinity,
      max = -Infinity
    for (let i = 0; i < cloud.elevation.length; i++) {
      const value = cloud.elevation[i] - (id === 'dtm' ? cloud.positions[3 * i + 2] : 0)
      if (!Number.isFinite(value)) continue
      min = Math.min(min, value)
      max = Math.max(max, value)
    }
    // A mean over a constant inventory cell can differ from the raw input by a few ulps.
    return lo >= min - 1e-7 && hi <= max + 1e-7
  }
  return true
}

/** Parse only the view's own allowlist. Reject a malformed suffix as a unit. */
export function readRasterSettings(cloud: Cloud, hash: string): Preferences {
  const fallback = defaults(cloud)
  if (cloud.local || cloud.detailTile || !/^[#&]/.test(hash) || hash.length > 2001) return fallback
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  if (params.has('plot') && params.get('plot') !== cloud.id) return fallback
  if (params.has('panel') && params.get('panel') !== 'rasters') return fallback
  const out = defaults(cloud)
  const ids = nativeIds(cloud)
  // Older Nazko packs can have a separate, optional DTM.
  const allowed = (id: string) => ids.has(id) || (cloud.id === 'nazko' && id === 'dtm')
  const seen = new Set<string>()
  for (const [key, raw] of params) {
    if (!key.startsWith('rs')) continue
    if (seen.has(key) || !raw) return fallback
    seen.add(key)
    const parts = raw.split(',')
    switch (key) {
      case 'rsLayers': {
        const unique = new Set<string>()
        for (const token of parts) {
          const visible = !token.startsWith('-')
          const id = visible ? token : token.slice(1)
          if (!allowed(id) || unique.has(id)) return fallback
          unique.add(id)
          out.order.push({ id, visible })
        }
        if ([...ids].some((id) => !unique.has(id))) return fallback
        break
      }
      case 'rsActive':
        if (!allowed(raw)) return fallback
        out.active = raw
        break
      case 'rsMode':
        if (raw !== 'flat') return fallback
        out.settings.mode = raw
        break
      case 'rsGap':
        if (!finite(raw) || !Number.isInteger(+raw) || +raw < 1 || +raw > frameWidth(cloud)) return fallback
        out.settings.gap = +raw
        break
      case 'rsGain':
        if (!finite(raw) || !Number.isInteger(+raw * 4) || +raw < 0.25 || +raw > 5) return fallback
        out.settings.gain = +raw
        break
      case 'rsMissing':
        if (raw !== '1') return fallback
        out.settings.markMissing = true
        break
      case 'rsPoints': {
        const [visible, colour, size] = parts
        if (
          parts.length !== 3 ||
          !flag(visible) ||
          !(colour === 'height' || (colour === 'rgb' && cloud.rgb) || (colour === 'intensity' && cloud.intensity)) ||
          !finite(size) ||
          !Number.isInteger(+size * 2) ||
          +size < 1 ||
          +size > 6
        )
          return fallback
        out.points = { visible: visible === '1', colour, size: +size }
        break
      }
      case 'rsCanopy':
        if (!canopyModels(cloud).some((model) => model.id === raw)) return fallback
        out.canopy = raw
        break
      case 'rsMetric': {
        const metric = TILE_METRICS.find((m) => m.key === parts[0])
        const mode = parts[1]
        if (
          parts.length !== 2 ||
          !ids.has('tiles') ||
          !metric ||
          !(mode === 'fm' || (metric.modelDependent && (mode === 'sat' || mode === 'delta')))
        )
          return fallback
        out.metric = { key: metric.key, mode }
        break
      }
      case 'rsTile':
        if (!ids.has('tiles') || !/^[1-9]\d?$/.test(raw) || +raw > cloud.tiles!.length) return fallback
        out.tile = +raw
        break
      case 'rsStyle':
        for (const entry of raw.split('|')) {
          const [id, palette, reverse, mask, ...bounds] = entry.split(',')
          const ramp = (Object.keys(RAMPS) as Style['ramp'][]).find((name) => name === palette)
          if (!allowed(id) || out.styles.has(id) || !ramp || !flag(reverse) || !flag(mask)) return fallback
          let range: Range | null = null
          if (bounds.length) {
            if (bounds.length !== 2 || !bounds.every(finite) || +bounds[0] > +bounds[1]) return fallback
            range = [+bounds[0], +bounds[1]]
          }
          out.styles.set(id, { ramp, range, reverse: reverse === '1', mask: mask === '1' })
        }
        break
      case 'rsView': {
        if (parts.length !== 5 || !parts.every(finite)) return fallback
        const [azimuth, elevation, zoom, panX, panY] = parts.map(Number)
        if (
          Math.abs(azimuth) > 180 ||
          Math.abs(elevation) > 90 ||
          zoom < 0.5 ||
          zoom > 30 ||
          Math.abs(panX) > 10000 ||
          Math.abs(panY) > 10000
        )
          return fallback
        out.camera = { azimuth, elevation, zoom, panX, panY }
        break
      }
      default:
        return fallback
    }
  }
  for (const [id, style] of out.styles) {
    if (style.range && !validRange(cloud, id, style.range, out.metric)) return fallback
  }
  return out
}

function encode(cloud: Cloud, prefs: Preferences) {
  const { order, active, settings, styles, points, canopy, metric, tile, camera } = prefs
  const p = new URLSearchParams()
  if (order.length) p.set('rsLayers', order.map(({ id, visible }) => (visible ? '' : '-') + id).join(','))
  if (active) p.set('rsActive', active)
  if (settings.mode === 'flat') p.set('rsMode', 'flat')
  if (settings.gap !== defaults(cloud).settings.gap) p.set('rsGap', String(settings.gap))
  if (settings.gain !== 1) p.set('rsGain', String(settings.gain))
  if (settings.markMissing) p.set('rsMissing', '1')
  if (points.visible || points.colour !== 'height' || points.size !== 2)
    p.set('rsPoints', [+points.visible, points.colour, points.size].join(','))
  if (canopy) p.set('rsCanopy', canopy)
  if (metric) p.set('rsMetric', [metric.key, metric.mode].join(','))
  if (tile) p.set('rsTile', String(tile))
  if (styles.size)
    p.set(
      'rsStyle',
      [...styles].map(([id, s]) => [id, s.ramp, +s.reverse, +s.mask, ...(s.range ?? [])].join(',')).join('|'),
    )
  const { azimuth, elevation, zoom, panX, panY } = camera
  const view = [+azimuth.toFixed(2), +elevation.toFixed(2), +zoom.toFixed(3), Math.round(panX), Math.round(panY)]
  if (
    view.join(',') !== [HOME.azimuth, HOME.elevation, HOME.zoom, HOME.panX, HOME.panY].join(',') &&
    Math.abs(view[3]) <= 10000 &&
    Math.abs(view[4]) <= 10000
  )
    p.set('rsView', view.join(','))
  return p.size ? '&' + p.toString() : ''
}

export function rasterCode(cloud: Cloud, hash: string): string {
  return encode(cloud, readRasterSettings(cloud, hash))
}

export interface RasterState {
  sheets: Sheet[]
  active: string
  settings: StackSettings
  points: ReturnStyle
  camera: SceneCamera
  tile?: number | null
}

export function nativeCode(cloud: Cloud, initial: Sheet[], state: RasterState) {
  const ids = nativeIds(cloud)
  const native = state.sheets.filter((s) => ids.has(s.id) || (s.id === 'dtm' && cloud.id === 'nazko'))
  const prefs: Preferences = {
    ...defaults(cloud),
    settings: state.settings,
    points: state.points,
    camera: state.camera,
    tile: state.tile ?? undefined,
  }
  if (native.some((s, i) => s.id !== initial[i]?.id || s.visible !== initial[i]?.visible))
    prefs.order = native.map(({ id, visible }) => ({ id, visible }))
  if (state.active !== native[0]?.id && native.some((s) => s.id === state.active)) prefs.active = state.active
  for (const s of native) {
    const original = initial.find((i) => i.id === s.id)
    if (!original) continue
    if (s.id === 'chm' && s.model !== original.model)
      prefs.canopy = canopyModels(cloud).find((m) => m.label === s.model)?.id
    if (s.tile && (s.tile.key !== original.tile?.key || s.tile.mode !== original.tile?.mode))
      prefs.metric = { key: s.tile.key, mode: s.tile.mode }
    const ramp = s.tile?.mode === 'delta' ? 'Spectral' : original.ramp
    if (s.ramp !== ramp || s.reverse || s.mask || s.range) prefs.styles.set(s.id, s)
  }
  return encode(cloud, prefs)
}

export function restoreLayers(
  cloud: Cloud,
  initial: Sheet[],
  canopies: Product[],
  prefs: Preferences,
  metricProduct: (key: TileMetric, mode: TileMode) => Product,
): RasterState {
  const { order, styles, metric, canopy, active, settings, points, camera, tile } = prefs
  const arranged = order.flatMap((entry) => {
    const sheet = initial.find((s) => s.id === entry.id)
    return sheet ? [{ ...sheet, visible: entry.visible }] : []
  })
  const sheets = [...arranged, ...initial.filter((s) => !arranged.some((a) => a.id === s.id))].map((s) => {
    let sheet = s
    if (s.tile && metric) sheet = { ...s, ...metricProduct(metric.key, metric.mode) }
    if (s.id === 'chm' && canopy) {
      const label = canopyModels(cloud).find((m) => m.id === canopy)?.label
      const product = canopies.find((p) => p.model === label)
      if (product) sheet = { ...s, ...product }
    }
    const style = styles.get(s.id)
    if (!style) return sheet
    const { range } = style
    if (range && (!sheet.domain || range[0] < sheet.domain[0] || range[1] > sheet.domain[1])) return sheet
    return { ...sheet, ...style }
  })
  return {
    sheets,
    active: sheets.some((s) => s.id === active) ? active : sheets[0].id,
    settings,
    points,
    camera,
    tile,
  }
}

/** A former `view=tiles` link as the raster link that shows the same tiles, or null for any other link. */
export function tilesFromLink(cloud: Cloud, hash: string): string | null {
  const p = new URLSearchParams(hash.slice(1, 2001))
  const { tiles } = cloud
  if (p.get('view') !== 'tiles' || p.has('panel') || !tiles?.length || cloud.local || cloud.detailTile) return null
  if (p.has('plot') && p.get('plot') !== cloud.id) return null
  const info = TILE_METRICS.find((m) => m.key === p.get('metric')) ?? TILE_METRICS.find((m) => m.key === 'n_trees')!
  const mode = (['sat', 'delta'] as const).find((mode) => info.modelDependent && mode === p.get('compare')) ?? 'fm'
  const values = tiles.map((tile) => displayTileValue(info.key, tileValue(tile, info.key, mode)))
  const full = numericDomain(values)
  const asked = p.get('tileRange')?.split(',') ?? []
  const wanted: Range | null =
    full && asked.length === 2 && asked.every((v) => v.trim() && Number.isFinite(+v)) ? [+asked[0], +asked[1]] : null
  const mask = !!wanted && wanted[0] <= wanted[1] && wanted[0] >= full![0] && wanted[1] <= full![1]
  let range = mask ? wanted : numericDomain(values, [0.05, 0.95])
  if (!mask && range && mode === 'delta') {
    // Differences had a scale with zero in the middle.
    const span = Math.max(-range[0], range[1])
    range = [-span, span]
  }
  const tile = Number(p.get('tile'))
  const prefs: Preferences = {
    ...defaults(cloud),
    order: [...nativeIds(cloud)].map((id) => ({ id, visible: id === 'tiles' })),
    active: 'tiles',
    metric: { key: info.key, mode },
    // These were the tiles the page opened with.
    tile: Number.isInteger(tile) && tile >= 1 && tile <= tiles.length ? tile : tiles.length === 16 ? 6 : 13,
    styles: new Map([['tiles', { ramp: mode === 'delta' ? 'Spectral' : 'Viridis', reverse: false, mask, range }]]),
  }
  return '#plot=' + cloud.id + '&panel=rasters' + encode(cloud, prefs)
}

/** Raster and voxel links once kept a camera of their own. Open them from where they were shared. */
export function linkedCamera(cloud: Cloud, hash: string): SceneCamera | null {
  const params = new URLSearchParams(hash.slice(1, 2001))
  const voxels = sourcePageView(cloud, hash)
  if (voxels) return voxels.camera
  if (params.get('panel') !== 'rasters' || !params.has('rsView')) return null
  const { camera } = readRasterSettings(cloud, hash)
  return camera === HOME ? null : camera
}
