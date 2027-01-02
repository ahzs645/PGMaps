import type { SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import { sourcePageView } from './columns/sourceSettings'
import { availableAttributes, channelFor, continuous, RAMPS, type Attribute, type Ramp, type Range } from './attributes'
import { hasBackdrop, type BackdropKey } from './overlays/backdrop'
import { hasTrees, type Cloud } from './cloud'
import {
  instanceScores,
  LAYER_KINDS,
  NO_FILTERS,
  SURFACES,
  type Filters,
  type LayerKind,
  type SceneMode,
  type SurfaceField,
} from './sceneData'
import { boxCode, readBox } from './tools/clip'
import { displayTileValue, tileValue, TILE_METRICS, type TileMetric } from './tileMetrics'

export const HOME: SceneCamera = { azimuth: -30, elevation: 28, panX: 0, panY: 0, zoom: 1 }
export const CANOPY: SceneCamera = { ...HOME, azimuth: 0, elevation: 17, zoom: 1.08, panY: -24 }
export const CANOPY_STYLE = {
  projection: 'perspective',
  ramp: 'Viridis',
  shape: 'square',
  edl: true,
  strength: 1.25,
  grid: false,
} as const
export const VIEWS = {
  Orbit: HOME,
  Top: { ...HOME, azimuth: 0, elevation: 90 },
  Bottom: { ...HOME, azimuth: 0, elevation: -90 },
  Front: { ...HOME, azimuth: 0, elevation: 0 },
  Back: { ...HOME, azimuth: 180, elevation: 0 },
  Left: { ...HOME, azimuth: 90, elevation: 0 },
  Right: { ...HOME, azimuth: -90, elevation: 0 },
}
/** A map is never seen from below. */
export const MAP_VIEWS = {
  Orbit: VIEWS.Orbit,
  Top: VIEWS.Top,
  Front: VIEWS.Front,
  Back: VIEWS.Back,
  Left: VIEWS.Left,
  Right: VIEWS.Right,
}
export type TileMode = 'fm' | 'sat' | 'delta'
export interface ViewState {
  /** The layer whose style, legend and exports are active. */
  mode: SceneMode
  /** Other layers drawn in the same scene, in LAYER_KINDS order. */
  also: LayerKind[]
  projection: 'orthographic' | 'perspective'
  model: string
  attribute: Attribute
  dimLowScores: boolean
  ramp: Ramp
  reverse: boolean
  scale: Range | null
  filters: Filters
  ghost: boolean
  fit: boolean
  cell: number
  minimum: number
  surface: SurfaceField
  flat: boolean
  edl: boolean
  /** Dark lines round what stands in front, in place of soft shading. */
  outline: boolean
  strength: number
  light: boolean
  snow: boolean
  hull: boolean
  sheet: BackdropKey | null
  hidePoints: boolean
  grid: boolean
  shape: 'circle' | 'square'
  size: number
  /** Points grow until they meet, as flat tiles or as balls, so sparse crowns look solid. */
  fill: false | 'flat' | 'round'
  /** Times the size at which they meet. */
  growth: number
  budget: number
  metric: TileMetric
  compare: TileMode
  tile: number
  /** Visible range in display units, including percentage points when comparing shares. */
  tileRange: Range | null
}
/** A model-specific metric opens the corresponding segmentation, while a difference opens assignment overlap. */
export function tileStyle(
  s: Pick<ViewState, 'metric' | 'attribute' | 'compare' | 'model'>,
): Pick<ViewState, 'attribute' | 'model'> {
  if (!TILE_METRICS.find((m) => m.key === s.metric)?.modelDependent) return { model: s.model, attribute: s.attribute }
  if (s.compare === 'delta') return { model: s.model, attribute: 'agreement' }
  // SegmentAnyTree does not supply ForestMamba scores.
  return { model: s.compare, attribute: s.attribute === 'score' && s.compare === 'sat' ? 'instance' : s.attribute }
}
/** Points can be drawn on their own, or with another layer whose style is active. */
export const pointMode = (s: Pick<ViewState, 'mode' | 'also'>): SceneMode =>
  s.also.includes('points') ? 'points' : s.mode
export type Patch = (value: Partial<ViewState>) => void
// Camera updates also render the legend and inspection rows. Keep their pinned-locale formatters.
const numberStyles = new Map<number, Intl.NumberFormat>()
export function num(v: number, digits = 0) {
  let fmt = numberStyles.get(digits)
  if (!fmt) {
    fmt = new Intl.NumberFormat('en-CA', { maximumFractionDigits: digits })
    numberStyles.set(digits, fmt)
  }
  return fmt.format(v)
}

const parse = (hash: string) => new URLSearchParams(hash.replace(/^#/, '').slice(0, 2000))
export const plotId = (hash: string) => parse(hash).get('plot')
export function readView(cloud: Cloud, hash: string) {
  const p = parse(hash)
  const number = (name: string, min: number, max: number, fallback: number) => {
    const v = Number(p.get(name))
    return p.get(name) && Number.isFinite(v) && v >= min && v <= max ? v : fallback
  }
  const choice = <T extends string>(name: string, choices: readonly T[], fallback: T): T =>
    choices.find((c) => c === p.get(name)) ?? fallback
  const flag = (k: string) => p.get(k) === '1'
  const range = (key: string): Range | null => {
    if (!p.get(key)) return null
    const pair = p.get(key)!.split(',')
    if (pair.length !== 2 || pair.some((s) => !s.trim())) return null
    const a = pair.map(Number)
    return a.every(Number.isFinite) && a[0] <= a[1] ? [a[0], a[1]] : null
  }
  const model = cloud.models.find((m) => m.id === p.get('model')) ?? cloud.models[0]
  const page = sourcePageView(cloud, hash)
  const attribute = page?.colour ?? choice('color', availableAttributes(cloud, model), 'height')
  const metric = choice(
    'metric',
    TILE_METRICS.map((m) => m.key),
    'n_trees',
  )
  const compare = choice<TileMode>('compare', ['fm', 'sat', 'delta'], 'fm')
  // Raster sheets and a section join any scene. The views that replaced the scene worked with the returns.
  const panel = p.get('panel')
  const mode =
    panel !== null && !['rasters', 'section', 'boundaries'].includes(panel)
      ? 'points'
      : choice<SceneMode>('view', ['points', 'voxels', 'surface'], 'points')
  const listed = p.get('also')?.split(',') ?? []
  const also = LAYER_KINDS.filter((kind) => kind !== mode && listed.includes(kind))
  const surface = choice(
    'surface',
    (Object.keys(SURFACES) as SurfaceField[]).filter(
      (s) => (s !== 'terrain' || !cloud.local) && (cloud.elevation || (s !== 'terrain' && s !== 'elevation')),
    ),
    'max',
  )
  const axis = choice('axis', ['x', 'y', ''] as const, '')
  const tile =
    cloud.detailTile ??
    (cloud.tiles ? Math.floor(number('tile', 1, cloud.tiles.length, cloud.tiles.length === 16 ? 6 : 13)) : 13)
  const segment = number('segment', 0, 0x7fffffff, -1)
  const validId = number('return', 0, 0xffffffff, -1)
  const selected = validId < 0 ? -1 : cloud.ids.indexOf(validId)
  const height = range('h')
  const channel = p.has('mask') || p.has('scale') || p.has('hidden') ? channelFor(cloud, model, attribute) : null
  const bounded = (key: string) => {
    const r = range(key)
    if (!r || !channel || !continuous(channel)) return null
    const [lo, hi] = channel.domain
    const tolerance = Math.max((hi - lo) * 1e-6, 1e-7)
    return r[0] >= lo - tolerance && r[1] <= hi + tolerance ? r : null
  }
  const hidden = new Set(
    p
      .get('hidden')
      ?.split(',')
      .slice(0, 256)
      .filter((v) => /^-?\d+$/.test(v))
      .map(Number),
  )
  const layer = choice<BackdropKey | ''>('sheet', ['dtm', 'dsm', 'chm', 'tiles', 'rgb', 'ground', ''], '')
  const sheet = layer && hasBackdrop(cloud, layer) ? layer : null
  const tileMask = range('tileRange')
  let tileRange: Range | null = null
  if (cloud.tiles && tileMask) {
    const comparison = TILE_METRICS.find((m) => m.key === metric)?.modelDependent ? compare : 'fm'
    const values = cloud.tiles
      .map((pair) => displayTileValue(metric, tileValue(pair, metric, comparison)))
      .filter((v): v is number => v !== null)
    if (values.length && tileMask[0] >= Math.min(...values) && tileMask[1] <= Math.max(...values)) tileRange = tileMask
  }
  // Keep older saved views and the BC cores in their original projection.
  const freshSurvey =
    !cloud.detailTile &&
    !cloud.local &&
    ['3792', '3793', 'nazko'].includes(cloud.id) &&
    [...p.keys()].every((key) => ['plot', 'find', 'q'].includes(key))
  const startCanopy = freshSurvey || (mode === 'points' && p.get('preset') === 'canopy')
  const base = startCanopy ? CANOPY : HOME
  const state: ViewState = {
    tileRange,
    mode,
    also,
    projection: choice(
      'projection',
      ['perspective', 'orthographic'] as const,
      startCanopy ? CANOPY_STYLE.projection : 'orthographic',
    ),
    attribute,
    metric,
    compare,
    tile,
    model: model.id,
    dimLowScores:
      flag('dimLowScores') && !!instanceScores(cloud, pointMode({ mode, also }), p.get('model') ?? model.id, attribute),
    surface,
    ramp: choice('palette', Object.keys(RAMPS) as Ramp[], startCanopy ? CANOPY_STYLE.ramp : 'Forest'),
    reverse: flag('reverse'),
    scale: mode === 'points' ? bounded('scale') : range('scale'),
    filters: {
      ...NO_FILTERS,
      height:
        height && height[0] >= Math.floor(cloud.heightRange[0]) && height[1] <= Math.ceil(cloud.heightRange[1])
          ? height
          : null,
      field: bounded('mask'),
      assigned: flag('assigned') && hasTrees(cloud),
      hidden: channel?.categories?.filter((c) => hidden.has(c.id)).map((c) => c.id) ?? [],
      segment: segment >= 0 && model.instance.includes(segment) ? segment : null,
      tile: cloud.tiles && flag('clip') ? tile : null,
      section: axis
        ? {
            axis,
            width: number('width', 0.5, cloud.size, Math.min(cloud.size, 10)),
            center: number('center', 0, cloud.size, cloud.size / 2),
          }
        : null,
      box: readBox(cloud, p.get('box')),
    },
    ghost: flag('ghost'),
    fit: !!cloud.detailTile || flag('fit'),
    edl: startCanopy && !p.has('edl') ? CANOPY_STYLE.edl : flag('edl'),
    strength: number('edlStrength', 0.25, 4, startCanopy ? CANOPY_STYLE.strength : 1),
    outline: p.get('edges') === 'outline',
    cell: [0.5, 1, 2, 5].find((v) => v === Number(p.get('cell'))) ?? 1,
    minimum: Math.floor(number('min', 1, 100000, 1)),
    flat: flag('flat'),
    light: flag('light'),
    snow: flag('snow'),
    hull: flag('hull'),
    sheet,
    // A raster link names the returns only when they were drawn with its sheets.
    hidePoints: page
      ? page.hidePoints
      : panel === 'rasters'
        ? !/^1,/.test(p.get('rsPoints') ?? '')
        : (!!sheet || !p.get('sheet')) && flag('noPoints'),
    grid: startCanopy && !p.has('noGrid') ? CANOPY_STYLE.grid : !flag('noGrid'),
    shape: choice('shape', ['circle', 'square'] as const, startCanopy ? CANOPY_STYLE.shape : 'circle'),
    size: number('size', 0, 8, 0),
    // Links made before there were flat tiles say 1.
    fill: p.get('fill') === 'flat' ? 'flat' : flag('fill') && 'round',
    growth: number('grow', 0.25, 4, 1),
    budget: [25000, 50000, 100000].find((v) => v === Number(p.get('limit'))) ?? 750000,
  }
  const camera: SceneCamera = {
    azimuth: number('az', -180, 180, base.azimuth),
    elevation: number('el', -90, 90, base.elevation),
    zoom: number('zoom', 0.5, 30, base.zoom),
    panX: number('dx', -10000, 10000, base.panX),
    panY: number('dy', -10000, 10000, base.panY),
  }
  return { state, camera, picked: selected < 0 ? null : selected }
}

/** Share the current display, never raw coordinates, arbitrary remote URLs or session data. */
export function viewHash(cloud: Cloud, s: ViewState, camera: SceneCamera, picked: number | null) {
  const p = new URLSearchParams({ v: '1', plot: cloud.id, view: s.mode, model: s.model, color: s.attribute })
  const set = (key: string, v: number | string | boolean | number[] | null | undefined) => {
    if (v != null && v !== false) p.set(key, v === true ? '1' : String(v))
  }
  if (s.also.length) set('also', s.also.join(','))
  if (s.projection === 'perspective') set('projection', s.projection)
  set('palette', s.ramp)
  set('reverse', s.reverse)
  if (s.dimLowScores && instanceScores(cloud, pointMode(s), s.model, s.attribute)) set('dimLowScores', true)
  set('scale', s.scale)
  if (cloud.tiles) {
    set('metric', s.metric)
    set('compare', s.compare)
    set('tile', s.tile)
    set('tileRange', s.tileRange)
  }
  const f = s.filters
  set('h', f.height)
  set('mask', f.field)
  set('assigned', f.assigned)
  set('segment', f.segment)
  set('clip', f.tile !== null)
  if (f.hidden.length)
    set(
      'hidden',
      [...f.hidden].sort((a, b) => a - b),
    )
  if (f.section) {
    set('axis', f.section.axis)
    set('width', f.section.width)
    set('center', f.section.center)
  }
  if (f.box) set('box', boxCode(f.box))
  set('ghost', s.ghost)
  set('fit', s.fit)
  set('cell', s.cell)
  set('min', s.minimum)
  set('surface', s.surface)
  set('flat', s.flat)
  set('light', s.light)
  set('snow', s.snow)
  set('hull', s.hull)
  // Attached imagery is held only in memory. A restored view must remain visible without it.
  if (s.sheet !== 'orthophoto') {
    set('sheet', s.sheet)
    set('noPoints', s.hidePoints)
  }
  set('edl', s.edl)
  if (s.edl) set('edlStrength', s.strength)
  if (s.edl && s.outline) set('edges', 'outline')
  set('detail', cloud.detailTile)
  set('noGrid', !s.grid)
  set('shape', s.shape)
  set('size', s.size)
  set('fill', s.fill === 'round' || s.fill)
  if (s.fill && s.growth !== 1) set('grow', s.growth)
  if (s.budget < 750000) set('limit', s.budget)
  if (picked !== null) set('return', cloud.ids[picked])
  set('az', +camera.azimuth.toFixed(2))
  set('el', +camera.elevation.toFixed(2))
  set('zoom', +camera.zoom.toFixed(3))
  set('dx', Math.round(camera.panX))
  set('dy', Math.round(camera.panY))
  return '#' + p.toString()
}
