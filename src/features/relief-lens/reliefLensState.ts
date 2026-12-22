/**
 * What the relief lens shows and how: the view, its light, the look remembered for each view, the
 * water level and where the lens is. Plain data and pure changes to it, free of DOM and network, so
 * the web page and PGMaps Field keep the same state and read the same links.
 */
import { decodeReliefParams, encodeReliefParams } from '@pgmaps/geo-toolkit/terrain/relief-params'
import {
  DEFAULT_RELIEF_SETTINGS,
  RELIEF_PRESETS,
  reliefLook,
  reliefViewInfo,
  steadyRange,
  withContrast,
  type ReliefLook,
  type ReliefPreset,
  type ReliefSettings,
  type ReliefView,
} from '@pgmaps/geo-toolkit/terrain/relief'
import { colorRamp } from '@pgmaps/geo-toolkit/scales/colorRamps'

/** The look a person gave one view; every field is left out until they change it. */
export interface ReliefLookChoice {
  /** Times the view's own contrast. */
  contrast?: number
  /** A toolkit ramp's id. */
  ramp?: string
  reverse?: boolean
}

export interface ReliefLensPlace {
  x: number
  y: number
  diameter: number
}

export interface ReliefLensState {
  settings: ReliefSettings
  looks: Partial<Record<ReliefView, ReliefLookChoice>>
  /** The values stretched across the ramp, by view, before contrast. */
  ranges: Partial<Record<ReliefView, readonly [low: number, high: number]>>
  /** Follow the ground on show; off holds the range in use. */
  autoContrast: boolean
  /** Metres above sea level, or null. */
  waterLevel: number | null
  /** Drawn for red-cyan glasses, or null. */
  redCyan: { strength: number; invert: boolean } | null
  /** The height that lies at the screen in red-cyan, held steady as the map moves. */
  screenHeight: number | null
  /** A round lens over the map, or the relief over the whole map. */
  mode: 'lens' | 'map'
  /** Null: the middle of the map. */
  place: ReliefLensPlace | null
  opacity: number
}

export const DEFAULT_RELIEF_LENS: ReliefLensState = Object.freeze({
  settings: DEFAULT_RELIEF_SETTINGS,
  looks: {},
  ranges: {},
  autoContrast: true,
  waterLevel: null,
  redCyan: null,
  screenHeight: null,
  mode: 'lens',
  place: null,
  opacity: 1,
})

export const changeSettings = (state: ReliefLensState, change: Partial<ReliefSettings>): ReliefLensState => ({
  ...state,
  settings: { ...state.settings, ...change },
})

export const changeLook = (state: ReliefLensState, change: ReliefLookChoice): ReliefLensState => {
  const { view } = state.settings
  return { ...state, looks: { ...state.looks, [view]: { ...state.looks[view], ...change } } }
}

/** The view as it comes: its own colours and contrast, and the first light, exaggeration and sizes. */
export const resetView = (state: ReliefLensState): ReliefLensState => {
  const { view } = state.settings
  const looks = { ...state.looks }
  const ranges = { ...state.ranges }
  delete looks[view]
  delete ranges[view]
  return { ...state, looks, ranges, autoContrast: true, settings: { ...DEFAULT_RELIEF_SETTINGS, view } }
}

export const applyPreset = (state: ReliefLensState, preset: ReliefPreset): ReliefLensState => {
  const { view } = preset.settings
  return {
    ...state,
    settings: { ...DEFAULT_RELIEF_SETTINGS, ...preset.settings },
    looks: { ...state.looks, [view]: preset.contrast ? { contrast: preset.contrast } : {} },
    autoContrast: true,
  }
}

/** The preset whose settings are the ones in use, if any. */
export const presetInUse = ({ settings, looks }: ReliefLensState): ReliefPreset | null =>
  RELIEF_PRESETS.find((preset) => {
    if (preset.settings.view !== settings.view) return false
    const wanted = { ...DEFAULT_RELIEF_SETTINGS, ...preset.settings }
    const look = looks[settings.view] ?? {}
    return (
      reliefViewInfo(settings.view).settings.every((name) => wanted[name] === settings[name]) &&
      (look.contrast ?? 1) === (preset.contrast ?? 1) &&
      !look.ramp &&
      !look.reverse
    )
  }) ?? null

/** The light from the other side: what still shows then is ground, not a trick of the shading. */
export const flipLight = (state: ReliefLensState): ReliefLensState =>
  changeSettings(state, { sunAzimuth: (state.settings.sunAzimuth + 180) % 360 })

/** Takes a measured range for a view, keeping the one in use when it is close (`steadyRange`). */
export const takeRange = (
  state: ReliefLensState,
  view: ReliefView,
  measured: readonly [number, number],
): ReliefLensState => {
  const current = state.ranges[view] ?? null
  const next = steadyRange(current, measured)
  return next === current ? state : { ...state, ranges: { ...state.ranges, [view]: next } }
}

/**
 * Takes the heights on show: their middle lies at the screen in red-cyan, and is part of a tile's
 * address, so it moves only once the ground has moved by a fair share of its relief.
 */
export const takeGround = (state: ReliefLensState, [low, high]: readonly [number, number]): ReliefLensState => {
  const middle = Math.round((low + high) / 2)
  const slack = Math.max(2, (high - low) * 0.15)
  return state.screenHeight !== null && Math.abs(state.screenHeight - middle) <= slack
    ? state
    : { ...state, screenHeight: middle }
}

/** The colours and the range to draw. */
export function lookInUse(state: ReliefLensState): ReliefLook {
  const { view } = state.settings
  const info = reliefViewInfo(view)
  const choice = state.looks[view] ?? {}
  const own = reliefLook(view)
  const picked = info.ramp.length && choice.ramp ? colorRamp(choice.ramp)?.colors : undefined
  const ramp = picked ?? own.ramp
  return {
    range: withContrast(state.ranges[view] ?? own.range, info.contrast * (choice.contrast ?? 1)),
    gamma: own.gamma,
    ramp: choice.reverse ? [...ramp].reverse() : ramp,
    waterLevel: state.waterLevel,
    ...(state.redCyan && state.screenHeight !== null
      ? { anaglyph: { ...state.redCyan, referenceElevation: state.screenHeight } }
      : {}),
  }
}

// ---------------------------------------------------------------------------------------------
// Links

/** The query parameter that holds all of it, so a link opens on the same picture. */
export const RELIEF_LENS_PARAM = 'relief'

/** One value for a query string, such as `v:slope;ve:2;r:0,35`; null when nothing was changed. */
export function encodeReliefLens(state: ReliefLensState): string | null {
  const { settings, waterLevel, ranges, looks, mode, place, opacity, autoContrast } = state
  const own = reliefLook(settings.view)
  const range = ranges[settings.view] ?? own.range
  const parts = encodeReliefParams({ settings, look: { ...own, range, waterLevel } })
    .split('&')
    .filter((part) => !/^[gc]=/.test(part) && (!part.startsWith('r=') || !autoContrast))
  const look = looks[settings.view] ?? {}
  if (look.contrast !== undefined && look.contrast !== 1) parts.push(`k=${look.contrast}`)
  if (look.ramp) parts.push(`rp=${look.ramp}`)
  if (look.reverse) parts.push('rr=1')
  if (!autoContrast) parts.push('hold=1')
  if (state.redCyan) parts.push(`rc=${state.redCyan.strength}${state.redCyan.invert ? ',1' : ''}`)
  if (mode === 'map') parts.push('m=map')
  if (place) parts.push(`l=${place.x.toFixed(3)},${place.y.toFixed(3)},${Math.round(place.diameter)}`)
  if (opacity !== 1) parts.push(`o=${opacity}`)
  const text = parts.join(';').replace(/=/g, ':')
  return text === `v:${DEFAULT_RELIEF_SETTINGS.view}` ? null : text
}

/** Reads a link's value; anything unreadable in it gives the page as it first opens. */
export function decodeReliefLens(text: string | null): ReliefLensState {
  if (!text) return DEFAULT_RELIEF_LENS
  const fields = new Map(text.split(';').map((part) => part.split(':', 2) as [string, string]))
  try {
    const { settings, look } = decodeReliefParams(fields)
    const number = (value: string | undefined, low: number, high: number, fallback: number) => {
      const parsed = value ? Number(value) : NaN
      return parsed >= low && parsed <= high ? parsed : fallback
    }
    const contrast = number(fields.get('k'), 0.2, 5, 1)
    const ramp = fields.get('rp')
    const choice: ReliefLookChoice = {
      ...(contrast !== 1 ? { contrast } : {}),
      ...(ramp && colorRamp(ramp) ? { ramp } : {}),
      ...(fields.get('rr') === '1' ? { reverse: true } : {}),
    }
    const [strength, invert] = (fields.get('rc') ?? '').split(',')
    const depth = number(strength, 0.25, 4, 0)
    const [x, y, diameter] = (fields.get('l') ?? '').split(',').map(Number)
    return {
      settings,
      looks: { [settings.view]: choice },
      ranges: fields.has('r') ? { [settings.view]: look.range } : {},
      autoContrast: fields.get('hold') !== '1',
      waterLevel: look.waterLevel ?? null,
      redCyan: depth ? { strength: depth, invert: invert === '1' } : null,
      screenHeight: null,
      mode: fields.get('m') === 'map' ? 'map' : 'lens',
      place: [x, y, diameter].every(Number.isFinite) ? { x, y, diameter } : null,
      opacity: number(fields.get('o'), 0.1, 1, 1),
    }
  } catch {
    return DEFAULT_RELIEF_LENS
  }
}
