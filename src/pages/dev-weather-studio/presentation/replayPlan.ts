import type { CanvasSource, Map as MapLibre } from 'maplibre-gl'
import { forecastDisplay } from '../forecast/display'
import { getHazardStamp, sourceId } from '../hazards/layers'
import { milton } from '../hazards/milton'
import { imageryLayerIds } from '../imagery/render'
import type { ImageryStatus } from '../imagery/frames'
import type { ReplayControls, Scene } from './types'

export const MAX_FRAMES = 72
export const MAX_BYTES = 64 * 1024 * 1024
export type ReplayRate = 1 | 2 | 4
export type ReplayOutput = { format: 'zip' } | { format: 'webm'; rate: ReplayRate }

// A scan selected in the Radar panel may differ from the route used to
// open it. Name the download and the manifest for the data actually shown.
function radarCase({ state, layers }: ReplayControls) {
  if (layers.clock !== 'volume' || state.radar.kind !== 'replay') return null
  switch (state.radar.site) {
    case 'KTLX':
      return 'storm'
    case 'MRMS':
      return 'fraser'
    case 'KTBW':
      return 'milton-radar'
    default:
      return null
  }
}

export function archiveScene(replay: ReplayControls) {
  if (replay.layers.clock === 'forecast' && replay.state.request.model === 'hrdps_replay') return 'interior'
  return radarCase(replay) ?? replay.scene
}

// A map of radial velocity shows one pass acquired after the first radial.
// Keep the parent's timeline index but stamp the pixels at the sweep time.
export function displayedTime({ layers }: ReplayControls, timelineTime: number) {
  return layers.clock === 'volume' && layers.velocity ? Date.parse(layers.volume?.velocity?.time ?? '') : timelineTime
}

function radarIssue({ state, layers }: ReplayControls) {
  const { volume, time } = layers
  if (!volume || volume.site !== state.radar.site || time == null || Date.parse(volume.time) !== time)
    return layers.radar?.error ?? 'Wait for the selected radar volume to load.'
  if (layers.velocity && !volume.velocity) return 'This scan has no velocity sweep. Select Column max.'
  if (state.view === 'storm' && state.storm.cloudTops && volume.site === 'KTBW') {
    const tops = volume.companion
    if (!tops || !(Date.parse(tops.startTime) <= time && time <= Date.parse(tops.endTime)))
      return 'The paired GOES scan is unavailable. Turn off cloud tops to export radar only.'
  }
  return null
}

// WebCodecs is independent of the MediaRecorder used for live capture.
// Test the actual codec and frame dimensions only when the user exports.
export function webmAvailable() {
  return (
    globalThis.isSecureContext === true &&
    typeof VideoFrame === 'function' &&
    typeof VideoEncoder === 'function' &&
    typeof VideoEncoder.isConfigSupported === 'function'
  )
}

// Use the actual clock and layers as well as the preset name. A user can
// activate live imagery or change models without changing the route.
export function replayIssue(replay: ReplayControls, indexes: readonly number[] = [0]) {
  const { scene, state, layers } = replay
  const { clock } = layers
  const { fields, storm } = state
  const missing = 'Open a built-in replay to export its frames.'
  const radar = radarCase(replay)
  const interior = clock === 'forecast' && state.request.model === 'hrdps_replay' && !layers.bcReplay
  if (state.view === 'storm') {
    if (!radar && !interior && !(scene === 'clouds' && layers.cloudCase)) return missing
    if (storm.rotate || storm.rain || storm.lightning || storm.imagery)
      return 'Turn off auto-rotation, rain, lightning and online ground imagery for a still sequence.'
  } else {
    const weather =
      interior ||
      ((scene === 'cyclone' || scene === 'jet') &&
        clock === 'forecast' &&
        state.request.model === 'replay' &&
        !layers.bcReplay)
    const smoke =
      scene === 'smoke-replay' && clock === 'cams' && layers.bcReplay && layers.cams.field === 'pm25' && !!state.cams
    const track = scene === 'hurricane' && clock === 'milton' && state.hazards.includes('hurricanes')
    if (!weather && !smoke && !track && !radar) return missing
    if (
      state.base.style !== 'atlas' ||
      state.base.terrain ||
      state.air ||
      state.airArchive ||
      state.modelledSmoke ||
      state.ocean.enabled ||
      Object.values(state.imagery).some(Boolean) ||
      (!smoke && !!state.cams) ||
      state.hazards.some((id) => !track || (id !== 'hurricanes' && id !== 'tropical-axes'))
    )
      return 'Use the Atlas map without terrain, station archives, archived smoke or live overlays for a replay sequence.'
    if (weather && !fieldsVisible(fields)) return 'Enable a forecast field, wind or pressure lines first.'
    if (radar && !layers.velocity && (layers.radarPalette?.hidden || layers.radarPalette?.loading))
      return 'Wait for a visible radar palette or restore the default colours.'
    if (track && state.convergence && (layers.time == null || layers.marine.frame?.time !== layers.time))
      return layers.marine.error
        ? 'Marine convergence is unavailable. Turn it off or retry loading the replay.'
        : 'Wait for the marine convergence field at the selected forecast time.'
  }
  if (layers.busy || layers.index < 0 || layers.times.length < 2 || layers.shownTime == null)
    return 'Wait for the replay to finish loading.'
  if (radar) {
    const issue = radarIssue(replay)
    if (issue) return issue
  }
  if (interior) {
    const run = layers.run
    if (run?.model !== 'hrdps_replay' || !run.atmosphere)
      return layers.forecast?.error ?? 'Wait for the HRDPS replay to load.'
    for (const index of indexes)
      if (
        run.times[index] == null ||
        run.times[index] !== layers.times[index] ||
        run.atmosphere(index).time !== layers.times[index]
      )
        return 'Replay frame ' + (index + 1) + ' has no matching HRDPS profile.'
  }
  // Every interval starts at index zero, even if the playhead is on the
  // final, complete total. Validate the selected indexes again before ZIP
  // export, using the same cached fields and hidden-layer rules as the map.
  if (state.view === 'map' && layers.mapFields && fieldsVisible(fields) && (clock === 'forecast' || clock === 'cams')) {
    const { run } = layers
    if (!run) return layers.forecast.error ?? 'Wait for the forecast fields to load.'
    for (const index of indexes) {
      const modelIndex = run.times.indexOf(layers.times[index])
      const label = index === 0 ? 'The first replay frame' : 'Replay frame ' + (index + 1)
      if (modelIndex < 0) return label + ' has no matching forecast.'
      const frame = run.frame(modelIndex, state.level, state.accumulation)
      const visible = forecastDisplay(run, frame, fields).fields
      if (
        (fields.opacity > 0 || fields.extremes) &&
        ['precipitation', 'rain', 'snow'].includes(fields.scalar) &&
        visible.scalar === 'none'
      ) {
        const choice = frame.accumulationHours > run.stepHours ? run.stepHours + ' h or another field' : 'another field'
        return label + ' has no complete ' + frame.accumulationHours + ' h total. Choose ' + choice + '.'
      }
      if (clock === 'forecast' && !fieldsVisible(visible)) return label + ' has no data for the selected fields.'
    }
  }
  return null
}

export function replayPlan(
  length: number,
  step: number,
  width: number,
  height: number,
  format: ReplayOutput['format'] = 'zip',
) {
  const count = Math.ceil(length / step)
  if (
    !Number.isSafeInteger(length) ||
    !Number.isSafeInteger(step) ||
    step < 1 ||
    count < 2 ||
    count > MAX_FRAMES ||
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    !(width > 0 && height > 0)
  )
    return null
  const scale = Math.min(1, (count > 24 ? 960 : 1280) / Math.max(width, height))
  // Avoid odd chroma plane sizes on hardware encoders. ZIP keeps the
  // original single-pixel precision and never enlarges a small surface.
  const size = (n: number) => (format === 'webm' ? Math.floor((n * scale) / 2) * 2 : Math.max(1, Math.round(n * scale)))
  if (!size(width) || !size(height)) return null
  return {
    indexes: Array.from({ length: count }, (_, i) => i * step),
    width: size(width),
    height: size(height),
  }
}
export type ReplayPlan = NonNullable<ReturnType<typeof replayPlan>>

export function fieldsVisible(fields: ReplayControls['state']['fields']) {
  return (
    fields.wind !== 'off' ||
    fields.centers ||
    fields.isobars ||
    (fields.scalar === 'ivt' && fields.rivers) ||
    (fields.scalar !== 'none' && (fields.opacity > 0 || fields.extremes))
  )
}

export function displayedImage(status?: ImageryStatus) {
  return status?.shown ?? (status?.state === 'ready' ? status : null)
}

function camsUnavailable({ clock, cams }: ReplayControls['layers']) {
  return (
    cams.status.state === 'error' ||
    (cams.status.state === 'empty' && (clock === 'cams' || !cams.available.includes(cams.field)))
  )
}

// A missing archive can leave a perfectly loaded basemap. A failed raster
// handoff can leave a complete older image. Explain either before capture.
export function mapCaptureIssue({ state, layers }: ReplayControls) {
  if (state.cams && camsUnavailable(layers))
    return 'CAMS is unavailable. Check the time or change the layer in Air before exporting.'
  if (state.modelledSmoke) {
    const { status } = layers.modelledSmoke
    if (status.state === 'error')
      return status.label + ' is unavailable. Retry or hide the archive in Air before exporting.'
    if (status.state !== 'ready') return 'Wait for ' + status.label + ' to load before exporting.'
  }
  for (const { id, label } of layers.images) {
    if (!state.imagery[id]) continue
    const status = layers.imagery[id]
    if (!status || status.state === 'loading') continue
    if (status.state === 'ready' && status.time != null && !status.shown) continue
    const reason = status.shown ? ' is showing a held frame.' : ' has no complete frame.'
    return label + reason + ' Refresh or hide this layer before exporting.'
  }
  return ''
}

function geoReady(map: MapLibre, key: string, expected: boolean) {
  const mounted = map.getSource(key)
  return expected ? !!mounted && map.isSourceLoaded(key) : !mounted
}

function overlayTime(map: MapLibre, name: 'wind' | 'annotations') {
  return map.getCanvasContainer().querySelector<HTMLCanvasElement>('canvas[data-weather-overlay="' + name + '"]')
    ?.dataset.validTime
}

function miltonReady(map: MapLibre, { layers, state }: ReplayControls) {
  const { time, hazards } = layers
  if (time == null) return false
  if (state.convergence) {
    if (layers.marine.frame?.time !== time) return false
    const data = map.getSource<CanvasSource>('weather-studio-field')?.getCanvas()?.dataset
    if (
      data?.weatherField !== 'convergence' ||
      data.validTime !== String(time) ||
      overlayTime(map, 'wind') !== String(time)
    )
      return false
  }
  if (state.hazards.includes('tropical-axes')) {
    const status = hazards.statuses['tropical-axes']
    const stamp = getHazardStamp(map.getSource(sourceId('tropical-axes')))
    // Discussions run on their own publication schedule. A requested
    // motion estimate can legitimately be absent for uncertain speeds.
    if (
      !status?.count ||
      status.asOf == null ||
      stamp?.asOf !== status.asOf ||
      stamp.motionEstimate !== hazards.replay.motionAvailable ||
      (stamp.motionEstimate && !state.waveMotion)
    )
      return false
  }
  if (!state.hazards.includes('hurricanes')) return true
  const source = sourceId('hurricanes')
  if (
    hazards.statuses.hurricanes?.asOf !== time ||
    getHazardStamp(map.getSource(source))?.asOf !== time ||
    !map.getLayer(source + '-points')
  )
    return false
  const forecast = milton(time)
  const point = forecast.focus
  if (!point || forecast.asOf !== time) return false
  const pixel = map.project(point)
  const { clientWidth, clientHeight } = map.getCanvas()
  if (!Number.isFinite(pixel.x) || !Number.isFinite(pixel.y) || !(clientWidth > 0 && clientHeight > 0)) return false
  // Fit tropics can put Milton outside the viewport. The loaded GeoJSON
  // and publication stamp are still required when the marker is offscreen.
  if (pixel.x < 0 || pixel.y < 0 || pixel.x >= clientWidth || pixel.y >= clientHeight) return true
  const hits = map.queryRenderedFeatures(pixel, { layers: [source + '-points'] })
  const current = forecast.records.find(
    ({ geometry }) =>
      geometry.type === 'Point' && geometry.coordinates[0] === point[0] && geometry.coordinates[1] === point[1],
  )
  return !!current?.label && hits.some((feature) => feature.properties.label === current.label)
}

function imageryReady(map: MapLibre, { layers, state }: ReplayControls) {
  for (const { id } of layers.images) {
    if (!state.imagery[id]) continue
    const status = layers.imagery[id]
    const visible = displayedImage(status)
    const ids = imageryLayerIds(id)
    if (visible?.time == null) return false
    // A live video can hold a correctly labelled earlier scan. Never stamp
    // it with the newly requested clock, even if the new tiles failed.
    if (layers.clock === id && (visible.time !== layers.shownTime || (!status?.shown && visible.time !== layers.time)))
      return false
    // During a handoff, a second, transparent source can still be loading.
    // Only the currently visible layer has to finish before capture.
    if (
      !ids.some((key) => {
        const layer = map.getLayer(key)
        if (!layer || !('source' in layer)) return false
        const opacity = map.getPaintProperty(key, layer.type === 'fill' ? 'fill-opacity' : 'raster-opacity')
        return opacity !== 0 && map.isSourceLoaded(layer.source)
      })
    )
      return false
  }
  return true
}

export function mapMatches(map: MapLibre, replay: ReplayControls, still = false) {
  const { layers, state } = replay
  const fields = layers.visibleFields ?? state.fields
  const time = layers.time
  if (still && (map.isMoving() || !map.loaded())) return false
  const forecastVisible = layers.mapFields && fieldsVisible(fields)
  const hidden =
    layers.clock === 'cams'
      ? !state.cams
      : layers.clock === 'forecast'
        ? !forecastVisible
        : layers.primary && !state.imagery[layers.primary.id]
  if (layers.busy && !hidden && !layers.visibleImage) return false
  if (!imageryReady(map, replay)) return false
  // A GeoJSON update returns before the tile worker replaces the previous
  // records. Empty time-filtered feeds remove their sources altogether.
  if (state.air && !geoReady(map, 'weather-studio-air', layers.air.status.count > 0)) return false
  if (state.airArchive && !geoReady(map, 'weather-studio-air-archive', layers.airArchive.sites.length > 0)) return false
  if (
    state.modelledSmoke &&
    (layers.modelledSmoke.status.state !== 'ready' ||
      layers.modelledSmoke.source !== state.smokeSource ||
      !geoReady(map, 'weather-studio-modelled-smoke', true))
  )
    return false
  for (const id of state.hazards) if (!geoReady(map, sourceId(id), !!layers.hazards.statuses[id]?.count)) return false
  if (layers.clock === 'milton' && !miltonReady(map, replay)) return false
  if (layers.clock === 'volume') {
    const id = 'weather-studio-radar-volume'
    const data = map.getSource<CanvasSource>(id)?.getCanvas()?.dataset
    const volume = layers.volume
    if (
      !volume ||
      data?.validTime !== volume.time ||
      volume.site !== state.radar.site ||
      Date.parse(volume.time) !== time ||
      layers.shownTime !== displayedTime(replay, time) ||
      (layers.velocity
        ? !volume.velocity || data.product !== 'velocity' || data.sweepTime !== volume.velocity.time
        : data.product !== 'reflectivity') ||
      !map.getSource(id + '-features') ||
      !map.isSourceLoaded(id + '-features')
    )
      return false
  }
  if (state.cams) {
    const { cams, clock, bcReplay } = layers
    if (cams.status.state === 'loading' || camsUnavailable(layers)) return false
    const id = 'weather-studio-cams-pm25'
    const data = map.getSource<CanvasSource>(id)?.getCanvas()?.dataset
    // PM2.5, dust and optical depth share one canvas and can share the same
    // valid hour. Wait for the selected variable before relabelling its pixels.
    const field = bcReplay ? 'pm25' : state.camsField
    if (cams.time == null) {
      // Secondary CAMS overlays can be outside coverage on another clock.
      if (clock === 'cams' || data || cams.frame) return false
    } else if (
      (clock === 'cams' && cams.time !== time) ||
      cams.field !== field ||
      cams.frame?.field !== field ||
      cams.frame.time !== cams.time ||
      data?.validTime !== String(cams.time) ||
      data.weatherField !== field ||
      !map.isSourceLoaded(id)
    )
      return false
  }
  if (!forecastVisible) return !still || layers.clock !== 'forecast'
  if (!layers.frame) return !still && layers.clock !== 'forecast'
  if ((still || layers.clock === 'forecast') && layers.frame.time !== time) return false
  const expected = String(layers.frame.time)
  if (fields.scalar !== 'none' && fields.opacity > 0) {
    const data = map.getSource<CanvasSource>('weather-studio-field')?.getCanvas()?.dataset
    if (data?.validTime !== expected || (data.weatherField && data.weatherField !== fields.scalar)) return false
  }
  const annotations =
    fields.isobars ||
    fields.centers ||
    (fields.extremes && fields.scalar !== 'none') ||
    (fields.scalar === 'ivt' && fields.rivers) ||
    fields.wind === 'arrows' ||
    fields.wind === 'barbs'
  return (
    (fields.wind !== 'particles' || overlayTime(map, 'wind') === expected) &&
    (!annotations || overlayTime(map, 'annotations') === expected)
  )
}

export function frameMatches(scene: Scene, index: number, time: number) {
  const { replay, map, mode, volumeTime, stormCanvasRef } = scene
  if (
    !replay ||
    replay.playing ||
    replay.layers.busy ||
    replay.layers.index !== index ||
    replay.layers.shownTime !== displayedTime(replay, time) ||
    replay.layers.time !== time
  )
    return false
  const { layers, state } = replay
  if (layers.clock === 'volume' && radarIssue(replay)) return false
  if (layers.clock === 'forecast' && state.request.model === 'hrdps_replay') {
    if (layers.run?.model !== 'hrdps_replay' || layers.run.times[index] !== time) return false
    const profile = layers.run.atmosphere?.(index)
    if (!profile || profile.time !== time) return false
    if (
      mode === 'storm' &&
      (layers.volume?.atmosphere?.time !== time || layers.volume.atmosphere.issuedAt !== profile.issuedAt)
    )
      return false
    if (mode === 'map' && layers.frame?.level !== state.level) return false
  }
  // Independent overlays are excluded from archive exports. Enforce this
  // again after each seek, including while metadata or a handoff is pending.
  if (mode === 'map') {
    if (state.cams && (!layers.bcReplay || layers.clock !== 'cams')) return false
    return !!map && !state.modelledSmoke && !Object.values(state.imagery).some(Boolean) && mapMatches(map, replay, true)
  }
  const data = stormCanvasRef.current?.dataset
  return (
    !!volumeTime && Date.parse(volumeTime) === time && data?.volumeTime === volumeTime && data.volumeSettled === '1'
  )
}

// MapLibre can still be uploading a changed canvas or indexing GeoJSON after
// React has committed a timeline tick. Require a fresh idle event and verify
// the same source markers again before touching the drawing buffer.
export function waitForFrame(read: () => Scene, index: number, time: number, signal: AbortSignal) {
  return waitForDraw(
    read,
    (scene) => frameMatches(scene, index, time),
    signal,
    'idle',
    'Could not verify ' + new Date(time).toISOString() + '. Check the visible layers and replay coverage.',
  )
}

export function waitForDraw(
  read: () => Scene,
  ready: (scene: Scene, rendered: boolean) => boolean,
  signal: AbortSignal,
  event: 'idle' | 'render',
  message: string,
) {
  return new Promise<Scene>((resolve, reject) => {
    signal.throwIfAborted()
    const map = read().map
    let raf = 0
    const timer = setTimeout(() => fail(new Error(message)), event === 'idle' ? 30000 : 10000)
    function cleanup() {
      clearTimeout(timer)
      cancelAnimationFrame(raf)
      map?.off(event, idle)
      signal.removeEventListener('abort', cancel)
    }
    function fail(error: unknown) {
      cleanup()
      reject(error)
    }
    function cancel() {
      fail(signal.reason)
    }
    function idle() {
      check(true)
    }
    function check(rendered = false) {
      try {
        signal.throwIfAborted()
        const scene = read()
        if (!ready(scene, rendered)) raf = requestAnimationFrame(() => check())
        else if (map && !rendered) {
          map.once(event, idle)
          map.triggerRepaint()
        } else {
          cleanup()
          resolve(scene)
        }
      } catch (error) {
        fail(error)
      }
    }
    signal.addEventListener('abort', cancel, { once: true })
    raf = requestAnimationFrame(() => check())
  })
}
