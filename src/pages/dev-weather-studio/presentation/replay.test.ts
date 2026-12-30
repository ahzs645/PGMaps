import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import JSZip from 'jszip'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CAMS_FIELDS } from '../air/cams'
import { sceneCredits } from '../credits'
import { legend } from '../fields/scales'
import { forecastDisplay } from '../forecast/display'
import { decodeInterior } from '../forecast/interior'
import { buildRun, type ForecastSlice } from '../forecast/run'
import { FORECAST_FIELDS, WIND_LEVELS } from '../forecast/types'
import { gefsTime } from '../hazards/gefs'
import { setHazardStamp, sourceId } from '../hazards/layers'
import { miltonAxes, TROPICAL_REPLAY_TIMES } from '../hazards/milton'
import { tropicalBulletin } from '../hazards/tropicalArchive'
import { IMAGERY_LAYERS } from '../imagery/catalogue'
import { decodeCloudReplay, MILTON_CLOUD_TIME } from '../imagery/cloudReplay'
import { NO_FRAME } from '../imagery/frames'
import milton from '../imagery/milton-clouds.json'
import pacific from '../imagery/pacific-clouds.json'
import radar from '../radar-volume/el-reno.json'
import fraser from '../radar-volume/fraser.json'
import tampa from '../radar-volume/milton-radar.json'
import { pairedScan } from '../radar-volume/pair'
import { decodeMiltonRadar } from '../radar-volume/replay'
import type { RadarVolume } from '../radar-volume/types'
import { decodeUpperWind } from '../radar-volume/upperWind'
import { humidityVolume } from '../storm/humidity'
import { withSurfaceFlow } from '../storm/surfaceFlow'
import { activeClock, preset, type Scene as Preset } from '../studio'
import { HOUR } from '../time'
import { drawCaptions } from './captions'
import { captureKey, frameAvailable, prepareCapture } from './capture'
import {
  archiveScene,
  frameMatches,
  mapCaptureIssue,
  replayIssue,
  replayPlan,
  waitForFrame,
  webmAvailable,
} from './replayPlan'
import { pack, zipWriter } from './replayZip'
import { renderReplay } from './replayFrames'
import { webmWriter } from './replayWebm'
import type { Scene, ReplayControls } from './types'

vi.mock('./replayWebm', () => ({ webmWriter: vi.fn() }))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const times = [Date.UTC(2013, 4, 31, 23), Date.UTC(2013, 4, 31, 23, 5), Date.UTC(2013, 4, 31, 23, 10)]

function forecast(hours: readonly number[]) {
  const zero = Float32Array.of(0)
  const winds = Object.fromEntries(WIND_LEVELS.map((level) => [level, { u: zero, v: zero }])) as ForecastSlice['winds']
  const grid = { width: 1, height: 1, west: 0, south: 0, east: 1, north: 1 }
  return buildRun(
    { model: 'replay', grid, stepHours: 3, attribution: '', sourceUrl: '' },
    hours.map((time) => ({
      time,
      winds,
      fields: Object.fromEntries(FORECAST_FIELDS.map((key) => [key, Float32Array.of(0)])) as ForecastSlice['fields'],
      cloudLayers: { low: zero, mid: zero, high: zero },
    })),
  )
}

function sample(id: Preset = 'storm') {
  const state = preset(id)
  const layers = {
    clock: activeClock(state),
    index: 1,
    time: times[1],
    times,
    shownTime: times[1],
    images: [],
    cloudCase: id === 'clouds' ? 'pacific-tops' : null,
    bcReplay: id === 'smoke-replay',
    run: forecast(times),
    mapFields: true,
    frame: { time: times[1] },
    volume: { site: state.radar.site, time: new Date(times[1]).toISOString() },
    marine: {},
    cams: { field: 'pm25' },
  } as unknown as ReplayControls['layers']
  const replay: ReplayControls = { scene: id, layers, state, playing: false, seek: vi.fn(), setPlaying: vi.fn() }
  const surface = {
    isConnected: true,
    width: 640,
    height: 360,
    clientWidth: 640,
    clientHeight: 360,
    dataset: { volumeSettled: '1', volumeTime: layers.volume!.time },
  }
  const scene: Scene = {
    mode: state.view,
    replay,
    map: null,
    stormCanvasRef: { current: surface as unknown as HTMLCanvasElement },
    title: 'Weather',
    timeLabel: '23 UTC',
    volumeTime: surface.dataset.volumeTime,
    attribution: 'NOAA',
    presenting: false,
    onPresent: vi.fn(),
    headline: '',
    placement: 'upper',
    clock: 'both',
    preset: 'screen',
    marked: false,
  }
  return { scene, replay, layers, surface, state }
}

function advisory() {
  const sampleScene = sample('hurricane')
  const { scene, layers, surface, state } = sampleScene
  state.hazards = ['hurricanes']
  layers.mapFields = false
  layers.frame = null
  layers.times = TROPICAL_REPLAY_TIMES
  const hurricane = {}
  const sources = new Map<string, object>([[sourceId('hurricanes'), hurricane]])
  const pixel = { x: 100, y: 80 }
  const map = {
    loaded: () => true,
    isMoving: () => false,
    getCanvas: () => surface,
    getLayer: () => true,
    getSource: (id: string) => sources.get(id),
    isSourceLoaded: vi.fn(() => true),
    project: () => pixel,
    queryRenderedFeatures: vi.fn(() => [{ properties: { label: 'Milton · 125 kt' } }]),
  }
  scene.map = map as unknown as Scene['map']
  const select = (index: number) => {
    const time = TROPICAL_REPLAY_TIMES[index]
    layers.index = index
    layers.shownTime = layers.time = time
    layers.hazards = { statuses: { hurricanes: { asOf: time, count: 1 } } } as unknown as typeof layers.hazards
    setHazardStamp(hurricane, { asOf: time, motionEstimate: false })
    return time
  }
  const time = select(2)
  return { ...sampleScene, map, select, time, pixel, hurricane, sources }
}

describe('local replay sequences', () => {
  it.each(['precipitation', 'rain', 'snow'] as const)(
    'rejects an incomplete first %s total before moving the clock, even from a complete last frame',
    async (scalar) => {
      const { scene, state, replay, layers, surface } = sample('cyclone')
      const run = forecast(Array.from({ length: 24 }, (_, i) => times[0] + i * 3 * HOUR))
      layers.times = run.times
      layers.run = run
      layers.index = 23
      layers.time = layers.shownTime = run.times[23]
      state.fields = { ...state.fields, scalar, wind: 'off', isobars: false, centers: false }
      state.accumulation = 72
      layers.frame = run.frame(23, state.level, state.accumulation)
      layers.visibleFields = forecastDisplay(run, layers.frame, state.fields).fields
      expect(layers.visibleFields.scalar).toBe(scalar)
      scene.map = { getCanvas: () => surface } as unknown as Scene['map']
      expect(replayIssue(replay)).toMatch(/first replay frame.*72 h.*3 h/)
      await expect(
        renderReplay(
          () => scene,
          () => null,
          replayPlan(24, 1, surface.width, surface.height)!,
          new AbortController().signal,
          vi.fn(),
        ),
      ).rejects.toThrow(/first replay frame.*72 h/)
      expect(replay.seek).not.toHaveBeenCalled()
      expect(replay.setPlaying).not.toHaveBeenCalled()
      state.fields.wind = 'particles'
      expect(replayIssue(replay)).toMatch(/72 h/)
      state.fields.opacity = 0
      expect(replayIssue(replay)).toBeNull()
      state.fields.extremes = true
      expect(replayIssue(replay)).toMatch(/72 h/)
      state.accumulation = 3
      expect(
        replayIssue(
          replay,
          run.times.map((_, index) => index),
        ),
      ).toBeNull()
    },
  )

  it('distinguishes a dry frame from a coverage gap and checks only the requested ZIP indexes', () => {
    const { state, replay, layers } = sample('jet')
    state.fields = { ...state.fields, scalar: 'rain', wind: 'off' }
    layers.run!.frame(1, state.level).fields.rain[0] = NaN
    expect(replayIssue(replay, [0, 1, 2])).toMatch(/frame 2.*3 h/)
    expect(replayIssue(replay, [0, 2])).toBeNull()
    state.fields.scalar = 'temperature'
    expect(replayIssue(replay, [0, 1, 2])).toBeNull()
  })

  it('requires matching model coverage for visible overlays on the independent CAMS clock', () => {
    const { state, replay, layers } = sample('smoke-replay')
    layers.times = [times[0] - HOUR, ...times]
    expect(replayIssue(replay)).toMatch(/no matching forecast/)
    layers.run = null
    layers.forecast = { run: null, loading: true, error: undefined }
    expect(replayIssue(replay)).toMatch(/Wait for the forecast/)
    state.fields = { ...state.fields, scalar: 'rain', wind: 'off', opacity: 0 }
    expect(replayIssue(replay)).toBeNull()
  })

  it('holds the previous CAMS frame during a same-hour variable switch and checks the actual raster', () => {
    const { state, layers, scene, replay } = sample('smoke')
    state.air = false
    layers.mapFields = false
    const data = { weatherField: 'pm25', validTime: String(times[1]) }
    let loaded = true
    scene.map = {
      isSourceLoaded: () => loaded,
      getSource: (id: string) =>
        id === 'weather-studio-cams-pm25' ? { getCanvas: () => ({ dataset: data }) } : undefined,
      isMoving: () => false,
      loaded: () => true,
    } as unknown as Scene['map']
    const select = (field: typeof state.camsField) => {
      layers.cams = {
        field,
        frame: { field, time: times[1] },
        time: times[1],
        status: { state: 'ready' },
      } as typeof layers.cams
    }
    select('pm25')
    expect(frameAvailable(scene)).toBe(true)
    for (const field of ['dust', 'aod'] as const) {
      const previous = captureKey(scene)
      state.camsField = field
      expect(frameAvailable(scene)).toBe(false)
      select(field)
      expect(captureKey(scene)).not.toBe(previous)
      expect(frameAvailable(scene)).toBe(false)
      data.weatherField = field
      loaded = false
      expect(frameAvailable(scene)).toBe(false)
      loaded = true
      expect(frameAvailable(scene)).toBe(true)
      expect(frameMatches(scene, 1, times[1])).toBe(false)
    }
    layers.clock = 'latest'
    layers.cams = {
      ...layers.cams,
      frame: null,
      time: null,
      available: ['pm25'],
      status: { ...layers.cams.status, state: 'loading' },
    }
    scene.map = { getSource: () => undefined } as unknown as Scene['map']
    expect(frameAvailable(scene)).toBe(false)
    layers.cams.status.state = 'error'
    expect(frameAvailable(scene)).toBe(false)
    expect(mapCaptureIssue(replay)).toMatch(/CAMS is unavailable/)
    layers.cams.status.state = 'empty'
    expect(frameAvailable(scene)).toBe(false)
    layers.cams = { ...layers.cams, available: ['aod'] }
    expect(frameAvailable(scene)).toBe(true)
    state.cams = 0
    layers.cams.status.state = 'error'
    expect(mapCaptureIssue(replay)).toBe('')
    expect(frameAvailable(scene)).toBe(true)
  })

  it('allows only the PM2.5 raster and data on the BC replay clock', () => {
    const { layers, scene, replay } = sample('smoke-replay')
    layers.mapFields = false
    const data = { weatherField: 'dust', validTime: String(times[1]) }
    scene.map = {
      getSource: () => ({ getCanvas: () => ({ dataset: data }) }),
      isSourceLoaded: () => true,
      isMoving: () => false,
      loaded: () => true,
    } as unknown as Scene['map']
    layers.cams = {
      field: 'pm25',
      frame: { field: 'pm25', time: times[1] },
      time: times[1],
      status: { state: 'ready' },
    } as typeof layers.cams
    expect(replayIssue(replay)).toBeNull()
    expect(frameMatches(scene, 1, times[1])).toBe(false)
    data.weatherField = 'pm25'
    expect(frameMatches(scene, 1, times[1])).toBe(true)
    layers.cams = { ...layers.cams, field: 'dust' }
    expect(replayIssue(replay)).toBeTruthy()
    expect(frameMatches(scene, 1, times[1])).toBe(false)
  })

  it('preserves CAMS units, column attribution and fractional legend labels', () => {
    const { scene } = sample('smoke')
    const ctx = Object.assign(stubEncoder(vi.fn()), { createLinearGradient: () => ({ addColorStop: vi.fn() }) })
    const paint = (field: 'dust' | 'aod') => {
      ctx.fillText.mockClear()
      const { title, units } = CAMS_FIELDS[field]
      scene.legend = legend(title, units, [0, 0.01, 0.025, 0.5, 1], Array(5).fill('#ffffff'))
      drawCaptions(ctx as unknown as CanvasRenderingContext2D, scene, 620, 380, true)
      return ctx.fillText.mock.calls.map(([text]) => text)
    }
    scene.attribution = 'Copernicus CAMS · Whole column · CC BY 4.0'
    const aod = paint('aod')
    expect(aod).toContain(scene.attribution)
    expect(aod).toContain('CAMS aerosol optical depth · unitless')
    expect(aod).toContain('0.025')
    expect(aod.join(' ')).not.toMatch(/µg|PM2.5/)
    expect(paint('dust')).toContain('CAMS dust · µg/m³')
  })

  it('waits for visible IVT outlines but ignores unavailable wind and transparent rasters', () => {
    const { scene, state, layers } = sample('cyclone')
    state.fields = { ...state.fields, scalar: 'ivt', rivers: true, opacity: 0, isobars: false, centers: false }
    layers.visibleFields = { ...state.fields, wind: 'off' }
    const canvas = { dataset: { validTime: String(times[0]) } }
    const querySelector = vi.fn(() => canvas)
    scene.map = { getCanvasContainer: () => ({ querySelector }) } as unknown as Scene['map']
    expect(frameAvailable(scene)).toBe(false)
    canvas.dataset.validTime = String(times[1])
    expect(frameAvailable(scene)).toBe(true)
    expect(querySelector).toHaveBeenCalledWith('canvas[data-weather-overlay="annotations"]')
    expect(querySelector).not.toHaveBeenCalledWith('canvas[data-weather-overlay="wind"]')
  })

  it('does not wait for suspended rasters when opacity is zero', () => {
    const { scene, layers, state } = sample('cyclone')
    state.fields = { ...state.fields, opacity: 0, wind: 'off', isobars: false, centers: false, extremes: false }
    state.cams = 0
    state.imagery = { goes: 0 }
    layers.busy = true
    layers.images = IMAGERY_LAYERS.filter((item) => item.id === 'goes')
    layers.primary = layers.images[0]
    layers.frame = null
    scene.map = {} as Scene['map']
    for (const clock of ['forecast', 'cams', 'goes'] as const) {
      layers.clock = clock
      expect(frameAvailable(scene)).toBe(true)
    }
    state.fields = { ...state.fields, wind: 'particles' }
    layers.clock = 'forecast'
    expect(frameAvailable(scene)).toBe(false)
  })

  it('blocks absent or incomplete imagery even when MapLibre has finished a partial set of tiles', async () => {
    const { scene, layers, state, replay } = sample('cyclone')
    layers.mapFields = false
    state.imagery = { goes: 1 }
    // Archive eligibility also checks enabled layers before metadata arrives.
    expect(replayIssue(replay)).toMatch(/live overlays/)
    layers.images = IMAGERY_LAYERS.filter((item) => item.id === 'goes')
    layers.clock = 'goes'
    layers.primary = layers.images[0]
    scene.map = {
      getLayer: () => ({ type: 'raster', source: 'partial' }),
      getPaintProperty: () => 1,
      isSourceLoaded: () => true,
      off: vi.fn(),
    } as unknown as Scene['map']
    layers.imagery = {}
    expect(frameAvailable(scene)).toBe(false)
    for (const status of ['loading', 'unavailable', 'error', 'ready'] as const) {
      layers.imagery.goes = { ...NO_FRAME, state: status, time: status === 'ready' ? null : times[1], message: '' }
      expect(frameAvailable(scene)).toBe(false)
      expect(frameMatches(scene, 1, times[1])).toBe(false)
    }
    stubEncoder(vi.fn())
    await expect(prepareCapture(() => scene, new AbortController().signal, true)).rejects.toThrow(/no complete frame/)
    state.imagery.goes = 0
    expect(frameAvailable(scene)).toBe(true)
    expect(mapCaptureIssue(replay)).toBe('')
  })

  it('labels a held frame at its own time on live output but never saves it as the requested still or archive', async () => {
    const { scene, layers, state, replay } = sample('cyclone')
    layers.mapFields = false
    state.imagery = { goes: 1 }
    layers.images = IMAGERY_LAYERS.filter((item) => item.id === 'goes')
    layers.primary = layers.images[0]
    layers.clock = 'goes'
    layers.imagery = {
      goes: {
        ...NO_FRAME,
        state: 'error',
        time: times[1],
        shown: { time: times[0], run: null },
        message: 'Tile failure',
      },
    }
    scene.map = {
      getLayer: () => ({ type: 'raster', source: 'held' }),
      getContainer: () => ({ querySelector: () => null }),
      getPaintProperty: () => 1,
      isSourceLoaded: () => true,
      off: vi.fn(),
    } as unknown as Scene['map']
    expect(frameAvailable(scene)).toBe(false)
    layers.shownTime = times[0]
    expect(frameAvailable(scene)).toBe(true)
    expect(mapCaptureIssue(replay)).toMatch(/held frame/)
    const ctx = stubEncoder(vi.fn())
    drawCaptions(ctx as unknown as CanvasRenderingContext2D, scene, 900, 500, true)
    expect(ctx.fillText.mock.calls.some(([line]) => /Held .*2013-05-31 23:00Z/.test(line))).toBe(true)
    await expect(prepareCapture(() => scene, new AbortController().signal, true)).rejects.toThrow(/held frame/)
    // The old model run may even have the same nominal valid time.
    layers.time = times[0]
    expect(frameMatches(scene, 1, times[0])).toBe(false)
  })

  it('holds station and station archive frames until both sources have finished loading', () => {
    const { scene, layers, state, replay } = sample('cyclone')
    layers.mapFields = false
    state.air = true
    state.airArchive = 'FEM'
    layers.air = { status: { count: 4 } } as typeof layers.air
    layers.airArchive = { sites: [{}] } as unknown as typeof layers.airArchive
    const ready = new Set<string>()
    scene.map = { getSource: () => ({}), isSourceLoaded: (id: string) => ready.has(id) } as unknown as Scene['map']
    ready.add('weather-studio-air')
    expect(frameAvailable(scene)).toBe(false)
    ready.add('weather-studio-air-archive')
    expect(frameAvailable(scene)).toBe(true)
    state.air = false
    expect(replayIssue(replay)).toMatch(/station archives/)
    state.airArchive = null
    state.modelledSmoke = true
    layers.modelledSmoke = { source: state.smokeSource, status: { state: 'ready' } } as typeof layers.modelledSmoke
    expect(replayIssue(replay)).toMatch(/archived smoke/)
    expect(frameAvailable(scene)).toBe(false)
    ready.add('weather-studio-modelled-smoke')
    expect(frameAvailable(scene)).toBe(true)
  })

  it('requires the selected smoke archive on a map, even if the basemap finished drawing first', async () => {
    const { scene, layers, state, replay } = sample('cyclone')
    layers.mapFields = false
    state.modelledSmoke = true
    state.smokeSource = 'visible-1'
    const source = vi.fn<() => object | undefined>(() => undefined)
    scene.map = { getSource: source, isSourceLoaded: () => true, off: vi.fn() } as unknown as Scene['map']
    const archive = (status: 'loading' | 'error' | 'ready') => {
      layers.modelledSmoke = {
        source: state.smokeSource,
        status: { state: status, label: 'NOAA HMS visible smoke archive' },
      } as typeof layers.modelledSmoke
    }
    archive('loading')
    expect(frameAvailable(scene)).toBe(false)
    expect(mapCaptureIssue(replay)).toMatch(/Wait for NOAA HMS/)
    archive('error')
    expect(frameAvailable(scene)).toBe(false)
    stubEncoder(vi.fn())
    await expect(prepareCapture(() => scene, new AbortController().signal, true)).rejects.toThrow(/Retry or hide/)
    archive('ready')
    expect(frameAvailable(scene)).toBe(false)
    source.mockReturnValue({})
    expect(frameAvailable(scene)).toBe(true)
    expect(frameMatches(scene, 1, times[1])).toBe(false)
    const previous = captureKey(scene)
    state.smokeSource = 'visible-2'
    expect(frameAvailable(scene)).toBe(false)
    archive('ready')
    expect(captureKey(scene)).not.toBe(previous)
    expect(frameAvailable(scene)).toBe(true)
    archive('error')
    state.modelledSmoke = false
    expect(mapCaptureIssue(replay)).toBe('')
    expect(frameAvailable(scene)).toBe(true)
  })

  it.each([
    ['visible', 'HMS · Visible smoke density', ['Light', 'Medium', 'Heavy']],
    ['native', 'RAQDPS PM2.5 · lower limits in µg/m³', [1, 10, 20, 30, 40, 50, 60, 70, 80, 90, '100+']],
    ['modelled', 'Smoke PM2.5 at 1 m · contours in µg/m³', [5, 10, 25, 35, 50, 75, 100, 200, 300, 500]],
  ] as const)('paints discrete %s bands on their own, preserving other map keys', (product, key, limits) => {
    const { scene, layers, state } = sample('cyclone')
    state.modelledSmoke = true
    state.smokeSource = product === 'visible' ? 'visible-1' : product
    const bands = limits.map((label, i) => ({ color: 'rgb(' + i + ',80,90)', label }))
    layers.modelledSmoke = { product, bands, status: { state: 'ready' } } as typeof layers.modelledSmoke
    const ctx = Object.assign(stubEncoder(vi.fn()), { fillStyle: '' })
    const swatches: string[] = []
    ctx.fillRect.mockImplementation(() => swatches.push(ctx.fillStyle))
    const draw = (exporting: boolean) =>
      drawCaptions(ctx as unknown as CanvasRenderingContext2D, scene, 320, 360, exporting)
    draw(true)
    expect(ctx.fillText.mock.calls.map(([label]) => label).slice(-bands.length - 1)).toEqual([
      key,
      ...limits.map(String),
    ])
    expect(swatches.slice(-bands.length)).toEqual(bands.map(({ color }) => color))
    draw(false)
    scene.placement = 'lower'
    scene.providerLegend = { naturalWidth: 260, naturalHeight: 70 } as HTMLImageElement
    draw(true)
    expect(ctx.drawImage).toHaveBeenCalledOnce()
    scene.providerLegend = undefined
    state.cams = 0.8
    draw(true)
    expect(ctx.fillText.mock.calls.filter(([label]) => label === key)).toHaveLength(2)
  })

  it('reserves another render when a secondary image swaps without moving the master clock', async () => {
    const { scene, layers, state } = sample('cyclone')
    layers.mapFields = false
    state.imagery = { goes: 1 }
    layers.images = IMAGERY_LAYERS.filter((item) => item.id === 'goes')
    const held = {
      ...NO_FRAME,
      state: 'loading' as const,
      time: times[1],
      shown: { time: times[0], run: null },
      message: '',
    }
    layers.imagery = { goes: held }
    let render: () => void
    let next: () => void
    let swapped = false
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      next = cb
      return 1
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const map = {
      getLayer: (key: string) => ({ source: key, type: 'raster' }),
      getPaintProperty: (key: string) => Number(key.endsWith('-handoff') === swapped),
      isSourceLoaded: (key: string) => key.endsWith('-handoff') === swapped,
      once: vi.fn((_key: string, cb: () => void) => {
        render = cb
      }),
      off: vi.fn(),
      triggerRepaint: vi.fn(),
    }
    scene.map = map as unknown as Scene['map']
    const task = prepareCapture(() => scene, new AbortController().signal)
    next!()
    expect(map.once).toHaveBeenCalledTimes(1)
    swapped = true
    layers.imagery.goes = { ...held, state: 'ready', shown: undefined }
    render!()
    next!()
    expect(map.once).toHaveBeenCalledTimes(2)
    render!()
    expect(await task).toBe(scene)
    layers.imagery.goes = held
    const still = prepareCapture(() => scene, new AbortController().signal, true)
    next!()
    expect(map.once).toHaveBeenCalledTimes(2)
    layers.imagery.goes = { ...held, state: 'ready', shown: undefined }
    next!()
    expect(map.once).toHaveBeenCalledTimes(3)
    render!()
    expect(await still).toBe(scene)
    layers.imagery.goes = { ...held, shown: undefined }
    expect(frameAvailable(scene)).toBe(false)
  })
  it('holds map radar until the current sweep and core features are ready', () => {
    const { scene, layers } = sample('storm')
    scene.mode = 'map'
    layers.mapFields = false
    layers.velocity = true
    const sweep = new Date(times[1] + 15000).toISOString()
    layers.volume = { ...layers.volume!, velocity: { time: sweep } } as typeof layers.volume
    const dataset = { validTime: layers.volume!.time, product: 'velocity', sweepTime: '' }
    let loaded = false
    scene.map = {
      getSource: () => ({ getCanvas: () => ({ dataset }) }),
      isSourceLoaded: () => loaded,
    } as unknown as Scene['map']
    expect(frameAvailable(scene)).toBe(false)
    dataset.sweepTime = sweep
    expect(frameAvailable(scene)).toBe(false)
    loaded = true
    expect(frameAvailable(scene)).toBe(false)
    layers.shownTime = Date.parse(sweep)
    expect(frameAvailable(scene)).toBe(true)
    dataset.validTime = new Date(times[0]).toISOString()
    expect(frameAvailable(scene)).toBe(false)
  })
  it.each(['render', 'idle'])(
    'waits for current Milton features and a new %s when scrubbing during capture',
    async (event) => {
      const { scene, select, map: base } = advisory()
      let label = '+24 h'
      let loaded = true
      let render: () => void
      let next: () => void
      vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
        next = cb
        return 1
      })
      vi.stubGlobal('cancelAnimationFrame', vi.fn())
      const map = {
        ...base,
        isSourceLoaded: () => loaded,
        queryRenderedFeatures: () => [{ properties: { label } }],
        once: vi.fn((_key: string, cb: () => void) => {
          render = cb
        }),
        off: vi.fn(),
        triggerRepaint: vi.fn(),
      }
      scene.map = map as unknown as Scene['map']
      const task = prepareCapture(() => scene, new AbortController().signal, event === 'idle')
      next!()
      expect(map.once).not.toHaveBeenCalled()
      label = 'Milton · 125 kt'
      loaded = false
      next!()
      expect(map.once).not.toHaveBeenCalled()
      loaded = true
      next!()
      expect(map.once).toHaveBeenCalledTimes(1)
      expect(map.once.mock.calls[0][0]).toBe(event)
      select(3)
      label = 'Milton · 110 kt'
      render!()
      next!()
      expect(map.once).toHaveBeenCalledTimes(2)
      render!()
      expect(await task).toBe(scene)
    },
  )
  it('allows a verified offscreen advisory without weakening checks on the visible marker', () => {
    const { scene, time, pixel, hurricane, map } = advisory()
    map.queryRenderedFeatures.mockReturnValue([])
    expect(frameAvailable(scene)).toBe(false)
    pixel.x = -50
    expect(frameAvailable(scene)).toBe(true)
    expect(frameMatches(scene, 2, time)).toBe(true)
    expect(map.queryRenderedFeatures).toHaveBeenCalledOnce()
    map.isSourceLoaded.mockReturnValueOnce(false)
    expect(frameAvailable(scene)).toBe(false)
    setHazardStamp(hurricane, { asOf: TROPICAL_REPLAY_TIMES[1], motionEstimate: false })
    expect(frameAvailable(scene)).toBe(false)
  })

  it('checks the independent discussion stamp and rendered wave estimates on every Milton step', () => {
    const { scene, state, layers, sources, select, pixel } = advisory()
    state.hazards.push('tropical-axes')
    state.waveMotion = true
    pixel.y = -50
    const axes = {}
    sources.set(sourceId('tropical-axes'), axes)
    for (const index of TROPICAL_REPLAY_TIMES.keys()) {
      const time = select(index)
      const { records, asOf } = miltonAxes(time, true)
      const motionAvailable = records.some((record) => record.motionEstimate)
      layers.hazards.replay = { motionAvailable } as typeof layers.hazards.replay
      const statuses = layers.hazards.statuses
      statuses['tropical-axes'] = { asOf, count: records.length } as (typeof statuses)['tropical-axes']
      expect(frameMatches(scene, index, time)).toBe(false)
      setHazardStamp(axes, { asOf, motionEstimate: !motionAvailable })
      expect(frameAvailable(scene)).toBe(false)
      setHazardStamp(axes, { asOf, motionEstimate: motionAvailable })
      expect(frameMatches(scene, index, time)).toBe(true)
    }
  })

  it('requires matching convergence, raster and wind times for both captures and ZIP frames', () => {
    const { scene, layers, replay, state, map, sources, time } = advisory()
    const previous = TROPICAL_REPLAY_TIMES[1]
    const raster = { dataset: { weatherField: 'wind', validTime: String(time) } }
    const wind = { dataset: { validTime: String(time) } }
    const querySelector = vi.fn(() => wind)
    Object.assign(map, { getCanvasContainer: () => ({ querySelector }) })
    function ready(expected: boolean) {
      expect(frameAvailable(scene)).toBe(expected)
      expect(frameMatches(scene, 2, time)).toBe(expected)
    }
    ready(true)
    state.convergence = true
    layers.marine = { frame: null } as typeof layers.marine
    expect(replayIssue(replay)).toMatch(/convergence/)
    ready(false)
    layers.marine.frame = { time: previous } as typeof layers.marine.frame
    ready(false)
    layers.marine.frame = { time } as typeof layers.marine.frame
    ready(false)
    sources.set('weather-studio-field', { getCanvas: () => raster })
    ready(false)
    raster.dataset.weatherField = 'convergence'
    expect(replayIssue(replay)).toBeNull()
    ready(true)
    expect(querySelector).toHaveBeenCalledWith('canvas[data-weather-overlay="wind"]')
    wind.dataset.validTime = String(previous)
    ready(false)
    wind.dataset.validTime = String(time)
    raster.dataset.validTime = String(previous)
    ready(false)
    raster.dataset.validTime = String(time)
    layers.marine.frame = null
    ready(false)
  })

  it('limits frames and dimensions without enlarging the source', () => {
    expect(replayPlan(72, 1, 1920, 1080)).toMatchObject({ width: 960, height: 540 })
    expect(replayPlan(24, 6, 1080, 1920)).toEqual({ indexes: [0, 6, 12, 18], width: 720, height: 1280 })
    expect(replayPlan(5, 3, 412, 300)).toEqual({ indexes: [0, 3], width: 412, height: 300 })
    expect(replayPlan(5, 3, 413, 301, 'webm')).toEqual({ indexes: [0, 3], width: 412, height: 300 })
    expect(replayPlan(72, 1, 1081, 1920, 'webm')).toMatchObject({ width: 540, height: 960 })
    expect(replayPlan(2, 1, 1, 300, 'webm')).toBeNull()
    for (const [n, step, w] of [
      [73, 1, 1],
      [4, 4, 1],
      [2, 0, 1],
      [4, 1, Infinity],
      [2, 1, 0],
    ])
      expect(replayPlan(n, step, w, 640)).toBeNull()
  })

  it('accepts built-in presets and rejects mixed live sources and moving effects', () => {
    for (const name of ['cyclone', 'jet', 'hurricane', 'smoke-replay', 'storm', 'clouds'] as const)
      expect(replayIssue(sample(name).replay)).toBeNull()
    const { replay, state } = sample()
    state.storm = { ...state.storm, rotate: true }
    expect(replayIssue(replay)).toMatch(/auto-rotation/)
    const weather = sample('cyclone')
    weather.state.air = true
    expect(replayIssue(weather.replay)).toMatch(/live overlays/)
    weather.state.air = false
    weather.state.airArchive = 'FEM'
    expect(replayIssue(weather.replay)).toMatch(/station archives/)
    expect(replayIssue(sample('smoke').replay)).toBeTruthy()
  })

  it('waits for both the selected volume and the high quality draw at rest', () => {
    const { scene, replay, surface } = sample()
    expect(frameMatches(scene, 1, times[1])).toBe(true)
    surface.dataset.volumeSettled = '0'
    expect(frameMatches(scene, 1, times[1])).toBe(false)
    surface.dataset.volumeSettled = '1'
    surface.dataset.volumeTime = new Date(times[0]).toISOString()
    expect(frameMatches(scene, 1, times[1])).toBe(false)
    surface.dataset.volumeTime = scene.volumeTime!
    replay.playing = true
    expect(frameMatches(scene, 1, times[1])).toBe(false)
  })

  it('checks the raster and overlays again on MapLibre idle, and cleans up on cancellation', async () => {
    const { scene, state } = sample('cyclone')
    state.fields = { ...state.fields, scalar: 'wind', opacity: 1, wind: 'particles' }
    const raster = { dataset: { validTime: String(times[1]) } }
    const wind = { dataset: { validTime: String(times[0]) } }
    let idle: () => void
    let redraw: () => void
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => {
      redraw = fn
      return 1
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const map = {
      isMoving: () => false,
      loaded: () => true,
      getSource: () => ({ getCanvas: () => raster }),
      getCanvasContainer: () => ({ querySelector: () => wind }),
      once: vi.fn((_key: string, cb: () => void) => {
        idle = cb
      }),
      off: vi.fn(),
      triggerRepaint: vi.fn(),
    }
    scene.map = map as unknown as Scene['map']
    const controller = new AbortController()
    const wait = () => waitForFrame(() => scene, 1, times[1], controller.signal)
    const task = wait()
    redraw!()
    expect(map.once).not.toHaveBeenCalled()
    wind.dataset.validTime = String(times[1])
    redraw!()
    expect(map.once).toHaveBeenCalledOnce()
    raster.dataset.validTime = String(times[0])
    idle!()
    raster.dataset.validTime = String(times[1])
    redraw!()
    expect(map.once).toHaveBeenCalledTimes(2)
    idle!()
    expect(await task).toBe(scene)
    const pending = wait()
    redraw!()
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(map.off).toHaveBeenLastCalledWith('idle', idle!)
  })

  it('times out a mismatched frame without capturing the previous scan', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', vi.fn())
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const { scene } = sample()
    const result = expect(waitForFrame(() => scene, 0, times[0], new AbortController().signal)).rejects.toThrow(
      'Could not verify',
    )
    await vi.advanceTimersByTimeAsync(30000)
    await result
  })

  it('stops the ZIP writer on cancellation', async () => {
    const controller = new AbortController()
    const zip = new JSZip().file('manifest.json', '{}')
    const result = pack(zip, controller.signal)
    controller.abort()
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
  })
})

function stubEncoder(encode: (cb: (png: unknown) => void) => void) {
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    scale: vi.fn(),
    translate: vi.fn(),
    drawImage: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    measureText: () => ({ width: 20 }),
  }
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => setTimeout(cb, 0))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx, toBlob: encode }) })
  return ctx
}

async function archivedFrames(scene: Scene, select: (index: number) => void) {
  const source = scene.replay!
  const plan = replayPlan(source.layers.times.length, 1, 640, 360)!
  const writer = await zipWriter(source, plan, new AbortController().signal)
  const canvas = { toBlob: (done: BlobCallback) => done(new Blob(['png'])) } as HTMLCanvasElement
  for (const index of plan.indexes) {
    select(index)
    await writer.add(canvas, index, scene)
  }
  const zip = await JSZip.loadAsync(await (await writer.finish()).arrayBuffer(), { checkCRC32: true })
  return JSON.parse(await zip.file('manifest.json')!.async('string')).frames
}

function selectVolume(
  { scene, layers, state, surface }: ReturnType<typeof sample>,
  index: number,
  volume: RadarVolume,
) {
  layers.mapFields = false
  layers.frame = null
  layers.index = index
  layers.time = layers.times[index]
  layers.shownTime = layers.velocity ? Date.parse(volume.velocity!.time) : layers.time
  layers.volume = volume
  layers.radar = { volume, loading: false, error: undefined }
  surface.dataset.volumeTime = scene.volumeTime = volume.time
  scene.attribution = sceneCredits(state, layers)
}

it('exports six MRMS composites selected from the Radar panel with their Canadian credit and no invented scan span', async () => {
  const item = sample('storm')
  const { scene, state, replay, layers } = item
  state.radar = preset('fraser').radar
  layers.times = state.radar.times.map(Date.parse)
  replay.seek = (index) =>
    selectVolume(item, index, {
      ...layers.volume!,
      time: state.radar.times[index],
      site: state.radar.site,
      datum: 'asl',
      sourceUrl: state.radar.source,
    })
  replay.seek(3)
  expect(archiveScene(replay)).toBe('fraser')
  const ctx = stubEncoder((done) => done(new Blob(['png'])))
  const file = await renderReplay(
    () => scene,
    () => null,
    replayPlan(layers.times.length, 1, 640, 360)!,
    new AbortController().signal,
    vi.fn(),
  )
  const zip = await JSZip.loadAsync(await file.arrayBuffer(), { checkCRC32: true })
  const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'))
  expect(manifest).toMatchObject({ scene: 'fraser', clock: 'volume', sourceFrames: 6 })
  expect(manifest.frames).toHaveLength(6)
  const note = 'Canadian radar data was provided courtesy of Environment Canada'
  for (const [i, time] of fraser.times.entries()) {
    expect(manifest.frames[i]).toMatchObject({
      radarSite: 'MRMS',
      validUTC: time,
      credits: expect.stringContaining(note),
    })
    expect(manifest.frames[i].sourcesUTC).toEqual({ radar: time })
  }
  expect(ctx.fillText.mock.calls.filter(([text]) => text.includes(note))).toHaveLength(6)
  expect(ctx.fillText.mock.calls[1][0]).toBe('2021-11-15 15:00:49 UTC')
  expect(layers.index).toBe(3)
  state.view = scene.mode = 'map'
  expect(replayIssue(replay)).toBeNull()
  layers.velocity = true
  expect(replayIssue(replay)).toMatch(/no velocity/)
  state.radar = { ...state.radar, kind: 'file' }
  expect(replayIssue(replay)).toMatch(/built-in/)
})

it('separates KTBW, GOES-16, wind and Doppler sweep clocks, omitting the cloud layer outside 3D', async () => {
  const item = sample('milton-radar')
  const { scene, state, replay, layers } = item
  const asset = (file: string) => new Response(Uint8Array.from(readFileSync(new URL(file, import.meta.url))))
  const scans = await decodeMiltonRadar(asset('../radar-volume/milton-radar.bin'))
  const grids = await withSurfaceFlow(
    'milton',
    decodeCloudReplay(asset('../imagery/milton-clouds.bin'), MILTON_CLOUD_TIME),
  )
  const path = new URL('../../../../public/weather-studio/milton-wind-profile.json.gz', import.meta.url)
  const upperWind = decodeUpperWind(JSON.parse(gunzipSync(readFileSync(path)).toString()), grids[0].surfaceFlow!)
  const paired = scans.map((scan, index) => {
    const grid = grids.find(({ time }) => time === tampa.frames[index].cloudTime)!
    return pairedScan(scan, { ...grid, upperWind }, tampa.antennaMetresASL)
  })
  layers.times = state.radar.times.map(Date.parse)
  selectVolume(item, 0, scans[0])
  expect(replayIssue(replay)).toMatch(/paired GOES/)
  expect(frameMatches(scene, 0, layers.times[0])).toBe(false)
  scene.stormCameraRef = {
    current: {
      getCamera: () => ({ yaw: 0, pitch: 30, zoom: 1, panX: 0, panY: 0, flight: [0.5, 0.5, 0.5] }),
      setCamera: vi.fn(),
    },
  }
  const entries = await archivedFrames(scene, (index) => {
    state.storm = { ...state.storm, cloudTops: index !== 2 }
    selectVolume(item, index, paired[index])
    expect(replayIssue(replay)).toBeNull()
    expect(frameMatches(scene, index, layers.times[index])).toBe(true)
  })
  const tops = paired[0].companion!
  expect(entries[0]).toMatchObject({
    radarSite: 'KTBW',
    radarSource: scans[0].sourceUrl,
    goesSite: 'GOES-16',
    goesSource: tops.sourceUrl,
  })
  expect(entries[0].sourcesUTC).toEqual({
    radar: scans[0].time,
    scanStart: scans[0].time,
    scanEnd: scans[0].endTime,
    goes: tops.time,
    goesScanStart: tops.startTime,
    goesScanEnd: tops.endTime,
    wind10m: '2024-10-09T19:00:00.000Z',
    upperWind: '2024-10-09T19:00:00.000Z',
    windRun: '2024-10-09T12:00:00.000Z',
    upperWindRun: '2024-10-09T12:00:00.000Z',
  })
  expect(entries[0].credits).toContain('GOES-16')
  expect(entries[2].credits).not.toContain('GOES-16')
  expect(entries[2].goesSource).toBeUndefined()
  expect(entries[2].sourcesUTC.goes).toBeUndefined()

  state.storm = { ...state.storm, cloudTops: true }
  state.view = scene.mode = 'map'
  layers.velocity = true
  const sweeps = await archivedFrames(scene, (index) => selectVolume(item, index, paired[index]))
  expect(sweeps[0].validUTC).toBe(scans[0].velocity!.time)
  expect(sweeps[0].sourcesUTC).toEqual({
    radar: scans[0].time,
    scanStart: scans[0].time,
    scanEnd: scans[0].endTime,
    velocity: scans[0].velocity!.time,
    velocityEnd: scans[0].velocity!.endTime,
  })
  const dataset = { product: 'velocity', validTime: scans[2].time, sweepTime: scans[2].velocity!.time }
  scene.map = {
    loaded: () => true,
    isMoving: () => false,
    isSourceLoaded: () => true,
    getSource: () => ({ getCanvas: () => ({ dataset }) }),
  } as unknown as Scene['map']
  expect(replayIssue(replay)).toBeNull()
  expect(frameMatches(scene, 2, layers.times[2])).toBe(true)
  layers.shownTime = layers.time
  expect(frameMatches(scene, 2, layers.times[2])).toBe(false)
  layers.shownTime = Date.parse(dataset.sweepTime)
  dataset.sweepTime = scans[1].velocity!.time
  expect(frameMatches(scene, 2, layers.times[2])).toBe(false)
})

it('uses the same HRDPS run for the 3D humidity profile and the selected map heights', async () => {
  const item = sample('interior')
  const { scene, state, replay, layers } = item
  const path = new URL('../../../../public/weather-studio/hrdps-interior.bin.gz', import.meta.url)
  const run = decodeInterior(gunzipSync(readFileSync(path)))
  expect(replayIssue(replay)).toMatch(/Wait for the HRDPS/)
  layers.run = run
  layers.times = run.times
  const entries = await archivedFrames(scene, (index) => {
    selectVolume(item, index, humidityVolume(run.atmosphere!(index)))
    expect(replayIssue(replay, [0, 1, 2])).toBeNull()
    expect(frameMatches(scene, index, run.times[index])).toBe(true)
  })
  const cycle = '2026-12-29T00:00:00.000Z'
  for (const [index, time] of run.times.entries()) {
    const forecast = new Date(time).toISOString()
    expect(entries[index].validUTC).toBe(forecast)
    expect(entries[index].sourcesUTC).toEqual({ forecast, forecastRun: cycle, wind10m: forecast, windRun: cycle })
    expect(entries[index].forecast).toMatchObject({ model: run.model, sourceUrl: run.sourceUrl })
    expect(entries[index].forecast.humidityLevelsHpa).toHaveLength(14)
    expect(entries[index].credits).toContain('HRDPS')
    expect(entries[index].credits).not.toContain('Illustrative')
  }
  layers.volume!.atmosphere = run.atmosphere!(1)
  expect(frameMatches(scene, 2, run.times[2])).toBe(false)
  state.view = scene.mode = 'map'
  layers.mapFields = true
  layers.volume = null
  const maps = await archivedFrames(scene, (index) => {
    layers.index = index
    layers.time = layers.shownTime = run.times[index]
    state.level = index === 0 ? 'surface' : 700
    layers.frame = run.frame(index, state.level)
    layers.visibleFields = forecastDisplay(run, layers.frame, state.fields).fields
    scene.attribution = sceneCredits(state, layers)
    expect(replayIssue(replay, [0, 1, 2])).toBeNull()
  })
  expect(maps[0].forecast).toMatchObject({ scalar: 'humidity', humidityLevel: '2 m', windLevel: '10 m' })
  expect(maps[2].forecast).toMatchObject({ scalar: 'humidity', humidityLevel: '700 hPa', windLevel: '700 hPa' })
  expect(maps[2].sourcesUTC).toEqual({ forecast: '2026-12-29T09:00:00.000Z', forecastRun: cycle })
  const canvas = { dataset: { weatherField: 'humidity', validTime: String(run.times[2]) } }
  scene.map = {
    loaded: () => true,
    isMoving: () => false,
    getSource: () => ({ getCanvas: () => canvas }),
    getCanvasContainer: () => ({ querySelector: () => canvas }),
  } as unknown as Scene['map']
  expect(frameMatches(scene, 2, run.times[2])).toBe(true)
  state.level = 500
  expect(frameMatches(scene, 2, run.times[2])).toBe(false)
  layers.times = [...run.times, run.times[2] + 3 * HOUR]
  expect(replayIssue(replay, [0, 3])).toMatch(/no matching HRDPS/)
})

it.each(['pacific', 'milton'] as const)(
  'stamps %s pressure-level winds only in flight, including with the 10 m overlay disabled',
  async (key) => {
    const { scene, layers, state } = sample('clouds')
    const cloud = key === 'pacific' ? pacific : milton
    if (key === 'milton') state.volumeSource = layers.clock = layers.cloudCase = 'milton-tops'
    const scans = cloud.frames.map(({ time, site, bounds }) => ({
      time,
      site,
      bounds: bounds as RadarVolume['bounds'],
    }))
    const surface = (await withSurfaceFlow(key, Promise.resolve(scans)))[0].surfaceFlow!
    const path = new URL('../../../../public/weather-studio/' + key + '-wind-profile.json.gz', import.meta.url)
    const upper = decodeUpperWind(JSON.parse(gunzipSync(readFileSync(path)).toString()), surface)
    const camera = {
      yaw: 0,
      pitch: 30,
      zoom: 1,
      panX: 0,
      panY: 0,
      flight: [0.5, 0.5, 0.5] as [number, number, number],
      flightMix: 0,
    }
    scene.stormCameraRef = { current: { getCamera: () => camera, setCamera: vi.fn() } }
    layers.times = cloud.frames.slice(0, 4).map(({ time }) => Date.parse(time))
    const frames = await archivedFrames(scene, (index) => {
      const scan = cloud.frames[index]
      layers.satellite = { grid: scan } as unknown as typeof layers.satellite
      layers.volume = {
        ...layers.volume!,
        time: scan.time,
        satellite: {} as NonNullable<RadarVolume['satellite']>,
        surfaceFlow: surface,
        upperWind: index < 3 ? upper : null,
      }
      camera.flightMix = index === 0 ? 0.5 : 1
      state.storm = { ...state.storm, wind: index === 2 }
    })
    // Both archives begin in orbit. The fourth Pacific frame simulates
    // a missing profile while the camera remains in flight.
    for (const index of key === 'pacific' ? [0, 3] : [0]) {
      expect(frames[index].sourcesUTC.upperWind).toBeUndefined()
      expect(frames[index].credits).not.toContain('Flight wind')
      expect(frames[index].windSources).toBeUndefined()
    }
    expect(frames[1].sourcesUTC).toMatchObject({
      upperWind: new Date(upper.time).toISOString(),
      upperWindRun: new Date(upper.issuedAt).toISOString(),
    })
    expect(frames[1].sourcesUTC.wind10m).toBeUndefined()
    expect(frames[1].sourcesUTC.windRun).toBeUndefined()
    expect(frames[1].windSources).toEqual({ upperWind: surface.sourceUrl })
    expect(frames[1].credits).toContain(upper.provider)
    expect(frames[1].credits).toContain(
      'Flight wind profile valid ' + (key === 'pacific' ? '2024-11-20 00:00 UTC' : '2024-10-09 19:00 UTC'),
    )
    expect(frames[1].credits).toContain(
      'Wind run ' + (key === 'pacific' ? '2024-11-19 00:00 UTC' : '2024-10-09 12:00 UTC'),
    )
    expect(frames[2].windSources).toEqual({ upperWind: surface.sourceUrl, wind10m: surface.sourceUrl })
    expect(frames[2].credits.match(/Wind run/g)).toHaveLength(1)
  },
)

it('uses the forecast run and accumulation interval actually drawn, never an inferred GEM issue', async () => {
  const { scene, state, layers } = sample('cyclone')
  const cycle = Date.UTC(2024, 10, 19)
  layers.times = [3, 6, 9].map((h) => cycle + h * HOUR)
  layers.run = forecast(layers.times)
  state.accumulation = 72
  const frames = await archivedFrames(scene, (index) => {
    layers.frame = layers.run!.frame(index, 'surface', 3)
    layers.visibleFields = { ...state.fields, scalar: index === 0 ? 'snow' : 'wind' }
  })
  expect(frames[0].sourcesUTC).toEqual({
    forecast: '2024-11-19T03:00:00.000Z',
    forecastRun: '2024-11-19T00:00:00.000Z',
    accumulationStart: '2024-11-19T00:00:00.000Z',
    accumulationEnd: '2024-11-19T03:00:00.000Z',
  })
  expect(frames[1].sourcesUTC.accumulationStart).toBeUndefined()
  const bc = sample('smoke-replay')
  const air = await archivedFrames(bc.scene, (index) => {
    bc.layers.cams = { time: times[index] } as typeof bc.layers.cams
    bc.layers.frame = bc.layers.run!.frame(index)
  })
  expect(air[0].sourcesUTC.forecastRun).toBeUndefined()
  expect(air[0].sourcesUTC.archiveHour).toBe('2026-12-29T19:00:00.000Z')
})

it('separates Milton advisory, cycle, valid times and the two nominal bulletin times', async () => {
  const { scene, state, layers, select } = advisory()
  scene.map = null
  state.hazards.push('tropical-axes')
  state.convergence = true
  state.waveMotion = true
  state.ensemble = true
  const frames = await archivedFrames(scene, (index) => {
    const time = select(index)
    layers.marine = { frame: { time } } as typeof layers.marine
    const { asOf, records } = miltonAxes(time, true)
    const motionAvailable = records.some((record) => record.motionEstimate)
    const atlantic = tropicalBulletin(time, 'AT')
    const pacific = tropicalBulletin(time, 'EP')
    layers.hazards.statuses['tropical-axes'] = {
      asOf,
      count: records.length,
    } as (typeof layers.hazards.statuses)['tropical-axes']
    layers.hazards.replay = {
      atlantic,
      pacific,
      motionAvailable,
      motionTime: motionAvailable && atlantic ? atlantic.analysis + 6 * HOUR : undefined,
      ensembleTime: gefsTime(time),
    } as typeof layers.hazards.replay
  })
  expect(frames[1].sourcesUTC).toMatchObject({
    nhc: '2024-10-09T00:00:00.000Z',
    nhcCycle: '2024-10-08T12:00:00.000Z',
    nhcAdvisory: '2024-10-08T15:00:00.000Z',
    atlanticAnalysis: '2024-10-08T12:00:00.000Z',
    atlanticDiscussion: '2024-10-08T18:05:00.000Z',
    eastPacificAnalysis: '2024-10-08T18:00:00.000Z',
    eastPacificDiscussion: '2024-10-08T22:05:00.000Z',
    tropicalDiscussion: '2024-10-08T22:05:00.000Z',
    convergence: '2024-10-09T00:00:00.000Z',
    convergenceRun: '2024-10-08T12:00:00.000Z',
    gefsRun: '2024-10-08T12:00:00.000Z',
  })
  expect(frames[0].sourcesUTC.gefs).toBe('2024-10-08T12:00:00.000Z')
  for (const frame of frames) {
    const valid = new Date(Date.parse(frame.sourcesUTC.atlanticAnalysis) + 6 * HOUR).toISOString()
    expect(frame.sourcesUTC.waveMotion).toBe(frame.waveMotionEstimate ? valid : undefined)
  }
})

it.each(['el-reno', 'pacific', 'milton'] as const)(
  'keeps the independent 10 m wind valid and run times in every %s ZIP entry',
  async (key) => {
    const cloud = key === 'pacific' ? pacific : key === 'milton' ? milton : null
    const { scene, replay, surface, layers, state } = sample(cloud ? 'clouds' : 'storm')
    state.storm = { ...state.storm, wind: true }
    if (key === 'milton') state.volumeSource = layers.clock = layers.cloudCase = 'milton-tops'
    const scans =
      cloud?.frames ?? radar.frames.map(({ time }) => ({ time, bounds: radar.grid.bounds, site: radar.site }))
    const series = await withSurfaceFlow(key, Promise.resolve(scans as Pick<RadarVolume, 'time' | 'bounds' | 'site'>[]))
    layers.times = series.map(({ time }) => Date.parse(time))
    replay.seek = (index) => {
      const { time, surfaceFlow } = series[index]
      layers.index = index
      layers.shownTime = layers.time = layers.times[index]
      surface.dataset.volumeTime = scene.volumeTime = layers.volume!.time = time
      layers.volume!.surfaceFlow = surfaceFlow
      if (!cloud) layers.volume!.endTime = radar.frames[index].endTime
      if (cloud) layers.satellite = { grid: cloud.frames[index] } as unknown as typeof layers.satellite
    }
    replay.seek(1)
    stubEncoder((done) => done(new Blob([surface.dataset.volumeTime])))
    const file = await renderReplay(
      () => scene,
      () => null,
      replayPlan(series.length, 1, surface.width, surface.height)!,
      new AbortController().signal,
      vi.fn(),
    )
    const zip = await JSZip.loadAsync(await file.arrayBuffer(), { checkCRC32: true })
    const { frames } = JSON.parse(await zip.file('manifest.json')!.async('string'))
    expect(frames).toHaveLength(series.length)
    for (const [i, { time }] of series.entries()) {
      expect(frames[i].validUTC).toBe(time)
      expect(frames[i].windSources).toEqual({ wind10m: series[i].surfaceFlow!.sourceUrl })
      const sources = frames[i].sourcesUTC
      if (cloud) {
        expect(sources).toEqual({
          goes: time,
          scanStart: cloud.frames[i].startTime,
          scanEnd: cloud.frames[i].endTime,
          wind10m: key === 'pacific' ? '2024-11-20T00:00:00.000Z' : '2024-10-09T19:00:00.000Z',
          windRun: key === 'pacific' ? '2024-11-19T00:00:00.000Z' : '2024-10-09T12:00:00.000Z',
        })
      } else {
        expect(sources).toEqual({
          radar: time,
          scanStart: time,
          scanEnd: radar.frames[i].endTime,
          wind10m: i < 4 ? '2013-05-31T23:00:00.000Z' : '2013-06-01T00:00:00.000Z',
        })
      }
    }
  },
)

it.each(['ok', 'cancel', 'over budget'])('restores the clock and playback on %s', async (outcome) => {
  const { scene, replay, surface, layers } = sample()
  const controller = new AbortController()
  const update = (i: number) => {
    layers.index = i
    layers.shownTime = layers.time = times[i]
    surface.dataset.volumeTime = scene.volumeTime = layers.volume!.time = new Date(times[i]).toISOString()
  }
  replay.playing = true
  replay.setPlaying = vi.fn((playing) => {
    replay.playing = playing
  })
  replay.seek = vi.fn(update)
  surface.width = surface.clientWidth = 3840
  surface.height = surface.clientHeight = 2160
  const encode = (cb: (png: unknown) => void) => {
    if (outcome === 'cancel') {
      // The browser encoder can stall indefinitely in a background tab.
      queueMicrotask(() => controller.abort())
      return
    }
    cb(outcome === 'over budget' ? { size: 65 * 1024 * 1024 } : new Blob([surface.dataset.volumeTime]))
  }
  const ctx = stubEncoder(encode)
  const task = renderReplay(
    () => scene,
    () => null,
    replayPlan(3, 2, surface.width, surface.height)!,
    controller.signal,
    vi.fn(),
  )
  if (outcome === 'ok') {
    const file = await task
    const zip = await JSZip.loadAsync(await file.arrayBuffer(), { checkCRC32: true })
    const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'))
    expect(manifest).toMatchObject({ width: 1280, height: 720, intervalSteps: 2, sourceFrames: 3 })
    expect(ctx.scale).toHaveBeenNthCalledWith(1, 1 / 3, 1 / 3)
    expect(ctx.scale).toHaveBeenNthCalledWith(2, 1, 1)
    expect(manifest.frames).toHaveLength(2)
    for (const [i, index] of [0, 2].entries()) {
      const validUTC = new Date(times[index]).toISOString()
      const frame = manifest.frames[i]
      expect(frame).toMatchObject({ sourceIndex: index, validUTC, credits: 'NOAA', sourcesUTC: { radar: validUTC } })
      expect(await zip.file(frame.name)!.async('string')).toBe(validUTC)
    }
    expect(ctx.fillText.mock.calls.some(([s]) => String(s).includes('Now '))).toBe(false)
  } else if (outcome === 'cancel') await expect(task).rejects.toMatchObject({ name: 'AbortError' })
  else await expect(task).rejects.toThrow('exceed 64 MiB')
  expect(replay.setPlaying).toHaveBeenNthCalledWith(1, false)
  expect(replay.playing).toBe(true)
  expect(layers.index).toBe(1)
  expect(replay.seek).toHaveBeenLastCalledWith(1)
})

it('keeps WebM separate from live recording support and checks secure context before seeking', async () => {
  const { scene, replay } = sample()
  vi.stubGlobal('VideoFrame', class {})
  vi.stubGlobal('MediaRecorder', undefined)
  vi.stubGlobal(
    'VideoEncoder',
    class {
      static isConfigSupported = vi.fn()
    },
  )
  vi.stubGlobal('isSecureContext', false)
  expect(webmAvailable()).toBe(false)
  await expect(
    renderReplay(
      () => scene,
      () => null,
      replayPlan(3, 1, 640, 360, 'webm')!,
      new AbortController().signal,
      vi.fn(),
      { format: 'webm', rate: 1 },
    ),
  ).rejects.toThrow(/HTTPS or localhost/)
  expect(replay.seek).not.toHaveBeenCalled()
  vi.stubGlobal('isSecureContext', true)
  expect(webmAvailable()).toBe(true)
  vi.stubGlobal('VideoFrame', undefined)
  expect(webmAvailable()).toBe(false)
})

it.each(['ok', 'cancel', 'encoder failure', 'stalled finalize', 'resize'])(
  'checks each storm step, never calls PNG, and restores playback after WebM %s',
  async (outcome) => {
    vi.stubGlobal('isSecureContext', true)
    vi.stubGlobal('VideoFrame', class {})
    vi.stubGlobal(
      'VideoEncoder',
      class {
        static isConfigSupported = vi.fn()
      },
    )
    const { scene, replay, surface, layers } = sample()
    const controller = new AbortController()
    const png = vi.fn()
    const ctx = stubEncoder(png)
    const drawForExport = vi.fn(() => true)
    scene.stormCameraRef = {
      current: {
        drawForExport,
        getCamera: () => ({ yaw: 0, pitch: 30, zoom: 1, panX: 0, panY: 0 }),
        setCamera: vi.fn(),
      },
    }
    replay.playing = true
    replay.setPlaying = (playing) => {
      replay.playing = playing
    }
    replay.seek = vi.fn((index: number) => {
      layers.index = index
      layers.shownTime = layers.time = times[index]
      surface.dataset.volumeTime = scene.volumeTime = layers.volume!.time = new Date(times[index]).toISOString()
      if (outcome === 'resize') surface.clientHeight = 350
    })
    function cancelWhenPending() {
      queueMicrotask(() => controller.abort())
      return new Promise<never>(() => {})
    }
    const add = vi.fn(async (_canvas: HTMLCanvasElement, _index: number, frame: Scene) => {
      expect(frame.clock).toBe('off')
      expect(frame.timeLabel).toContain('UTC')
      if (outcome === 'cancel') return cancelWhenPending()
      if (outcome === 'encoder failure') throw new Error('Codec lost')
    })
    const finish = vi.fn(async () =>
      outcome === 'stalled finalize' ? cancelWhenPending() : new Blob(['clip'], { type: 'video/webm' }),
    )
    const cancel = vi.fn()
    const plan = replayPlan(3, 2, surface.width, surface.height, 'webm')!
    vi.mocked(webmWriter).mockResolvedValueOnce({ add, finish, cancel })
    const progress = vi.fn()
    const task = renderReplay(
      () => scene,
      () => null,
      plan,
      controller.signal,
      progress,
      { format: 'webm', rate: 4 },
    )
    if (outcome === 'ok') {
      expect(await task).toMatchObject({ type: 'video/webm' })
      expect(drawForExport.mock.calls).toEqual([
        [ctx, 0],
        [ctx, 250],
      ])
      expect(ctx.drawImage).not.toHaveBeenCalled()
      expect(add.mock.calls[0][0]).toBe(add.mock.calls[1][0])
      expect(add.mock.calls.map(([, i]) => i)).toEqual([0, 1])
      expect(progress).toHaveBeenLastCalledWith({ done: 2, total: 2, time: times[2] })
      expect(cancel).not.toHaveBeenCalled()
    } else {
      if (outcome === 'resize') await expect(task).rejects.toThrow(/changed size/)
      else if (outcome === 'encoder failure') await expect(task).rejects.toThrow('Codec lost')
      else await expect(task).rejects.toMatchObject({ name: 'AbortError' })
      expect(cancel).toHaveBeenCalledOnce()
    }
    expect(replay.playing).toBe(true)
    expect(replay.seek).toHaveBeenLastCalledWith(1)
    expect(layers.index).toBe(1)
    expect(png).not.toHaveBeenCalled()
  },
)
