/**
 * Other forest renderers drawing the road view, chosen in View options.
 *
 * The road view can hand its picture to another engine, fed the scene package
 * (`scenePackage.ts`) and the drive camera by `postMessage`. An engine runs one of two ways (`engineKindOf`):
 * - a **worker** PGMaps starts itself (`workerPath`), drawing into an OffscreenCanvas laid over the road view
 *   (`src/lib/engines/engineChannel.ts`). Its script is built from the engine's submodule into
 *   `public/engines/<id>/` by `npm run engines:build`, so it is same-origin and on its own thread: a stand it
 *   builds never blocks the page.
 * - its own **page** in a frame, found by URL and never bundled, when the engine's `urlVariable` names one (a
 *   release, or its dev server): the fallback, and the old path to compare against.
 * PGMaps' map stays underneath and drives the camera. Worldgen and Nanite also accept analysis sheet captures.
 *
 * Message protocol (`pgmaps-engine` v1), parent → engine:
 * - `{ type: 'pgmaps-scene', scene, key? }`: a whole scene package; replaces whatever the engine drew. To an engine
 *   whose hello lists `packed-arrays`, the package's long numeric arrays are `Float64Array`s (NaN for null) and
 *   their buffers are handed over (`scenePosting.ts`); `key` is the package's content key. To one that lists
 *   `scene-keys`, `{ type: 'pgmaps-scene', key }` alone means the package it still draws under that key, and it
 *   answers `{ type: 'pgmaps-engine-scene-needed', key }` when it does not: the package is then sent whole.
 * - `{ type: 'pgmaps-camera', position, bearingDegrees, pitchDegrees, verticalFovDegrees }`: the eye in the
 *   current package's local metres (x east, y north, z up, absolute height), as the package's own `camera`.
 * - `{ type: 'pgmaps-environment', dateTime, utc, timeZone, latitude, longitude, sun, sunPosition, ground,
 *   weather, cloudCover, visibilityKm }`: the light
 *   and weather to draw, from View options (`engineEnvironment`), the time read on the site's clock. Kept across new
 *   packages; changing it never rebuilds the stand.
 * A worker is first sent `{ type: 'pgmaps-worker-init', canvas, viewport }` (the OffscreenCanvas, handed over) and
 * then `{ type: 'pgmaps-worker-viewport', viewport }` when its box changes size; it answers
 * `{ type: 'pgmaps-engine-viewport', left, top, width, height }` with where its drawing sits in that box.
 * Engine → parent: `{ type: 'pgmaps-engine-hello', engine, accepts? }` once it listens (the parent then sends the
 * scene and the camera; `accepts` lists what it takes beyond the plain protocol), `{ type: 'pgmaps-engine-ready', engine }` once drawing a scene, `{ type: 'pgmaps-engine-stats', … }`
 * now and then (with `sun`: the elevation and azimuth asked for and those the light was drawn from), `{ type: 'pgmaps-engine-error', message }` on a failure.
 *
 * The adapters live outside the app (`docs/forestry-visual-tools-trial/engines/`). DOM-free and network-free.
 */

import {
  rendererInfo as roadRendererInfo,
  type RendererId as RoadRendererId,
  type RendererInfo as RoadRendererInfo,
} from '@/lib/engines/catalogue'
import { chooseEngine } from '@/lib/engines/chooseEngine'
import {
  environmentMessage,
  NO_HAZE_KM,
  type EngineEnvironment,
  type EngineLook,
  type EngineSun,
  type EngineWeather,
  type ForestLight,
} from '@/lib/engines/environment'
import type { ScenePackage } from '@/lib/engines/scenePackage'
import type { RenderEngineId } from './renderEstimate'
import { metersPerDegree } from './visibility'
import { scenePerspective, type SceneCamera, type SceneViewport } from '@/lib/engines/sceneCamera'

export type FigureRendererId = 'pgmaps' | RenderEngineId

export function isFigureRendererId(id: string): id is FigureRendererId {
  return id === 'pgmaps' || id === 'worldgen' || id === 'nanite'
}

// The engine catalogue lives with the shared engine host, under names of no page; the road view's names are unchanged.
export {
  DEFAULT_ENGINE_BROWSER_OPTIONS,
  engineKindOf,
  parseEngineBrowserOptions,
  RENDERERS as ROAD_RENDERERS,
  rendererInfo as roadRendererInfo,
  rendererUrl as roadRendererUrl,
  type EngineBrowserOptions,
  type RendererId as RoadRendererId,
  type RendererInfo as RoadRendererInfo,
} from '@/lib/engines/catalogue'

/**
 * Why an engine cannot be chosen here, or null when it can. The address is the road view's own (`context.url`, with
 * this browser's choices on it); whether this browser can draw the engine is the shared host's decision
 * (`chooseEngine`), as is its reason, here without the engine's name, which the option beside it already shows.
 */
export function roadRendererUnavailable(
  id: RoadRendererId,
  context: { url: string | null; webGpu: boolean },
): string | null {
  if (id === 'pgmaps') return null
  if (!context.url) return 'Not set up on this site.'
  // Named by the person, on any pointer: the road view offers every engine it can draw on a phone too.
  const { reason } = chooseEngine({
    engines: [id],
    preference: id,
    device: { webGpu: context.webGpu, coarsePointer: false },
    env: {},
  })
  if (!reason) return null
  const { label } = roadRendererInfo(id)
  const said = reason.startsWith(`${label} `) ? reason.slice(label.length + 1) : reason
  return said.charAt(0).toUpperCase() + said.slice(1)
}

export type EngineCamera = SceneCamera & {
  type: 'pgmaps-camera'
}

/**
 * The drive camera in a package's local frame. `pitchDegrees` is up from level (MapLibre's pitch less 90), as the
 * package's own camera. Uses the package's projection (`metersPerDegree` at its origin), so the eye lands where the
 * package put its ground.
 */
export function engineCamera(
  origin: ScenePackage['origin'],
  eye: { lng: number; lat: number; elevationMeters: number },
  view: { bearingDegrees: number; pitchDegrees: number; verticalFovDegrees: number; viewport?: SceneViewport },
): EngineCamera {
  const scale = metersPerDegree(origin.lat)
  return {
    type: 'pgmaps-camera',
    position: [(eye.lng - origin.lng) * scale.lng, (eye.lat - origin.lat) * scale.lat, eye.elevationMeters],
    bearingDegrees: ((view.bearingDegrees % 360) + 360) % 360,
    pitchDegrees: view.pitchDegrees,
    verticalFovDegrees: view.verticalFovDegrees,
    rollDegrees: 0,
    ...(view.viewport ? { projection: scenePerspective(view.verticalFovDegrees, view.viewport) } : {}),
  }
}

/**
 * Whether the eye has gone far enough from a package's origin that the engine needs a new one. Trees reach
 * `treeRadiusMeters` round the origin, so past a third of that the view ahead starts running out of stand.
 */
export function needsNewPackage(
  origin: ScenePackage['origin'],
  eye: { lng: number; lat: number },
  treeRadiusMeters: number,
): boolean {
  const scale = metersPerDegree(origin.lat)
  const distance = Math.hypot((eye.lng - origin.lng) * scale.lng, (eye.lat - origin.lat) * scale.lat)
  return distance > treeRadiusMeters / 3
}

/**
 * The light and weather an engine draws, as chosen in View options. Display only, like the renderer itself. The
 * message it becomes (`engineEnvironment`) and its weather, cloud and visibility steps are the shared engine host's
 * (`src/lib/engines/environment.ts`).
 */
export type EngineEnvironmentChoice = {
  /** Local date at the site, `YYYY-MM-DD`; null for today there. */
  date: string | null
  /** Local time at the site, `HH:MM`. */
  time: string
  /** The site's IANA time zone; null takes it from the place (`siteTimeZone`). */
  timeZone: string | null
  /**
   * `true`: the light comes from where the sun is at that instant, below the horizon none. `daylight`: an engine
   * may lift a low sun or move a night clock to dusk so the picture stays lit; the engine reports what it drew.
   */
  sun: EngineSun
  /** Snow lying on the ground (more on open and flat ground), or bare ground. */
  ground: 'bare' | 'snow'
  weather: EngineWeather
  /** Share of the sky under cloud in clear weather, 0–1 (`ENGINE_CLOUDS`); overcast, rain and snow are 1. */
  cloudCover: number
  /** How far one can see, km (`ENGINE_VISIBILITY`): the haze every engine draws over distance. */
  visibilityKm: number
  /** Wind over water, m/s: 0 a mirror, 2–4 a ripple, 8+ whitecaps (Cox–Munk roughness). */
  windMs?: number
  /** Absolute manual stops, or the Tree Lab setting for whichever renderer draws this view. */
  exposureStops?: number | 'tree-lab'
  /** Display-only material overrides, independent of weather and the camera exposure. */
  canopyEV?: number
  groundEV?: number
  bcForestFloor?: boolean
  /** `via`: the consultants' convention (dark olive canopy, mirror lakes, little haze); `photo`: a photo's look. */
  look?: EngineLook
}

// Relative to the native eight-view cards. These affect the lit image only.
// See docs/forestry-tree-lighting.md for the fixed-camera comparisons.
export const TREE_LAB_EXPOSURE: Readonly<Record<RoadRendererId, number>> = {
  pgmaps: 0,
  worldgen: -0.1,
  nanite: 0.5,
  smartimposter: -0.5,
}

// forest-light-v1 sends sRGB albedo swatches. The worker keeps its own
// disturbance, cover, weather and shading masks. Tree Lab uses the same palette.
export const BC_FOREST_FLOOR = { litter: 0x67523a, moss: 0x49582e, cut: 0x835f3d } as const

function forestLightFor(choice: EngineEnvironmentChoice): ForestLight {
  const ev = (value?: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(-2, Math.min(2, value)) : 0
  return {
    canopyEV: ev(choice.canopyEV),
    groundEV: ev(choice.groundEV),
    floor: choice.bcForestFloor === true ? BC_FOREST_FLOOR : null,
  }
}

function exposureFor(choice: EngineEnvironmentChoice, renderer: RoadRendererId) {
  const stops = choice.exposureStops
  if (stops === 'tree-lab') return TREE_LAB_EXPOSURE[renderer]
  return typeof stops === 'number' && Number.isFinite(stops) ? Math.max(-1, Math.min(2, stops)) : undefined
}

export const DEFAULT_ENGINE_ENVIRONMENT: EngineEnvironmentChoice = {
  date: null,
  time: '14:00',
  timeZone: null,
  sun: 'true',
  ground: 'bare',
  weather: 'clear',
  // A clear sky: clouds pull the eye from the blocks, and the VIAs' renders draw none (owner's choice, 2 December 2026).
  cloudCover: 0,
  // No haze for now: a far slope's colour is then the engine's own, as the VIAs' renders draw it.
  visibilityKm: NO_HAZE_KM,
  windMs: 0,
  look: 'via',
}

/**
 * What of the light and weather changes an engine's picture, as a cache key for its figures (`renderJobKey`): the
 * choice as made, so a date left as today stays "today". Cloud is read as `engineEnvironment` sends it (full in
 * overcast, rain and snow). Defaults fill what an older choice lacks.
 */
export function engineEnvironmentKey(choice: EngineEnvironmentChoice, renderer: RoadRendererId = 'pgmaps'): string {
  const value = { ...DEFAULT_ENGINE_ENVIRONMENT, ...choice }
  const cloud = value.weather === 'clear' ? value.cloudCover : 1
  return [
    'sky',
    value.date ?? 'today',
    value.time,
    value.timeZone ?? 'site',
    value.sun,
    value.ground,
    value.weather,
    cloud,
    value.visibilityKm,
    value.windMs ?? 0,
    exposureFor(choice, renderer) ?? 0,
    value.look ?? 'via',
    ...(renderer === 'pgmaps' ? [] : [JSON.stringify(forestLightFor(choice))]),
  ].join(':')
}

/** Wind over water, m/s: a calm mirror to a wind-rippled lake. */
export const ENGINE_WIND: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: 'Calm' },
  { value: 2, label: 'Light, 2 m/s' },
  { value: 5, label: 'Breezy, 5 m/s' },
  { value: 9, label: 'Windy, 9 m/s' },
]

/** The two looks the references disagree on (`docs/forestry-visual-quality.md`, **Final render**). */
export const ENGINE_LOOKS: ReadonlyArray<{ id: EngineLook; label: string }> = [
  { id: 'via', label: 'VIA convention' },
  { id: 'photo', label: 'Photo match' },
]

/** B.C.'s clocks. The northeast and Creston keep Mountain standard time all year; the East Kootenay keeps Mountain. */
export const SITE_TIME_ZONES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'America/Vancouver', label: 'Pacific' },
  { id: 'America/Edmonton', label: 'Mountain' },
  { id: 'America/Dawson_Creek', label: 'Mountain standard all year' },
]

/**
 * The environment message for a place (`environmentMessage`, the shared engine host's), from View options' choice:
 * the exposure as this renderer takes it (a Tree Lab setting read for it) and, for any engine, the forest light,
 * neutral values included so a live environment update can clear prior overrides.
 */
export function engineEnvironment(
  choice: EngineEnvironmentChoice,
  place: { lng: number; lat: number },
  today: Date,
  renderer: RoadRendererId = 'pgmaps',
): EngineEnvironment {
  return environmentMessage(
    {
      date: choice.date,
      time: choice.time,
      timeZone: choice.timeZone,
      sun: choice.sun,
      ground: choice.ground,
      weather: choice.weather,
      cloudCover: choice.cloudCover,
      visibilityKm: choice.visibilityKm,
      windMs: choice.windMs,
      look: choice.look,
      exposureStops: exposureFor(choice, renderer),
      ...(renderer === 'pgmaps' ? {} : { forestLight: forestLightFor(choice) }),
    },
    place,
    today,
  )
}

export type EngineMessage =
  | { type: 'pgmaps-engine-hello'; engine?: string; accepts?: unknown }
  | { type: 'pgmaps-engine-scene-needed'; engine?: string; key?: unknown }
  | { type: 'pgmaps-engine-ready'; engine?: string }
  | { type: 'pgmaps-engine-stats'; engine?: string; [key: string]: unknown }
  | { type: 'pgmaps-engine-error'; message?: string; fatal?: boolean }

/** An engine's message, or null for anything else arriving on the window. */
export function readEngineMessage(data: unknown): EngineMessage | null {
  if (!data || typeof data !== 'object') return null
  const type = (data as { type?: unknown }).type
  return type === 'pgmaps-engine-hello' ||
    type === 'pgmaps-engine-scene-needed' ||
    type === 'pgmaps-engine-ready' ||
    type === 'pgmaps-engine-stats' ||
    type === 'pgmaps-engine-error'
    ? (data as EngineMessage)
    : null
}

/** One line for the road view: what drew the picture, from the engine's last stats. */
export function engineStatsLine(info: RoadRendererInfo, stats: Record<string, unknown> | null): string {
  if (!stats) return `Drawn by ${info.label}`
  const count = (key: string) => (typeof stats[key] === 'number' ? (stats[key] as number) : null)
  const drawn = count('drawn') ?? count('visible') ?? count('instances')
  const fps = count('fps')
  const queue = stats.queue && typeof stats.queue === 'object' ? (stats.queue as Record<string, unknown>) : null
  const parts = [`Drawn by ${info.label}`]
  if (drawn !== null) parts.push(`${Math.round(drawn).toLocaleString('en-CA')} trees`)
  if (fps !== null) parts.push(`${Math.round(fps)}${queue ? ' submitted' : ''} fps`)
  const completedFps = count('completedFps')
  if (completedFps !== null) parts.push(`${Math.round(completedFps)} completed fps`)
  if (typeof queue?.completionLatencyMs === 'number' && Number.isFinite(queue.completionLatencyMs))
    parts.push(`${Math.round(queue.completionLatencyMs)} ms GPU completion`)
  // The sun asked for, and the one the light came from when the engine moved it (its daylight look).
  const sun = stats.sun as { elevation?: unknown; drawnElevation?: unknown } | undefined
  const asked = typeof sun?.elevation === 'number' ? sun.elevation : null
  const drawnAt = typeof sun?.drawnElevation === 'number' ? sun.drawnElevation : null
  if (asked !== null) {
    const degrees = (value: number) => `${value.toFixed(1)}°`
    parts.push(
      drawnAt !== null && Math.abs(drawnAt - asked) >= 0.5
        ? `sun ${degrees(asked)}, lit as ${degrees(drawnAt)}`
        : `sun ${degrees(asked)}`,
    )
  }
  return parts.join(' · ')
}
