import {
  FORECAST_FIELDS,
  FORECAST_MODELS,
  WIND_LEVELS,
  isReplayModel,
  INTERIOR_BOUNDS,
  INTERIOR_WIND_LEVELS,
  supportsField,
  type ForecastBounds,
} from './forecast/types'
import { radarReplays } from './radar-volume/replay'
import { isCamsField } from './air/cams'
import { isSmokeSource } from './air/smokeArchives'
import { ARCHIVE_NETWORKS } from './air/directory'
import { HAZARDS } from './hazards/catalog'
import { IMAGERY_LAYERS, type ImageryId, type ImagerySelection } from './imagery/catalogue'
import { REGIONS, type Region } from './ocean/enso'
import { constrainCamera } from './storm/projection'
import type { StormCamera } from './storm/types'
import {
  activeClock,
  cameras,
  isCloudCase,
  preset,
  type Camera,
  type Clock,
  type Panel,
  type Scene,
  type StudioState,
} from './studio'

export type SavedScene = { name: string; scene: Scene; camera: Camera; stormCamera?: StormCamera; state: StudioState }
export const MAX_SAVED = 12
const VERSION = 1

const scenes = Object.keys(cameras) as Scene[]
const models = FORECAST_MODELS.map(({ id }) => id)
const images = IMAGERY_LAYERS.map(({ id }) => id)
const hazards = HAZARDS.map(({ id }) => id)
const regions = Object.keys(REGIONS) as Region[]
const mapPanels: Panel[] = ['forecast', 'imagery', 'air', 'hazards', 'ocean', 'point', 'base', 'scans', 'present']
const stormPanels: Panel[] = ['storm', 'scans', 'present']

/** A local file or rolling radar sequence cannot be recreated when this page is reopened. */
export function canSave(state: StudioState): boolean {
  return activeClock(state) !== 'volume' || state.radar?.kind === 'replay'
}

type Row = Record<string, unknown>
const object = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value)
const row = (value: unknown): Row => (object(value) ? value : {})
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
function range(value: unknown, fallback: number, min = 0, max = 1) {
  return finite(value) ? Math.min(max, Math.max(min, value)) : fallback
}
function member<T extends string | number>(value: unknown, options: readonly T[]): value is T {
  return options.some((item) => item === value)
}
function pick<const T extends string | number>(value: unknown, options: readonly T[], fallback: T): T {
  return member(value, options) ? value : fallback
}

/** Only the preset's own boolean options are eligible. Other settings are decoded explicitly. */
function flags<T extends object>(defaults: T, input: Row) {
  const next = { ...defaults }
  for (const key of Object.keys(defaults) as (keyof T)[]) {
    if (typeof defaults[key] !== 'boolean') continue
    const value = input[String(key)]
    if (typeof value === 'boolean') next[key] = value as T[keyof T]
  }
  return next
}

function bounds(input: unknown): ForecastBounds | undefined {
  const { west, south, east, north } = row(input)
  if (!finite(west) || !finite(south) || !finite(east) || !finite(north)) return
  if (south >= north || south < -90 || north > 90 || Math.max(Math.abs(west), Math.abs(east)) > 540) return
  const end = east < west ? east + 360 : east
  if (end <= west || end - west > 360) return
  return { west, south, east: end, north }
}

function mapCamera(input: unknown): Camera | undefined {
  const { center, zoom, pitch, bearing, bounds: extent } = row(input)
  if (!Array.isArray(center) || center.length !== 2 || !finite(zoom)) return
  const [lng, lat] = center
  if (!finite(lng) || !finite(lat) || Math.abs(lat) > 90) return
  const area = bounds(extent)
  return {
    center: [Math.abs(lng) <= 180 ? lng : (((lng % 360) + 540) % 360) - 180, range(lat, 0, -85.051129, 85.051129)],
    zoom: range(zoom, 4, 0.6, 17),
    ...(finite(pitch) && { pitch: range(pitch, 0, 0, 76) }),
    ...(finite(bearing) && { bearing: bearing % 360 }),
    ...(area && { bounds: area }),
  }
}

function stormCamera(input: unknown): StormCamera | undefined {
  const { yaw, pitch, zoom, panX, panY, flight, flightMix } = row(input)
  if (!finite(yaw) || !finite(pitch) || !finite(zoom) || !finite(panX) || !finite(panY)) return
  const camera: StormCamera = { yaw, pitch, zoom, panX, panY }
  if (Array.isArray(flight) && flight.length === 3 && flight.every(finite)) {
    camera.flight = [flight[0], flight[1], flight[2]]
    if (finite(flightMix)) camera.flightMix = flightMix
  }
  return constrainCamera(camera)
}

function selection(raw: Row, defaults: StudioState) {
  const imagery: ImagerySelection = {}
  for (const [id, opacity] of Object.entries(object(raw.imagery) ? raw.imagery : defaults.imagery)) {
    if (member(id, images) && finite(opacity)) imagery[id] = range(opacity, 1)
  }
  const cams = raw.cams === null ? null : finite(raw.cams) ? range(raw.cams, 1) : defaults.cams
  const clocks: Clock[] = ['forecast', 'latest', 'volume', 'milton', ...(Object.keys(imagery) as ImageryId[])]
  if (cams != null) clocks.push('cams')
  const enabled: unknown[] = Array.isArray(raw.hazards) ? raw.hazards : defaults.hazards
  return {
    imagery,
    cams,
    hazards: [...new Set(enabled.filter((id) => member(id, hazards)))],
    clock: pick(raw.clock, clocks, clocks.includes(defaults.clock) ? defaults.clock : 'latest'),
  }
}

function restoreState(raw: Row, defaults: StudioState): StudioState {
  const state: StudioState = { ...flags(defaults, raw), ...selection(raw, defaults) }
  const request = row(raw.request)
  const model = pick(request.model, models, defaults.request.model)
  const bcReplay = typeof request.bcReplay === 'boolean' ? request.bcReplay : defaults.request.bcReplay
  state.request = {
    model,
    bounds: model === 'hrdps_replay' ? INTERIOR_BOUNDS : (bounds(request.bounds) ?? defaults.request.bounds),
    ...(model === 'gem_seamless' && bcReplay !== undefined && { bcReplay }),
  }
  // Never restore a URL, raw volume or provider metadata from an imported file.
  const site = raw.replaySite ?? (row(raw.radar).kind === 'replay' ? row(raw.radar).site : undefined)
  state.radar = radarReplays.find((archive) => archive.site === site) ?? defaults.radar
  if (state.radar.site === 'MRMS') state.velocity = false
  state.view = pick(raw.view, ['map', 'storm'], defaults.view)
  const panels = state.view === 'storm' ? stormPanels : mapPanels
  state.panel = pick(raw.panel, panels, panels.includes(defaults.panel) ? defaults.panel : panels[0])
  state.volumeSource = pick(
    raw.volumeSource,
    ['radar', 'forecast', 'goes', 'goes-east', 'pacific-tops', 'milton-tops'],
    defaults.volumeSource,
  )
  if (model === 'hrdps_native' && state.volumeSource === 'forecast') state.volumeSource = 'radar'
  state.level = model === 'hrdps_native' ? 'surface' : pick(raw.level, WIND_LEVELS, defaults.level)
  if (model === 'hrdps_replay' && !INTERIOR_WIND_LEVELS.includes(state.level)) state.level = 700
  state.accumulation = pick(raw.accumulation, [1, 3, 6, 12, 24, 48, 72], defaults.accumulation)
  state.quakeHours = pick(raw.quakeHours, [1, 24, 168] as const, defaults.quakeHours)
  state.camsField = !state.request.bcReplay && isCamsField(raw.camsField) ? raw.camsField : 'pm25'
  state.smokeSource = isSmokeSource(raw.smokeSource) ? raw.smokeSource : 'modelled'
  state.airArchive = member(raw.airArchive, ARCHIVE_NETWORKS) ? raw.airArchive : null
  state.minMagnitude = range(raw.minMagnitude, defaults.minMagnitude, 2.5, 7)
  const box = raw.satelliteBounds
  if (Array.isArray(box) && box.length === 4) {
    const area = bounds({ west: box[0], south: box[1], east: box[2], north: box[3] })
    if (area) state.satelliteBounds = [area.west, area.south, area.east, area.north]
  }

  const f = row(raw.fields)
  const scalar = pick(f.scalar, ['none', ...FORECAST_FIELDS], defaults.fields.scalar)
  state.fields = {
    ...flags(defaults.fields, f),
    scalar: scalar === 'none' || supportsField(null, scalar, model) ? scalar : 'wind',
    wind: pick(f.wind, ['off', 'particles', 'arrows', 'barbs'], defaults.fields.wind),
    interval: pick(f.interval, [2, 4, 8], defaults.fields.interval),
    opacity: range(f.opacity, defaults.fields.opacity),
    speed: range(f.speed, defaults.fields.speed, 0.25, 3),
    density: range(f.density, defaults.fields.density, 0.25, 3),
  }
  const b = row(raw.base)
  state.base = {
    ...flags(defaults.base, b),
    style: pick(b.style, ['atlas', 'satellite', 'streets'], defaults.base.style),
    exaggeration: range(b.exaggeration, defaults.base.exaggeration, 1, 6),
  }
  const ocean = row(raw.ocean)
  state.ocean = {
    ...flags(defaults.ocean, ocean),
    region: pick(ocean.region, regions, defaults.ocean.region),
    index: pick(ocean.index, ['anom', 'sst', 'oni', 'roni'], defaults.ocean.index),
  }
  const s = row(raw.storm)
  const d = defaults.storm
  state.storm = {
    ...flags(d, s),
    style: pick(s.style, ['reflectivity', 'cloud'], d.style),
    forecastStyle: pick(s.forecastStyle, ['reflectivity', 'cloud'], d.forecastStyle),
    humidityThreshold: range(s.humidityThreshold, d.humidityThreshold, 0, 100),
    humidityStyle: pick(s.humidityStyle, ['humidity', 'white'], d.humidityStyle),
    satelliteStyle: pick(s.satelliteStyle, ['height', 'white'], d.satelliteStyle),
    threshold: range(s.threshold, d.threshold, -10, 70),
    forecastThreshold: range(s.forecastThreshold, d.forecastThreshold, -10, 70),
    minimumTopKm: range(s.minimumTopKm, d.minimumTopKm, 0, 20),
    exaggeration: range(s.exaggeration, d.exaggeration, 1, 6),
    density: range(s.density, d.density, 10, 220),
    section: pick(s.section, ['none', 'ew', 'ns', 'level'], d.section),
    cut: range(s.cut, d.cut, 0, 100),
  }

  // Only the visible replay has a stable time axis. Live sources choose a fresh frame.
  const clock = activeClock(state)
  const replay =
    clock === 'volume' ||
    clock === 'milton' ||
    isCloudCase(clock) ||
    (clock === 'forecast' && (isReplayModel(model) || state.request.bcReplay)) ||
    (clock === 'cams' && state.request.bcReplay)
  const time = row(raw.times)[clock]
  if (replay && finite(time) && Number.isSafeInteger(time) && time > 0 && time <= 8.64e15)
    state.times = { [clock]: time }
  return state
}

/** The same allowlist applies in both directions. Untrusted data never becomes a source definition. */
function validate(input: unknown): SavedScene[] {
  const result: SavedScene[] = []
  if (!Array.isArray(input)) return result
  for (const item of input) {
    if (!object(item) || !member(item.scene, scenes) || !object(item.state) || typeof item.name !== 'string') continue
    const name = item.name.trim().slice(0, 60).trimEnd()
    const camera = mapCamera(item.camera)
    if (!camera || !name || result.some((saved) => saved.name.toLowerCase() === name.toLowerCase())) continue
    const state = restoreState(item.state, preset(item.scene))
    const orbit = stormCamera(item.stormCamera)
    result.push({ name, scene: item.scene, camera, state, ...(orbit && { stormCamera: orbit }) })
    if (result.length === MAX_SAVED) break
  }
  return result
}

export function serializeScenes(input: SavedScene[]): string {
  const safe = validate(input.filter(({ state }) => canSave(state)))
  return JSON.stringify({
    version: VERSION,
    scenes: safe.map((entry) => ({
      ...entry,
      state: { ...entry.state, radar: undefined, replaySite: entry.state.radar.site, point: undefined },
    })),
  })
}

export function readScenes(json: string | null): SavedScene[] {
  if (!json) return []
  try {
    const value: unknown = JSON.parse(json)
    return object(value) && value.version === VERSION ? validate(value.scenes) : []
  } catch {
    return []
  }
}

/** Import a single view. Inspecting a file never opens or fetches its layers. */
export async function readSceneFile(file: Pick<File, 'size' | 'text'>, existing: SavedScene[]) {
  if (file.size > 64 * 1024) throw new Error('Choose a Weather Studio scene under 64 KiB.')
  if (existing.length >= MAX_SAVED) throw new Error('Remove a saved scene to make room for this one.')
  const scenes = readScenes(await file.text())
  if (scenes.length !== 1) throw new Error('Choose a JSON file containing one Weather Studio scene.')
  const [view] = scenes
  if (existing.some((item) => item.name.toLowerCase() === view.name.toLowerCase()))
    throw new Error('This name is already in My scenes. No views were replaced.')
  return view
}
