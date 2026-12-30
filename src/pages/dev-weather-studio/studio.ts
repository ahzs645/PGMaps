import type { CamsField } from './air/cams'
import type { QuakeHours } from './hazards'
import type { ArchiveNetwork } from './air/archive'
import { DEFAULT_BASE, type BaseOptions } from './basemap'
import { DEFAULT_FIELD_SETTINGS, type FieldSettings } from './fields/scales'
import { BC_REPLAY_BOUNDS, INTERIOR_BOUNDS, REPLAY_BOUNDS, type ForecastBounds, type WindLevel } from './forecast/types'
import type { SatelliteSource, SatelliteBounds } from './imagery/satellite'
import type { ImageryId, ImagerySelection } from './imagery/catalogue'
import type { HazardId } from './hazards/catalog'
import { DEFAULT_OCEAN, type OceanOptions } from './ocean/enso'
import { DEFAULT_STORM_SETTINGS, type StormSettings } from './storm/types'
import { radarReplay, fraserReplay, miltonRadarReplay, type RadarSelection } from './radar-volume'
import type { ForecastRequest } from './useData'
import type { WeatherPoint } from './inspector/locations'

export type View = 'map' | 'storm'
export type CloudCase = 'pacific-tops' | 'milton-tops'
export type Clock = CloudCase | 'forecast' | 'latest' | 'cams' | 'volume' | 'milton' | ImageryId
export type Panel =
  | 'forecast'
  | 'imagery'
  | 'hazards'
  | 'air'
  | 'ocean'
  | 'point'
  | 'base'
  | 'present'
  | 'storm'
  | 'scans'
export type VolumeSource = 'radar' | 'forecast' | SatelliteSource | CloudCase
export type Scene =
  | 'fraser'
  | 'milton-radar'
  | 'interior'
  | 'smoke-replay'
  | 'clouds'
  | 'cyclone'
  | 'storm'
  | 'smoke'
  | 'jet'
  | 'satellite'
  | 'quakes'
  | 'hurricane'
  | 'ocean'
export type Camera = {
  center: [number, number]
  zoom: number
  pitch?: number
  bearing?: number
  bounds?: ForecastBounds
}

export interface StudioState {
  view: View
  panel: Panel
  clock: Clock
  times: Partial<Record<Clock, number>>
  request: ForecastRequest
  fields: FieldSettings
  level: WindLevel
  accumulation: number
  imagery: ImagerySelection
  modelledSmoke: boolean
  smokeSource: import('./air/smokeArchives').SmokeSource
  air: boolean
  airArchive: ArchiveNetwork | null
  cams: number | null
  camsField: CamsField
  hazards: HazardId[]
  minMagnitude: number
  quakeHours: QuakeHours
  tornadoOnly: boolean
  followStorm: boolean
  ensemble: boolean
  waveMotion: boolean
  convergence: boolean
  ocean: OceanOptions
  base: BaseOptions
  storm: StormSettings
  velocity: boolean
  radar: RadarSelection
  volumeSource: VolumeSource
  satelliteBounds: SatelliteBounds
  point: WeatherPoint | null
}

export const pacific: Camera = { center: [-129, 49.2], zoom: 4.4 }
export const britishColumbia = BC_REPLAY_BOUNDS
export const cameras: Record<Scene, Camera> = {
  cyclone: pacific,
  clouds: pacific,
  'smoke-replay': { center: [-124, 54], zoom: 5.6 },
  jet: pacific,
  storm: { center: [-97.94, 35.48], zoom: 9.2 },
  fraser: { center: [-122.4, 49.145], zoom: 8, bounds: { west: -123.68, south: 48.38, east: -121.12, north: 49.91 } },
  'milton-radar': {
    center: [-82.875, 27.27],
    zoom: 7.5,
    bounds: { west: -84.3, south: 26.1, east: -81.45, north: 28.44 },
  },
  interior: { center: [-122.749, 53.9114], zoom: 7, bounds: INTERIOR_BOUNDS },
  smoke: { center: [-124, 54], zoom: 5.6 },
  satellite: { center: [-119, 41], zoom: 3.5 },
  quakes: { center: [-145, 33], zoom: 2.3 },
  hurricane: { center: [-84.5, 25.5], zoom: 4.4 },
  ocean: { center: [-145, 0], zoom: 2.75 },
}
export function readScene(query: string): Scene {
  const scene = new URLSearchParams(query).get('scene')
  return scene && Object.prototype.hasOwnProperty.call(cameras, scene) ? (scene as Scene) : 'cyclone'
}

const noField: FieldSettings = {
  ...DEFAULT_FIELD_SETTINGS,
  scalar: 'none',
  wind: 'off',
  isobars: false,
  centers: false,
}
export function preset(scene: Scene): StudioState {
  const base: StudioState = {
    view: 'map',
    panel: 'forecast',
    clock: 'forecast',
    times: {},
    request: { model: 'replay', bounds: REPLAY_BOUNDS },
    fields: DEFAULT_FIELD_SETTINGS,
    level: 'surface',
    accumulation: 3,
    imagery: {},
    air: false,
    modelledSmoke: false,
    smokeSource: 'modelled',
    airArchive: null,
    cams: null,
    camsField: 'pm25',
    hazards: [],
    minMagnitude: 2.5,
    quakeHours: 168,
    tornadoOnly: false,
    followStorm: true,
    ensemble: false,
    waveMotion: false,
    convergence: false,
    ocean: DEFAULT_OCEAN,
    base: DEFAULT_BASE,
    storm: DEFAULT_STORM_SETTINGS,
    velocity: false,
    radar: radarReplay,
    volumeSource: 'radar',
    satelliteBounds: [-137, 39, -115, 56],
    point: null,
  }
  switch (scene) {
    case 'cyclone':
      return base
    case 'interior':
      return {
        ...base,
        view: 'storm',
        panel: 'storm',
        volumeSource: 'forecast',
        request: { model: 'hrdps_replay', bounds: INTERIOR_BOUNDS },
        level: 700,
        fields: { ...base.fields, scalar: 'humidity', isobars: false, centers: false },
        storm: { ...base.storm, wind: true, exaggeration: 4 },
      }
    case 'milton-radar':
    case 'fraser': {
      const paired = scene === 'milton-radar'
      return {
        ...base,
        view: 'storm',
        panel: 'storm',
        clock: 'volume',
        radar: paired ? miltonRadarReplay : fraserReplay,
        storm: { ...base.storm, wind: paired, threshold: paired ? 30 : 23, exaggeration: paired ? 2 : 4 },
      }
    }
    case 'jet':
      return {
        ...base,
        level: 250,
        volumeSource: 'forecast',
        storm: { ...base.storm, wind: true },
        fields: { ...base.fields, isobars: false, centers: false },
      }
    case 'storm':
      return { ...base, view: 'storm', panel: 'storm' }
    case 'clouds':
      return { ...base, view: 'storm', panel: 'storm', volumeSource: 'pacific-tops' }
    case 'smoke-replay':
    case 'smoke':
      return {
        ...base,
        request: { model: 'gem_seamless', bounds: britishColumbia, bcReplay: scene === 'smoke-replay' },
        fields: { ...noField, wind: 'particles' },
        cams: 0.82,
        clock: 'cams',
        air: scene === 'smoke',
        panel: 'air',
      }
    case 'hurricane':
      return {
        ...base,
        volumeSource: 'milton-tops',
        clock: 'milton',
        panel: 'hazards',
        fields: noField,
        hazards: ['hurricanes', 'tropical-axes'],
      }
    case 'satellite':
      return { ...base, clock: 'goes', panel: 'imagery', fields: noField, imagery: { goes: 0.93 } }
    case 'quakes':
      return { ...base, clock: 'latest', panel: 'hazards', fields: noField, hazards: ['earthquakes'] }
    case 'ocean':
      return {
        ...base,
        clock: 'sst-anomaly',
        panel: 'ocean',
        imagery: { 'sst-anomaly': 0.93 },
        fields: noField,
        ocean: { ...DEFAULT_OCEAN, enabled: true },
      }
  }
}

export function isGoes(value: string): value is SatelliteSource {
  return value === 'goes' || value === 'goes-east'
}

export function isCloudCase(value: string): value is CloudCase {
  return value === 'pacific-tops' || value === 'milton-tops'
}

export function isImagery(clock: Clock): clock is ImageryId {
  return (
    !isCloudCase(clock) &&
    clock !== 'forecast' &&
    clock !== 'volume' &&
    clock !== 'milton' &&
    clock !== 'latest' &&
    clock !== 'cams'
  )
}

/** A camera is relative to its site or grid. Changing frames or wind levels preserves it. */
export function stormDomain({ volumeSource, request, satelliteBounds, radar }: StudioState) {
  if (volumeSource === 'radar') return [volumeSource, radar.kind, radar.site].join('/')
  if (volumeSource === 'forecast') {
    const { west, south, east, north } = request.bounds
    return [volumeSource, request.model, west, south, east, north].join('/')
  }
  return isGoes(volumeSource) ? [volumeSource, ...satelliteBounds].join('/') : volumeSource
}

export function activeClock(state: StudioState): Clock {
  if (state.view === 'map') return state.clock
  return state.volumeSource === 'radar' ? 'volume' : state.volumeSource
}

export function hasForecast(fields: FieldSettings) {
  return fields.scalar !== 'none' || fields.wind !== 'off' || fields.isobars || fields.centers
}

export function fieldTitle(fields: FieldSettings, level: WindLevel, accumulation: number, label?: string) {
  const altitude = level === 'surface' ? '10 m' : level + ' hPa'
  if (fields.scalar === 'wind' || (fields.scalar === 'none' && fields.wind !== 'off')) return 'Wind at ' + altitude
  if (fields.scalar === 'none') return fields.isobars || fields.centers ? 'Sea level pressure' : 'Weather map'
  const precip = ['precipitation', 'rain', 'snow'].includes(fields.scalar)
  return (label ?? 'Weather') + (precip ? ' · ' + accumulation + ' h' : '')
}

/** A repeated MapLibre world can express the same view one or more turns away. */
export function overlaps(view: ForecastBounds, grid: ForecastBounds) {
  if (view.north < grid.south || view.south > grid.north) return false
  const east = view.east < view.west ? view.east + 360 : view.east
  const gridEast = grid.east < grid.west ? grid.east + 360 : grid.east
  return Math.ceil((view.west - gridEast) / 360) <= Math.floor((east - grid.west) / 360)
}
