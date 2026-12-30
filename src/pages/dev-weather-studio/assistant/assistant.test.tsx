import { readFileSync } from 'node:fs'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WebMCPInput, WebMCPTool } from '@/lib/webmcp'
import interior from '../forecast/interior.json'
import miltonClouds from '../imagery/milton-clouds.json'
import miltonRadar from '../radar-volume/milton-radar.json'
import { activeClock, preset, type Scene, type StudioState } from '../studio'
import { replays } from './controls'
import { replayTools, useReplayAssistant } from './index'

const miltonWind: { issuedAt: string; frames: { time: string }[] } = JSON.parse(
  readFileSync(new URL('../storm/milton-wind.json', import.meta.url), 'utf8'),
)

type Options = Parameters<typeof replayTools>[0]
const times = [Date.UTC(2024, 10, 19, 3), Date.UTC(2024, 10, 19, 6)]
const iso = new Date(times[0]).toISOString()
function sample(scene: Scene = 'cyclone', changes: Partial<StudioState> = {}, index = 0): Options {
  const archive = preset(scene)
  const state = { ...archive, ...changes }
  const clock = activeClock(state)
  const axis =
    scene === 'interior'
      ? interior.times
      : scene === 'milton-radar' || scene === 'fraser'
        ? archive.radar.times.map((time) => Date.parse(time))
        : times
  const time = axis[index]
  const stamp = new Date(time).toISOString()
  const volume = (() => {
    if (scene === 'interior') {
      const model = { time, issuedAt: interior.issuedAt, provider: 'Private provider', sourceUrl: interior.sourceUrl }
      return { site: 'HRDPS', time: stamp, datum: 'asl', atmosphere: model, surfaceFlow: model }
    }
    if (scene === 'milton-radar') {
      const frame = miltonRadar.frames[index]
      return {
        site: miltonRadar.site,
        time: frame.time,
        endTime: frame.endTime,
        companion: miltonClouds.frames.find((item) => item.time === frame.cloudTime),
        surfaceFlow: {
          provider: 'Private provider',
          time: Date.parse(miltonWind.frames[0].time),
          issuedAt: Date.parse(miltonWind.issuedAt),
        },
      }
    }
    if (scene === 'fraser') return { site: 'MRMS', time: stamp, datum: 'asl' }
    return { time: iso }
  })()
  const layers = {
    title: 'Private file or title',
    clock,
    clocks: [{ value: clock, label: 'Private site' }, { value: 'latest' }],
    bcReplay: !!state.request.bcReplay,
    index,
    time,
    shownTime: time,
    times: axis,
    mapFields: true,
    frame: { time: times[0] },
    marine: { frame: { time: times[0] } },
    volume,
    cams: { time: times[0] },
    hazards: {
      statuses: { hurricanes: { asOf: times[0] }, 'tropical-axes': { asOf: times[0] } },
      replay: { ensembleTime: times[0] },
    },
    satellite: { grid: { time: iso } },
    run: { model: state.request.model, availableFields: ['wind', 'pressure'], availableLevels: ['surface', 500] },
  } as unknown as Options['layers']
  return {
    scene,
    state,
    layers,
    playing: true,
    locked: false,
    seek: vi.fn(),
    setPlaying: vi.fn(),
    changeScene: vi.fn(),
    update: vi.fn(),
  }
}
function call(
  options: Options,
  action: 'read' | 'open' | 'set',
  input: WebMCPInput = {},
  signal = new AbortController().signal,
) {
  return replayTools(options)
    .find((tool) => tool.name === action + '_weather_replay')!
    .execute(input, { signal })
}

describe('Weather Studio replay tools', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })
  it('keeps the separate 10 m analysis date when a replay shows surface wind', () => {
    const options = sample('storm')
    expect(() => call(options, 'set', { scene: 'storm', surfaceWind: true })).toThrow(/Wind is unavailable/)
    Object.assign(options.layers.volume!, { surfaceFlow: { provider: 'NOAA RTMA', time: times[1] } })
    call(options, 'set', { scene: 'storm', surfaceWind: true })
    expect(options.update).toHaveBeenCalledWith({ storm: expect.objectContaining({ wind: true }) })
    options.state.storm = { ...options.state.storm, wind: true }
    expect(call(options, 'read')).toMatchObject({
      replay: {
        providers: [
          { name: 'NOAA NEXRAD Level II', validUTC: iso },
          { name: 'NOAA RTMA · 10 m wind', validUTC: new Date(times[1]).toISOString() },
        ],
      },
    })
  })
  it.each(replays)('reads only public metadata and uses the local %s preset', (scene) => {
    const options = sample(scene, { point: { label: 'Private coordinates', lat: 53.91234, lng: -123.481 } })
    const report = call(options, 'read')
    expect(report).toMatchObject({
      replay: {
        scene,
        clock: activeClock(options.state),
        ready: true,
        frame: 1,
        frameCount: options.layers.times.length,
        displayedUTC: new Date(options.layers.times[0]).toISOString(),
      },
    })
    expect(JSON.stringify(report)).not.toMatch(/Private|53\.91234|123\.481|https:|latest|annotations|filename/i)
    call(options, 'open', { scene })
    expect(options.changeScene).toHaveBeenCalledWith(scene)
    expect(options.update).not.toHaveBeenCalled()
  })

  it('accepts a retried built-in scan while rejecting a changed site, timeline or supplied volumes', () => {
    const radar = { ...preset('storm').radar }
    const retried = sample('storm', { radar })
    expect(call(retried, 'read')).toMatchObject({ canChange: true, replay: { ready: true } })
    call(retried, 'set', { scene: 'storm', frame: 2 })
    expect(retried.seek).toHaveBeenCalledWith(1)
    call(retried, 'open', { scene: 'jet' })
    expect(retried.changeScene).toHaveBeenCalledWith('jet')
    for (const patch of [
      { site: 'KABC' },
      { times: [...radar.times] },
      { source: 'https://example.com/' },
      { volumes: [] },
    ]) {
      const changed = sample('storm', { radar: { ...radar, ...patch } })
      expect(call(changed, 'read')).toMatchObject({ canChange: false, replay: null })
      expect(() => call(changed, 'open', { scene: 'jet' })).toThrow()
    }
  })

  it('binds the Prince George humidity threshold and 10 m wind to the archived HRDPS forecast', () => {
    const options = sample('interior', {}, 1)
    const model = { issuedUTC: '2026-12-29T00:00:00.000Z', validUTC: '2026-12-29T06:00:00.000Z' }
    expect(call(options, 'read')).toMatchObject({
      replay: {
        frame: 2,
        frameCount: 3,
        firstUTC: '2026-12-29T03:00:00.000Z',
        lastUTC: '2026-12-29T09:00:00.000Z',
        controls: ['frame', 'section', 'cutPercent', 'exaggeration', 'surfaceWind', 'humidityThreshold'],
        providers: [
          { name: 'ECCC HRDPS · relative humidity', ...model },
          { name: 'ECCC HRDPS · 10 m wind', ...model },
        ],
      },
    })
    expect(
      call(options, 'set', {
        scene: 'interior',
        frame: 3,
        section: 'level',
        cutPercent: 50,
        humidityThreshold: 0,
        surfaceWind: false,
      }),
    ).toMatchObject({ requestedUTC: '2026-12-29T09:00:00.000Z' })
    expect(options.setPlaying).toHaveBeenCalledWith(false)
    expect(options.seek).toHaveBeenCalledWith(2)
    expect(options.update).toHaveBeenCalledWith({
      storm: { ...options.state.storm, section: 'level', cut: 50, humidityThreshold: 0, wind: false },
    })
  })

  it('reports the separate KTBW, GOES-16 acquisition and GFS valid times on each paired frame', () => {
    const radarTimes = ['19:15:36.692', '19:22:56.341', '19:37:32.795']
    for (const [index, when] of radarTimes.entries()) {
      const options = sample('milton-radar', {}, index)
      const stamp = '2024-10-09T' + when + 'Z'
      const minute = (index + 1) * 10
      expect(call(options, 'read')).toMatchObject({
        replay: {
          ready: true,
          frame: index + 1,
          frameCount: 3,
          displayedUTC: stamp,
          controls: ['frame', 'section', 'cutPercent', 'exaggeration', 'surfaceWind', 'thresholdDbz', 'cloudTops'],
          providers: [
            { name: 'NOAA NEXRAD Level II · KTBW', validUTC: stamp },
            {
              name: 'NOAA GOES-16 cloud tops',
              validUTC: `2024-10-09T19:${minute}:00.000Z`,
              startUTC: `2024-10-09T19:${minute}:20.600Z`,
              endUTC: `2024-10-09T19:${minute + 9}:51.400Z`,
            },
            {
              name: 'NOAA / NCEP GFS 0.25° · 10 m wind',
              validUTC: '2024-10-09T19:00:00.000Z',
              issuedUTC: '2024-10-09T12:00:00.000Z',
            },
          ],
        },
      })
    }
    const options = sample('milton-radar')
    const storm = { ...options.state.storm, cloudTops: false, wind: false, threshold: 28 }
    call(options, 'set', { scene: 'milton-radar', cloudTops: false, surfaceWind: false, thresholdDbz: 28 })
    expect(options.update).toHaveBeenCalledWith({ storm })
    const hidden = sample('milton-radar', { storm })
    expect(call(hidden, 'read')).toMatchObject({ replay: { providers: [{ name: 'NOAA NEXRAD Level II · KTBW' }] } })
    call(hidden, 'set', { scene: 'milton-radar', cloudTops: true })
    expect(hidden.update).toHaveBeenCalledWith({ storm: { ...storm, cloudTops: true } })
  })

  it('uses the exact six MRMS valid times and offers only reflectivity and cross-section settings', () => {
    const options = sample('fraser', { radar: { ...preset('fraser').radar } }, 3)
    expect(call(options, 'read')).toMatchObject({
      replay: {
        frameCount: 6,
        frame: 4,
        controls: ['frame', 'section', 'cutPercent', 'exaggeration', 'thresholdDbz'],
        providers: [{ name: 'NOAA MRMS · reflectivity above sea level', validUTC: '2021-11-15T16:00:50.000Z' }],
      },
    })
    const stamps = ['15:00:49', '15:20:34', '15:40:35', '16:00:50', '16:20:33', '16:38:36']
    for (const [i, stamp] of stamps.entries()) {
      expect(call(options, 'set', { scene: 'fraser', frame: i + 1, thresholdDbz: 25 })).toMatchObject({
        requestedUTC: '2021-11-15T' + stamp + '.000Z',
      })
      expect(options.seek).toHaveBeenLastCalledWith(i)
    }
    expect(options.update).toHaveBeenCalledWith({ storm: { ...options.state.storm, threshold: 25 } })
  })

  it('rejects cross-preset controls, missing pairings and changed timelines before seeking', () => {
    for (const [scene, patch] of [
      ['fraser', { cloudTops: true }],
      ['fraser', { surfaceWind: false }],
      ['fraser', { frame: 7 }],
      ['milton-radar', { humidityThreshold: 85 }],
      ['milton-radar', { cloudTops: 1 }],
      ['milton-radar', { minimumTopKm: 4 }],
      ['interior', { humidityThreshold: 84.5 }],
      ['interior', { humidityThreshold: 101 }],
      ['interior', { humidityThreshold: -1 }],
      ['interior', { thresholdDbz: 30 }],
      ['interior', { cloudTops: true }],
      ['interior', { field: 'humidity' }],
    ] as const) {
      const options = sample(scene)
      expect(() => call(options, 'set', { scene, frame: 1, ...patch })).toThrow()
      expect(options.seek).not.toHaveBeenCalled()
      expect(options.update).not.toHaveBeenCalled()
    }
    const unpaired = sample('milton-radar')
    unpaired.layers.volume!.companion = undefined
    expect(() => call(unpaired, 'set', { scene: 'milton-radar', frame: 2, cloudTops: true })).toThrow(/unavailable/)
    expect(unpaired.seek).not.toHaveBeenCalled()
    const shifted = sample('interior')
    shifted.layers.times = [...shifted.layers.times, Date.UTC(2026, 11, 29, 12)]
    const wrongScan = sample('milton-radar')
    wrongScan.layers.volume!.companion = { ...wrongScan.layers.volume!.companion!, time: miltonClouds.frames[2].time }
    for (const options of [
      shifted,
      wrongScan,
      sample('fraser', { radar: preset('milton-radar').radar }),
      sample('milton-radar', { radar: { ...preset('milton-radar').radar, volumes: [] } }),
      sample('interior', { request: { ...preset('interior').request, model: 'hrdps_native' } }),
    ]) {
      expect(call(options, 'read')).toMatchObject({ replay: null })
      expect(() => call(options, 'set', { scene: options.scene, frame: 1 })).toThrow()
      expect(options.seek).not.toHaveBeenCalled()
    }
  })

  it('excludes other views, imported radar, mixed overlays, and live provider details', () => {
    const state = preset('cyclone')
    for (const options of [
      sample('ocean'),
      sample('satellite'),
      sample('smoke'),
      sample('quakes'),
      sample('cyclone', { request: { ...state.request, model: 'best_match' } }),
      sample('cyclone', { imagery: { goes: 0.7 } }),
      sample('cyclone', { base: { ...state.base, terrain: true } }),
      sample('cyclone', { air: true }),
      sample('cyclone', { airArchive: 'FEM' }),
      sample('cyclone', { modelledSmoke: true }),
      sample('hurricane', { hazards: ['hurricanes', 'earthquakes'] }),
      sample('clouds', { storm: { ...state.storm, imagery: true } }),
      sample('clouds', { volumeSource: 'goes' }),
    ]) {
      expect(call(options, 'read')).toMatchObject({ replay: null })
      expect(() => call(options, 'set', { scene: options.scene, frame: 2 })).toThrow()
      expect(options.seek).not.toHaveBeenCalled()
    }
    for (const kind of ['file', 'recent'] as const) {
      const options = sample('storm', { radar: { ...state.radar, kind, title: 'Private scan' } })
      expect(call(options, 'read')).toMatchObject({ replay: null, canChange: false })
      expect(() => call(options, 'open', { scene: 'clouds' })).toThrow()
      expect(options.changeScene).not.toHaveBeenCalled()
    }
  })

  it('rejects extra keys, invalid numbers, unavailable controls and invalid frames before any change', () => {
    const options = sample()
    for (const scene of ['quakes', 'satellite', 'smoke', 'ocean', '__proto__', null, 0])
      expect(() => call(options, 'open', { scene })).toThrow()
    expect(() => call(options, 'read', { point: 0 })).toThrow()
    expect(() => call(options, 'open', { scene: 'jet', url: 'https://example.org' })).toThrow()
    for (const input of [
      {},
      { scene: 'jet', frame: 1 },
      { scene: 'cyclone' },
      { scene: 'cyclone', frame: 3, field: 'pressure' },
      { scene: 'cyclone', field: 'temperature', frame: 1 },
      { scene: 'cyclone', windLevel: '250', frame: 1 },
      { scene: 'cyclone', isobars: 1 },
      { scene: 'cyclone', thresholdDbz: 12 },
      { scene: 'cyclone', wind: 'streamlines' },
      ...[NaN, Infinity, 0, -1, 1.25, '1', null].map((frame) => ({ scene: 'cyclone', frame })),
      ...['lat', 'url', 'record', 'caption', 'point', '__proto__'].map((key) => ({
        scene: 'cyclone',
        frame: 1,
        [key]: 'Private',
      })),
    ])
      expect(() => call(options, 'set', input)).toThrow()
    for (const fn of [options.seek, options.update, options.setPlaying, options.changeScene])
      expect(fn).not.toHaveBeenCalled()
  })

  it('seeks one-based frames and limits changes to matching weather, smoke and tropical controls', () => {
    const map = sample()
    call(map, 'set', { scene: 'cyclone', frame: 2, field: 'pressure', wind: 'barbs', windLevel: '500', isobars: false })
    expect(map.setPlaying).toHaveBeenCalledWith(false)
    expect(map.seek).toHaveBeenCalledWith(1)
    expect(map.update).toHaveBeenCalledWith({
      level: 500,
      fields: { ...map.state.fields, scalar: 'pressure', wind: 'barbs', isobars: false },
    })
    const smoke = sample('smoke-replay')
    call(smoke, 'set', { scene: 'smoke-replay', wind: 'arrows' })
    expect(smoke.update).toHaveBeenCalledWith({ fields: { ...smoke.state.fields, wind: 'arrows' } })
    const milton = sample('hurricane')
    const tropical = { ensemble: true, convergence: true, waveMotion: true }
    call(milton, 'set', { scene: 'hurricane', ...tropical })
    expect(milton.update).toHaveBeenCalledWith(tropical)
    const plain = sample('hurricane', { hazards: ['hurricanes'] })
    expect(() => call(plain, 'set', { scene: 'hurricane', waveMotion: true })).toThrow(/axes/)
    const withMotion = sample('hurricane', tropical)
    expect(call(withMotion, 'read')).toMatchObject({
      replay: { providers: expect.arrayContaining([{ name: 'NOAA GFS marine wind convergence', validUTC: iso }]) },
    })
    const motion = { name: 'PGMaps experimental 6 h wave motion', validUTC: iso }
    expect(call(withMotion, 'read')).not.toMatchObject({
      replay: { providers: expect.arrayContaining([expect.objectContaining({ name: motion.name })]) },
    })
    withMotion.layers.hazards.replay.motionTime = times[0]
    expect(call(withMotion, 'read')).toMatchObject({
      replay: { providers: expect.arrayContaining([motion]) },
    })
  })

  it('keeps radar and cloud-top limits separate and respects the section controls', () => {
    const radar = sample('storm')
    for (const patch of [
      { minimumTopKm: 2 },
      { cutPercent: 23 },
      { exaggeration: 0 },
      { cutPercent: 101 },
      { section: 'ns', cutPercent: 0.12 },
      { thresholdDbz: 71 },
      { thresholdDbz: -11 },
      { thresholdDbz: NaN },
      { imagery: true },
    ]) {
      expect(() => call(radar, 'set', { scene: 'storm', frame: 2, ...patch })).toThrow()
    }
    expect(radar.seek).not.toHaveBeenCalled()
    call(radar, 'set', { scene: 'storm', section: 'ew', cutPercent: 22.5, thresholdDbz: 33 })
    expect(radar.update).toHaveBeenCalledWith({
      storm: { ...radar.state.storm, section: 'ew', cut: 22.5, threshold: 33 },
    })
    const cloud = sample('clouds')
    call(cloud, 'set', { scene: 'clouds', minimumTopKm: 4.25, exaggeration: 1.5 })
    expect(cloud.update).toHaveBeenCalledWith({
      storm: { ...cloud.state.storm, minimumTopKm: 4.25, exaggeration: 1.5 },
    })
  })

  it('blocks changes while locked, cancelled or waiting on the selected frame', () => {
    const options = sample()
    options.locked = true
    expect(() => call(options, 'open', { scene: 'clouds' })).toThrow()
    expect(() => call(options, 'set', { scene: 'cyclone', frame: 1 })).toThrow()
    options.locked = false
    const abort = new AbortController()
    abort.abort()
    expect(() => call(options, 'open', { scene: 'storm' }, abort.signal)).toThrow()
    options.layers.busy = true
    expect(call(options, 'read')).toMatchObject({ replay: { ready: false, displayedUTC: null } })
    expect(() => call(options, 'set', { scene: 'cyclone', frame: 1 })).toThrow()
    options.layers.busy = false
    options.layers.shownTime = times[1]
    expect(() => call(options, 'set', { scene: 'cyclone', frame: 1 })).toThrow()
    expect(options.changeScene).not.toHaveBeenCalled()
    expect(options.seek).not.toHaveBeenCalled()
  })

  it('registers once per page when supported, uses current lock state and unregisters on unmount', async () => {
    const registerTool = vi
      .fn<(tool: WebMCPTool, options: { signal: AbortSignal }) => Promise<void>>()
      .mockResolvedValue(undefined)
    function Page({ options }: { options: Options }) {
      useReplayAssistant(options)
      return null
    }
    let view!: ReactTestRenderer
    const options = sample()
    vi.stubGlobal('document', {})
    act(() => {
      view = create(<Page options={options} />)
    })
    act(() => view.unmount())
    vi.stubGlobal('document', { modelContext: { registerTool } })
    act(() => {
      view = create(<Page options={options} />)
    })
    act(() => view.update(<Page options={{ ...options, locked: true }} />))
    expect(registerTool).toHaveBeenCalledTimes(3)
    const [open, registration] = registerTool.mock.calls[1]
    await expect(open.execute({ scene: 'storm' }, registration)).rejects.toThrow(/unavailable/)
    act(() => view.unmount())
    expect(registration.signal.aborted).toBe(true)
  })
})
