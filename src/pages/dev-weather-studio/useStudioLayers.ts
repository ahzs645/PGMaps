import { useMemo, useState } from 'react'
import type { Map as MapLibre } from 'maplibre-gl'
import { CAMS_FIELDS } from './air/cams'
import { useModelledSmoke } from './air/modelled'
import { useAirArchive } from './air/archive'
import { useAirStations } from './air'
import { useCamsHour, useSmokeForecast } from './air/smoke'
import { BOUNDARY_LAYER, FORECAST_ANCHOR } from './basemap'
import { fieldLegend, useWeatherFields } from './fields'
import { convergenceLegend, MARINE_SETTINGS } from './fields/scales'
import { BC_REPLAY_TIME, FORECAST_MODELS, isReplayModel, type ForecastRun, type WindLevel } from './forecast'
import { forecastDisplay } from './forecast/display'
import { useHazards } from './hazards'
import { usePictureLight } from '@/lib/theme/picture'
import { TROPICAL_REPLAY_TIMES } from './hazards/milton'
import { IMAGERY_LAYERS, useImagery } from './imagery'
import { useSatelliteGrid, useSatelliteTimes } from './imagery/satellite'
import { CLOUD_REPLAY_TIME, CLOUD_REPLAY_TIMES, MILTON_CLOUD_TIMES } from './imagery/cloudReplay'
import { satelliteVolume, usePreviousCloudScan } from './satellite'
import { latestSummary } from './latest'
import { useOceanLayers } from './ocean'
import { useRadarPalette, radarLegend, velocityLegend, firstRadarIndex, useRadarMap } from './radar-volume'
import { humidityVolume } from './storm/humidity'
import { estimateStormVolume } from './storm/volume'
import {
  activeClock,
  fieldTitle,
  hasForecast,
  isCloudCase,
  isGoes,
  isImagery,
  type Clock,
  type StudioState,
} from './studio'
import { resolveTime, matchedForecast, REPLAY_START } from './time'
import { useGfsProfile, useRecentTops } from './useLiveVolumes'
import { useCloudArchive, useForecast, useMiltonWind, useRadar } from './useData'

const NO_HAZARDS: [] = []
const NO_IMAGERY = {}

// Forecast runs return immutable cached frames. Orbiting or changing the
// threshold should leave the comparatively expensive 3D texture intact.
function useForecastVolume(
  run: ForecastRun | null,
  index: number,
  level: WindLevel,
  provider: string,
  profile: ReturnType<typeof useGfsProfile>['data'],
) {
  return useMemo(() => {
    if (!run?.sourceUrl || index < 0) return null
    if (run.model === 'gfs_native') return profile ? { humidity: humidityVolume(profile) } : null
    if (run.model === 'hrdps_native') return null
    if (run.atmosphere) return { humidity: humidityVolume(run.atmosphere(index)) }
    const frame = run.frame(index, level, run.stepHours)
    // Use only the pressure levels already loaded in this run, at the same valid time.
    const windFrames = run.availableLevels
      .filter((level) => level !== 'surface')
      .map((level) => run.frame(index, level, run.stepHours))
    return { estimate: estimateStormVolume(frame, { provider, sourceUrl: run.sourceUrl }, windFrames) }
  }, [run, index, level, provider, profile])
}

// Keep the map's settings stable across playback and unrelated panel edits.
function useFieldDisplay(...[run, frame, fields]: Parameters<typeof forecastDisplay>) {
  return useMemo(() => forecastDisplay(run, frame, fields), [run, frame, fields])
}

/** One clock drives the view. Each provider still reports the time it actually drew. */
export function useStudioLayers(
  state: StudioState,
  map: MapLibre | null,
  onSelectEarthquake: () => void,
  update: (patch: Partial<StudioState>) => void,
) {
  const light = usePictureLight()
  const clock = activeClock(state)
  const showMap = state.view === 'map'
  const mapInstance = showMap ? map : null
  const [refreshKey, setRefreshKey] = useState(0)
  const isRadar = clock === 'volume'
  const velocity = isRadar && showMap && state.velocity && state.radar.site !== 'MRMS'
  const cloudCase = !showMap && isCloudCase(clock) ? clock : null
  const satelliteSource = !showMap && isGoes(clock) ? clock : null
  const satelliteImage = useMemo(() => (satelliteSource ? { [satelliteSource]: 1 } : NO_IMAGERY), [satelliteSource])
  const mapFields = showMap && hasForecast(state.fields) && !isRadar && clock !== 'milton'
  const forecast = useForecast(
    state.request,
    clock === 'forecast' || mapFields || state.panel === 'forecast' || state.panel === 'point',
    state.level,
    state.fields.scalar,
  )
  const { run } = forecast
  const baseModel = FORECAST_MODELS.find((option) => option.id === state.request.model)!
  const bcReplay = state.request.bcReplay === true
  const model = bcReplay
    ? { ...baseModel, label: 'GEM replay', description: 'British Columbia · 29 December 2026, 19 UTC · 9 × 7 archive' }
    : baseModel
  const replay = isReplayModel(model.id)
  const radarTimes = useMemo(() => state.radar.times.map((time) => Date.parse(time)), [state.radar])
  const selected = state.times[clock]
  const leader = (() => {
    switch (clock) {
      case 'pacific-tops':
        return resolveTime({ times: CLOUD_REPLAY_TIMES, current: CLOUD_REPLAY_TIME }, selected)
      case 'milton-tops':
        return resolveTime({ times: MILTON_CLOUD_TIMES }, selected)
      case 'forecast':
        return resolveTime(
          { times: run?.times ?? [], initial: model.id === 'replay' ? REPLAY_START : run?.currentIndex },
          selected,
        )
      case 'volume':
        return resolveTime({ times: radarTimes, initial: firstRadarIndex(state.radar) }, selected)
      case 'milton':
        return resolveTime({ times: TROPICAL_REPLAY_TIMES }, selected)
      default:
        return null
    }
  })()
  const hour = useCamsHour()
  const requested = leader ? leader.time : (selected ?? (clock === 'cams' ? (bcReplay ? BC_REPLAY_TIME : hour) : null))
  const imagery = useImagery({
    map: mapInstance,
    selection: showMap ? state.imagery : satelliteImage,
    time: requested,
    clock: isImagery(clock) ? clock : null,
    beforeId: BOUNDARY_LAYER,
    refreshKey,
  })
  const image = isImagery(clock) ? imagery[clock] : null
  // A stored PM2.5 frame has no meaning on the independent Latest clock.
  const hideArchive = bcReplay && clock === 'latest'
  const smoke = useSmokeForecast({
    hour,
    map: mapInstance,
    enabled: showMap && state.cams != null && !hideArchive,
    replay: bcReplay,
    field: state.camsField,
    grid: state.request.bounds,
    opacity: state.cams ?? 0.82,
    beforeId: BOUNDARY_LAYER,
    time: image?.time ?? requested ?? (bcReplay ? BC_REPLAY_TIME : null),
  })
  const cams = hideArchive
    ? {
        ...smoke,
        status: {
          ...smoke.status,
          state: 'empty' as const,
          message: 'CAMS replay hidden on Latest. Choose its replay timeline.',
        },
      }
    : smoke
  // GOES ACHA files are published independently from the infrared mosaic.
  // If GIBS metadata is offline, only offer scans enumerated by NOAA itself.
  const direct = !!satelliteSource && image != null && image.state !== 'loading' && !image.times.length
  const directTimes = useSatelliteTimes(direct ? satelliteSource : null, refreshKey)
  const series = clock === 'cams' ? cams : image
  const { times, index, time } = direct
    ? resolveTime({ times: directTimes.times, initial: directTimes.times.length - 1 }, selected)
    : (leader ??
      resolveTime(
        {
          times: series?.times ?? [],
          current: clock === 'cams' ? requested : series?.time,
          initial: series ? series.times.length - 1 : -1,
        },
        selected,
      ))
  const modelIndex = matchedForecast(run, clock, index, time, replay || bcReplay, requested ?? hour)
  // The map integrates a user-selected window. The 3D estimate needs a
  // precipitation rate for this step, independent of that window.
  const renderFrame =
    mapFields && run && modelIndex >= 0 ? run.frame(modelIndex, state.level, state.accumulation) : null
  const gfsProfile = useGfsProfile(clock === 'forecast' ? run : null, modelIndex)
  const singleProfile = !showMap && clock === 'forecast' && model.id === 'gfs_native'
  const forecastVolume = useForecastVolume(
    !showMap && clock === 'forecast' ? run : null,
    modelIndex,
    state.level,
    model.id === 'replay' ? 'NOAA GFS' : model.label,
    gfsProfile.data,
  )
  const { fields: visibleFields, warning: fieldWarning } = useFieldDisplay(run, renderFrame, state.fields)
  const marine = useMiltonWind(clock === 'milton' && state.convergence, time)
  useWeatherFields({
    map: mapInstance,
    frame: marine.frame ?? renderFrame,
    settings: marine.enabled ? MARINE_SETTINGS : visibleFields,
    beforeId: FORECAST_ANCHOR,
  })
  const radar = useRadar(state.radar, index, isRadar)
  const recentTops = useRecentTops(!showMap && state.radar.kind === 'recent' ? radar.volume : null)
  const cloudArchive = useCloudArchive(cloudCase ? times[0] : null, index, refreshKey)
  const liveTops = useSatelliteGrid({ source: satelliteSource, time, bounds: state.satelliteBounds, refreshKey })
  const livePrevious = usePreviousCloudScan(liveTops.grid, refreshKey)
  const satellite = cloudCase ? cloudArchive : liveTops
  const cloudScene = useMemo(() => (satellite.grid ? satelliteVolume(satellite.grid) : null), [satellite.grid])
  const estimate = forecastVolume?.estimate
  const volume = cloudScene ?? forecastVolume?.humidity ?? estimate ?? recentTops.data ?? radar.volume
  const radarPalette = useRadarPalette(state.storm.threshold)
  useRadarMap({
    palette: radarPalette,
    map: mapInstance,
    velocity,
    volume: radar.volume,
    beforeId: BOUNDARY_LAYER,
    minimum: state.storm.threshold,
  })
  const air = useAirStations({ map: mapInstance, enabled: state.air && showMap, time, smoke: cams.run })
  const modelledSmoke = useModelledSmoke({
    map: mapInstance,
    enabled: showMap && state.modelledSmoke,
    source: state.smokeSource,
    beforeId: BOUNDARY_LAYER,
  })
  const airArchive = useAirArchive({ map: mapInstance, network: showMap ? state.airArchive : null })
  const hazards = useHazards({
    onSelectEarthquake,
    stormControls: {
      follow: state.followStorm,
      ensemble: state.ensemble,
      waveMotion: state.waveMotion,
      convergence: state.convergence,
      setWaveMotion: (waveMotion: boolean) => update({ waveMotion }),
      setConvergence: (convergence: boolean) => update({ convergence }),
      setFollow: (followStorm: boolean) => update({ followStorm }),
      setEnsemble: (ensemble: boolean) => update({ ensemble }),
    },
    map: mapInstance,
    enabled: showMap ? state.hazards : NO_HAZARDS,
    time,
    minMagnitude: state.minMagnitude,
    quakeHours: state.quakeHours,
    tornadoOnly: state.tornadoOnly,
    tropicalReplay: clock === 'milton',
    replayTime: clock === 'milton' ? (time ?? undefined) : undefined,
  })
  const ocean = useOceanLayers(mapInstance, state.ocean)
  const images = IMAGERY_LAYERS.filter((item) => state.imagery[item.id] != null)
  const primary = images.find((item) => item.id === clock)
  const visibleForecast = !!renderFrame && hasForecast(visibleFields)
  const latestImages =
    clock === 'latest'
      ? images.filter(({ id }) => state.imagery[id] && (imagery[id]?.state === 'ready' || imagery[id]?.shown))
      : []
  const latest =
    clock === 'latest'
      ? latestSummary({
          forecast: visibleForecast || !!cams.legend || latestImages.some((item) => item.forecast),
          observations: (state.air && air.status.count > 0) || latestImages.some((item) => !item.forecast),
          stations: !!state.airArchive && airArchive.status.state === 'ready',
          smoke: state.modelledSmoke && modelledSmoke.status.state === 'ready' ? state.smokeSource : null,
          region: !!ocean,
          hazards: hazards.statuses,
        })
      : null
  const latestBadge = latest?.badge ?? null
  const archiveBadge = latest?.archive ? latest.badge : null
  // Latest has no shared playhead. Stamp the main model on the capture and
  // let the source credits report the times of any other visible overlays.
  const latestTime = clock === 'latest' ? (cams.legend ? cams.time : visibleForecast ? renderFrame?.time : null) : null
  // Keep the captured timestamp and legend on the pixels that are still drawn.
  const showing = showMap && primary && state.imagery[primary.id] ? imagery[primary.id] : null
  const shownTime =
    velocity && radar.volume?.velocity
      ? Date.parse(radar.volume.velocity.time)
      : (showing?.shown?.time ?? (showing?.state === 'ready' ? showing.time : null) ?? latestTime ?? time)
  const visibleImage = showing?.state === 'ready' || showing?.shown ? primary : undefined
  const scale = renderFrame ? fieldLegend(visibleFields.scalar, light) : null
  const upperField =
    (run?.model === 'gfs_native' && (state.fields.scalar === 'temperature' || state.fields.scalar === 'humidity')) ||
    (run?.model === 'hrdps_replay' && state.fields.scalar === 'humidity')
  const field =
    upperField && scale
      ? { ...scale, label: scale.label + ' · ' + (state.level === 'surface' ? '2 m' : state.level + ' hPa') }
      : scale
  // When CAMS sits above a forecast fill, keep both scales available. The
  // scene title may describe PM2.5, so name the forecast level or window here.
  const secondaryLegend =
    cams.legend && renderFrame && field && visibleFields.opacity > 0
      ? { ...field, label: fieldTitle(visibleFields, state.level, renderFrame.accumulationHours, field.label) }
      : null
  const legend = isRadar
    ? velocity
      ? radar.volume?.velocity
        ? velocityLegend
        : null
      : showMap
        ? radarPalette.legend
        : radarLegend
    : (cams.legend ?? (marine.frame ? convergenceLegend : visibleFields.opacity > 0 ? field : null))
  const noRates = estimate && estimate.estimate.missingRates === estimate.width * estimate.height
  const forecastWarning = noRates
    ? 'Precipitation rate unavailable for this frame.'
    : estimate?.estimate.missingRates
      ? 'Precipitation rates are missing in parts of the grid.'
      : fieldWarning
  const aerosol = CAMS_FIELDS[cams.field]
  function sceneTitle() {
    if (cloudCase)
      return cloudCase === 'pacific-tops' ? 'Pacific cyclone · Cloud tops' : 'Hurricane Milton · Cloud tops'
    if (satelliteSource) return (satelliteSource === 'goes' ? 'GOES-West' : 'GOES-East') + ' · Cloud tops'
    if ((clock === 'cams' || clock === 'latest') && cams.legend) {
      if (visibleForecast && visibleFields.wind !== 'off') return aerosol.label + ' and wind'
      return cams.field === 'pm25' ? 'Surface PM2.5' : aerosol.label
    }
    if (velocity) return state.radar.site + ' · Radial velocity'
    if (isRadar) return state.radar.title
    if (clock === 'milton') return 'Hurricane Milton'
    if (!showMap) {
      if (singleProfile) return forecast.error ? 'GFS unavailable' : 'GFS · Humidity'
      if (model.id === 'hrdps_replay') return forecast.error ? 'HRDPS unavailable' : 'Prince George · Humidity'
      const label = model.label + ' · Cloud estimate'
      if (!estimate) return run ? model.label + ' · No forecast data' : label
      if (noRates) return label + ' · No rate data'
      return label + ' · ' + estimate.estimate.frame.accumulationHours + ' h mean rate'
    }
    if (primary && state.imagery[primary.id]) return primary.label
    if (renderFrame && visibleForecast)
      return fieldTitle(visibleFields, state.level, renderFrame.accumulationHours, field?.label)
    if (clock === 'cams' && state.cams)
      return cams.status.state === 'loading' ? 'Loading ' + aerosol.label : aerosol.label + ' unavailable'
    if (primary || clock === 'cams') return 'Layer hidden'
    if (latest && latest.badge !== 'No data') return latest.title
    if (fieldWarning || (run && mapFields && !renderFrame)) return 'No forecast data'
    if (latest) return latest.title
    if (clock === 'forecast' && model.id === 'hrdps_native' && !state.request.downloadGrid) return 'Grid not loaded'
    if (clock === 'forecast' && run) return 'Layer hidden'
    if (clock === 'forecast' && forecast.error) return model.label + ' unavailable'
    return model.label
  }
  const title = sceneTitle()
  const clocks: { value: Clock; label: string }[] = [
    { value: 'forecast', label: model.id === 'replay' ? 'GFS replay' : model.label },
    { value: 'volume', label: state.radar.site + ' radar' },
    { value: 'milton', label: 'Milton replay' },
    { value: 'latest', label: 'Latest available' },
    ...(state.cams != null ? [{ value: 'cams' as const, label: bcReplay ? 'CAMS replay' : aerosol.title }] : []),
    ...(cloudCase ? [{ value: cloudCase, label: 'GOES replay' }] : []),
    ...(satelliteSource
      ? [{ value: satelliteSource, label: satelliteSource === 'goes' ? 'GOES-West' : 'GOES-East' }]
      : []),
    ...(showMap ? images : []).map((item) => ({ value: item.id, label: item.label })),
  ]
  const busy =
    gfsProfile.loading ||
    recentTops.loading ||
    marine.loading ||
    satellite.loading ||
    directTimes.loading ||
    (clock === 'cams' && cams.status.state === 'loading') ||
    (isRadar && radar.loading) ||
    (clock === 'forecast' && forecast.loading) ||
    (isImagery(clock) && (!image || image.state === 'loading'))
  return {
    clock,
    clocks: clocks.filter(
      (c) =>
        c.value === clock ||
        (showMap &&
          (c.value !== 'latest' ||
            (!replay && !bcReplay) ||
            state.modelledSmoke ||
            state.airArchive ||
            state.air ||
            state.hazards.length ||
            state.ocean.enabled ||
            images.length ||
            (state.cams != null && !bcReplay)) &&
          c.value !== 'volume' &&
          (c.value !== 'milton' || state.hazards.includes('hurricanes'))),
    ),
    times,
    index,
    time,
    busy,
    gfsProfile,
    singleProfile,
    recentTops,
    run,
    forecast,
    forecastWarning,
    visibleFields,
    model,
    modelIndex,
    mapFields,
    frame: renderFrame,
    marine,
    volume,
    velocity,
    radarPalette,
    radar,
    satellite,
    previousCloud: cloudCase ? cloudArchive.previous : livePrevious,
    satelliteSource,
    cloudCase,
    bcReplay,
    satelliteTimes: direct ? directTimes : null,
    legend,
    secondaryLegend,
    archiveBadge,
    latestBadge,
    title,
    primary,
    daily: primary?.source.service === 'gibs' && primary.source.daily,
    visibleImage,
    shownTime,
    modelledSmoke,
    airArchive,
    air,
    cams,
    hazards,
    images,
    imagery,
    ocean,
    refreshImagery: () => setRefreshKey((key) => key + 1),
  }
}
export type StudioLayers = ReturnType<typeof useStudioLayers>
