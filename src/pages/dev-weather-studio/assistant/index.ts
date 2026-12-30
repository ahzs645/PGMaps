import { useWebMCPTools, type WebMCPTool } from '@/lib/webmcp'
import { INTERIOR_TIMES } from '../forecast/types'
import { MILTON_CLOUD_TIMES } from '../imagery/cloudReplay'
import type { ReplayControls } from '../presentation/types'
import { fraserReplay, miltonRadarReplay, radarReplay } from '../radar-volume'
import { activeClock, preset, type Scene, type StudioState } from '../studio'
import { adjustment, controls, parameters, replays, schema, type Replay } from './controls'

type Options = ReplayControls & {
  locked: boolean
  changeScene: (scene: Scene) => void
  update: (patch: Partial<StudioState>) => void
}

/** A retry copies the selection but keeps the bundled archive's time array. */
function bundledRadar(radar: StudioState['radar']) {
  if (radar.kind !== 'replay' || radar.volumes !== undefined) return
  return [radarReplay, miltonRadarReplay, fraserReplay].find(
    ({ site, times, source }) => radar.site === site && radar.times === times && radar.source === source,
  )
}

/** A route name alone cannot distinguish a public replay from a live or imported layer. */
function local(scene: Replay, state: StudioState) {
  const smoke = scene === 'smoke-replay'
  const milton = scene === 'hurricane'
  const radar = scene === 'storm' || scene === 'milton-radar' || scene === 'fraser'
  const archive = scene === 'fraser' ? fraserReplay : scene === 'milton-radar' ? miltonRadarReplay : radarReplay
  // Keep this allowlist independent of preset defaults. An online provider
  // introduced in a preset must not become available through these tools.
  const view = radar || scene === 'clouds' || scene === 'interior' ? 'storm' : 'map'
  const clock = radar ? 'volume' : scene === 'clouds' ? 'pacific-tops' : smoke ? 'cams' : milton ? 'milton' : 'forecast'
  const model = smoke ? 'gem_seamless' : scene === 'interior' ? 'hrdps_replay' : 'replay'
  return (
    state.view === view &&
    activeClock(state) === clock &&
    state.request.model === model &&
    !!state.request.bcReplay === smoke &&
    bundledRadar(state.radar) === archive &&
    !state.storm.imagery &&
    state.base.style === 'atlas' &&
    !state.base.terrain &&
    !state.ocean.enabled &&
    !state.air &&
    !state.airArchive &&
    !state.modelledSmoke &&
    (smoke ? !!state.cams : state.cams == null) &&
    !Object.keys(state.imagery).length &&
    (!milton || state.hazards.includes('hurricanes')) &&
    state.hazards.every((id) => milton && (id === 'hurricanes' || id === 'tropical-axes'))
  )
}

/** Limit volume controls to the selected archive and its public
 * timestamps, including when a user switches sources within the same route. */
function matchesArchive(scene: Replay, { layers, state }: Options) {
  const { times, volume, run, index } = layers
  if (scene === 'interior') {
    if (run && run.model !== 'hrdps_replay') return false
    if (volume && (volume.site !== 'HRDPS' || volume.atmosphere?.time !== Date.parse(volume.time))) return false
    return (
      !times.length || (times.length === INTERIOR_TIMES.length && times.every((time, i) => time === INTERIOR_TIMES[i]))
    )
  }
  if (scene !== 'fraser' && scene !== 'milton-radar') return true
  if (volume && (volume.site !== state.radar.site || (scene === 'fraser' && volume.datum !== 'asl'))) return false
  const tops = volume?.companion
  if (
    tops &&
    (scene !== 'milton-radar' || tops.site !== 'GOES-16' || Date.parse(tops.time) !== MILTON_CLOUD_TIMES[index])
  )
    return false
  return (
    times.length === state.radar.times.length && times.every((time, i) => time === Date.parse(state.radar.times[i]))
  )
}

function utc(value?: number | string | null) {
  const time = typeof value === 'string' ? Date.parse(value) : value
  return time != null && Number.isSafeInteger(time) && time > 0 && time <= 8.64e15 ? new Date(time).toISOString() : null
}

function providers(scene: Replay, { state, layers }: Options) {
  const source = (name: string, time?: number | string | null) => ({ name, validUTC: utc(time) })
  const { volume } = layers
  function wind(name: string) {
    const surface = state.storm.wind && volume?.surfaceFlow
    return surface
      ? [
          {
            ...source(name + ' · 10 m wind', surface.time),
            ...(surface.issuedAt != null ? { issuedUTC: utc(surface.issuedAt) } : {}),
          },
        ]
      : []
  }
  switch (scene) {
    case 'interior': {
      const model = volume?.atmosphere
      return [
        { ...source('ECCC HRDPS · relative humidity', model?.time), issuedUTC: utc(model?.issuedAt) },
        ...wind('ECCC HRDPS'),
      ]
    }
    case 'milton-radar': {
      const tops = state.storm.cloudTops && volume?.companion
      return [
        { ...source('NOAA NEXRAD Level II · KTBW', volume?.time), endUTC: utc(volume?.endTime) },
        ...(tops
          ? [
              {
                ...source('NOAA GOES-16 cloud tops', tops.time),
                startUTC: utc(tops.startTime),
                endUTC: utc(tops.endTime),
              },
            ]
          : []),
        ...wind('NOAA / NCEP GFS 0.25°'),
      ]
    }
    case 'fraser':
      return [source('NOAA MRMS · reflectivity above sea level', volume?.time)]
    case 'storm':
      return [source('NOAA NEXRAD Level II', volume?.time), ...wind('NOAA RTMA')]
    case 'clouds':
      return [source('NOAA GOES-West cloud tops', layers.satellite.grid?.time), ...wind('NOAA / NCEP GFS 0.5°')]
    case 'hurricane': {
      const { statuses, replay } = layers.hazards
      const result = [source('NHC Milton forecast', statuses.hurricanes?.asOf)]
      if (state.hazards.includes('tropical-axes')) {
        result.push(source('NHC Tropical Weather Discussion', statuses['tropical-axes']?.asOf))
        if (replay.atlantic) result.push(source('NHC Atlantic analysis', replay.atlantic.analysis))
        if (replay.pacific) result.push(source('NHC E Pacific analysis', replay.pacific.analysis))
        if (state.waveMotion && replay.motionTime != null)
          result.push(source('PGMaps experimental 6 h wave motion', replay.motionTime))
      }
      if (state.ensemble) result.push(source('NOAA GEFS', replay.ensembleTime))
      if (state.convergence) result.push(source('NOAA GFS marine wind convergence', layers.marine.frame?.time))
      return result
    }
    case 'smoke-replay': {
      const result = [source('Copernicus CAMS PM2.5', layers.cams.time)]
      if (layers.mapFields) result.push(source('ECCC GEM', layers.frame?.time))
      return result
    }
    default: {
      const result = [source('NOAA GFS', layers.frame?.time)]
      if (state.fields.scalar === 'pressureAnomaly') result.push(source('ERA5 1990–2019 reference'))
      return result
    }
  }
}

function inspect(options: Options) {
  const { scene, state, layers } = options
  const replay = replays.find((id) => id === scene)
  if (
    !replay ||
    !local(replay, state) ||
    !matchesArchive(replay, options) ||
    layers.clock !== activeClock(state) ||
    layers.bcReplay !== !!state.request.bcReplay
  )
    return null
  const { clock, times, index, time, shownTime } = layers
  const sources = providers(replay, options)
  const ready =
    !layers.busy && !!utc(time) && time === times[index] && shownTime === time && sources[0]?.validUTC === utc(time)
  return {
    scene: replay,
    view: state.view,
    clock,
    clocks: layers.clocks.map(({ value }) => value).filter((id) => id === clock || id === 'forecast'),
    providers: sources,
    ready,
    playing: options.playing,
    frame: times[index] == null ? null : index + 1,
    frameCount: times.length,
    selectedUTC: utc(time),
    displayedUTC: ready ? utc(shownTime) : null,
    firstUTC: utc(times[0]),
    lastUTC: utc(times[times.length - 1]),
    controls: ['frame', ...controls[replay]],
  }
}

/** Build fixed definitions. useWebMCPTools supplies the latest callbacks without re-registering every frame. */
export function replayTools(options: Options): WebMCPTool[] {
  const editable = () => !options.locked && !!bundledRadar(options.state.radar)
  function check(signal: AbortSignal) {
    signal.throwIfAborted()
    if (!editable()) throw Error('Weather replay changes are currently unavailable.')
  }
  return [
    {
      name: 'read_weather_replay',
      description:
        'Read the active bundled weather replay, providers, clock and one-based frame times in UTC. Other views return no replay details.',
      annotations: { readOnlyHint: true },
      inputSchema: schema('read'),
      execute(input, { signal }) {
        signal.throwIfAborted()
        parameters(input, 'read')
        return { presets: [...replays], canChange: editable(), replay: inspect(options) }
      },
    },
    {
      name: 'open_weather_replay',
      description:
        'Open a bundled Pacific cyclone, jet stream, BC smoke-replay, Hurricane Milton, El Reno radar (storm), Pacific cloud tops (clouds), Prince George humidity (interior), Tampa Bay radar with GOES (milton-radar), or Fraser Valley radar (fraser). Read the replay again once loaded.',
      inputSchema: schema('open'),
      execute(input, { signal }) {
        check(signal)
        const { scene } = parameters(input, 'open')!
        if (!local(scene, preset(scene))) throw Error('This preset is unavailable for local replay.')
        options.changeScene(scene)
        return { requested: scene }
      },
    },
    {
      name: 'set_weather_replay',
      description:
        'Seek or adjust the current bundled replay. First read its scene, frameCount and controls. Weather fields apply to cyclone and jet. Hurricane supports ensemble, convergence and experimental six-hour waveMotion. In 3D use section and exaggeration, surfaceWind where available, thresholdDbz for radar, minimumTopKm for clouds, cloudTops for milton-radar and humidityThreshold for interior.',
      inputSchema: schema('set'),
      execute(input, { signal }) {
        check(signal)
        const args = parameters(input, 'set')!
        const replay = inspect(options)
        if (!replay?.ready || replay.scene !== args.scene)
          throw Error('Read the current replay and wait until it is ready.')
        const index = args.frame == null ? null : args.frame - 1
        const target = index == null ? null : utc(options.layers.times[index])
        if (index != null && !target) throw Error('Frame outside the active replay.')
        const patch = adjustment(args, options.state, options.layers)
        if (index != null) {
          options.setPlaying(false)
          options.seek(index)
        }
        if (Object.keys(patch).length) options.update(patch)
        return { requested: args.scene, frame: args.frame, requestedUTC: target }
      },
    },
  ]
}

export function useReplayAssistant(options: Options, enabled = true) {
  useWebMCPTools(enabled ? replayTools(options) : [])
}
