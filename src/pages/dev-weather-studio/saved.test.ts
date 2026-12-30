import { describe, expect, it } from 'vitest'
import { BC_REPLAY_TIME } from './forecast/types'
import { CLOUD_REPLAY_TIMES, MILTON_CLOUD_TIMES } from './imagery/cloudReplay'
import { MAX_SAVED, canSave, readSceneFile, readScenes, serializeScenes, type SavedScene } from './saved'
import { activeClock, cameras, preset, type Scene, type StudioState } from './studio'

function example(scene: Scene = 'cyclone', changes: Partial<StudioState> = {}): SavedScene {
  return { name: scene, scene, camera: { ...cameras[scene] }, state: { ...preset(scene), ...changes } }
}
const reopen = (entry: SavedScene) => readScenes(serializeScenes([entry]))[0]
const json = (...scenes: unknown[]) => JSON.stringify({ version: 1, scenes })

describe('saved Weather Studio scenes', () => {
  it('accepts one sanitized scene file without replacing a saved view or importing a point', async () => {
    const original = example('storm')
    const text = async () =>
      json({
        ...original,
        state: { ...original.state, radar: { source: 'https://example.invalid/' }, point: { lat: 1, lng: 2 } },
      })
    const file = { size: 2000, text }
    expect(await readSceneFile(file, [])).toEqual(original)
    await expect(readSceneFile(file, [original])).rejects.toThrow(/No views were replaced/)
    await expect(readSceneFile({ ...file, size: 65537 }, [])).rejects.toThrow(/64 KiB/)
    await expect(readSceneFile({ ...file, text: async () => json(original, example('smoke')) }, [])).rejects.toThrow(
      /one Weather Studio/,
    )
    await expect(readSceneFile({ ...file, text: async () => '{bad' }, [])).rejects.toThrow(/one Weather Studio/)
  })
  it('reopens every preset with its trusted replay source and settings', () => {
    for (const key of Object.keys(cameras) as Scene[]) {
      const item = example(key)
      expect(reopen(item)).toEqual(item)
      expect(reopen(item).state.radar).toBe(preset(key).radar)
    }
  })

  it('restores the atmospheric river switch and applies defaults to an older field setup', () => {
    const settings = { ...preset('cyclone').fields, scalar: 'ivt' as const }
    const old = example('cyclone', { fields: { ...settings, rivers: undefined } })
    expect(reopen(old).state.fields.rivers).toBe(true)
    const hidden = example('cyclone', { fields: { ...settings, rivers: false } })
    expect(reopen(hidden).state.fields).toEqual(hidden.state.fields)
  })

  it('keeps experimental wave motion and wind convergence opt-in on old and new replays', () => {
    const original = example('hurricane')
    const state = { ...original.state, waveMotion: undefined, convergence: undefined }
    expect(readScenes(json({ ...original, state }))[0].state).toMatchObject({ waveMotion: false, convergence: false })
    const enabled = example('hurricane', { waveMotion: true, convergence: true })
    expect(reopen(enabled)).toEqual(enabled)
  })

  it('keeps validated aerosol fields and earthquake windows without relabelling the PM2.5 archive', () => {
    const live = example('smoke', { camsField: 'aod', quakeHours: 1 })
    expect(reopen(live).state).toMatchObject({ camsField: 'aod', quakeHours: 1 })
    const replay = example('smoke-replay', { camsField: 'aod' })
    expect(reopen(replay).state.camsField).toBe('pm25')
    for (const input of [undefined, '', '1', 12, null]) {
      const state = { ...live.state, camsField: input, quakeHours: input }
      expect(readScenes(json({ ...live, state }))[0].state).toMatchObject({ camsField: 'pm25', quakeHours: 168 })
    }
  })

  it('returns to the standard forecast range on saved and imported views', () => {
    const item = example('smoke', {
      request: { model: 'gfs_global', bounds: example('smoke').state.request.bounds, horizon: 'max' },
    })
    expect(reopen(item).state.request).toEqual({ model: 'gfs_global', bounds: item.state.request.bounds })
    expect(readScenes(json(item))[0].state.request).not.toHaveProperty('horizon')
  })

  it('retains map, flight and layer options, including the model region independently of the camera', () => {
    const bounds = { west: -126.1, south: 52.3, east: -122.1, north: 55.9 }
    const item = example('smoke', {
      request: { model: 'gem_regional', bounds },
      imagery: { 'goes-east': 0.6, pm25: 0.2 },
      clock: 'goes-east',
      cams: 0.4,
      camsField: 'dust',
      quakeHours: 24,
      air: true,
      airArchive: 'FEM',
      modelledSmoke: true,
      hazards: ['hurricanes', 'wildfires', 'earthquakes'],
      minMagnitude: 4,
      tornadoOnly: true,
      followStorm: false,
      ensemble: true,
      level: 700,
      accumulation: 24,
      volumeSource: 'milton-tops',
      satelliteBounds: [-200, -10, -150, 5],
      ocean: { enabled: true, region: '4', index: 'oni' },
      base: {
        style: 'streets',
        labels: false,
        borders: true,
        water: false,
        grid: true,
        terrain: true,
        exaggeration: 2.4,
      },
      fields: {
        scalar: 'rain',
        opacity: 0.6,
        wind: 'barbs',
        density: 1.5,
        speed: 0.75,
        isobars: false,
        interval: 8,
        centers: false,
        extremes: true,
        rivers: false,
      },
      storm: {
        ...preset('storm').storm,
        threshold: 31,
        density: 150,
        section: 'ns',
        cut: 72,
        lightning: true,
        rain: true,
        rotate: true,
        satelliteStyle: 'white',
      },
    })
    item.camera = {
      center: [-126, 50],
      zoom: 4.7,
      pitch: 54,
      bearing: -22,
      bounds: { west: -150, south: 40, east: -115, north: 64 },
    }
    item.stormCamera = { yaw: 35, pitch: -13, zoom: 2, panX: 0.3, panY: -0.1, flight: [0.2, 0.5, 0.1], flightMix: 0.8 }
    expect(reopen(item)).toEqual(item)
    expect(Object.keys(reopen(item).state.imagery)).toEqual(['goes-east', 'pm25'])
  })

  it.each(['recent', 'file'] as const)(
    'blocks active %s radar and strips dormant radar without visiting its volumes',
    (kind) => {
      const radar = {
        ...preset('storm').radar,
        kind,
        site: 'PRIVATE',
        title: 'Alice-local.bin',
        source: 'https://example.test/private',
      }
      Object.defineProperty(radar, 'volumes', {
        enumerable: true,
        get() {
          throw Error('must not read scan bytes')
        },
      })
      const active = [example('cyclone', { clock: 'volume', radar }), example('storm', { clock: 'latest', radar })]
      for (const item of active) expect(canSave(item.state)).toBe(false)
      expect(readScenes(serializeScenes(active))).toEqual([])

      const hidden = example('storm', { radar, clock: 'volume', volumeSource: 'forecast', times: { volume: 1234 } })
      expect(canSave(hidden.state)).toBe(true)
      const saved = serializeScenes([hidden, example('jet', { radar })])
      expect(saved).not.toMatch(/PRIVATE|Alice|https:|volumes|1234/)
      for (const { state } of readScenes(saved)) {
        expect(state.radar).toBe(preset('storm').radar)
        expect(state.times).toEqual({})
      }
      expect(hidden.state.radar.kind).toBe(kind)
    },
  )

  it('does not persist a point, personal fields, request flags, or arbitrary source properties', () => {
    const item = example('cyclone', { point: { lng: 1.2, lat: 3.4, label: 'Private search' } })
    const privateData = { url: 'https://example.test/?token=PRIVATE', token: 'PRIVATE' }
    Object.assign(item, privateData)
    Object.assign(item.camera, privateData)
    Object.assign(item.state, privateData)
    Object.assign(item.state.request, privateData, { force: true })
    item.state.fields = { ...item.state.fields }
    Object.assign(item.state.fields, privateData)
    const saved = serializeScenes([item])
    expect(saved).not.toMatch(/PRIVATE|Private search|https:|"point":|"radar":|"force":/)
    const loaded = readScenes(saved)[0].state
    expect(loaded.point).toBeNull()
    expect(loaded.request.force).toBeUndefined()
    expect(item.state.point?.label).toBe('Private search')
  })

  it('requires a fresh click for a saved HRDPS grid and drops unsupported levels, fields and storm estimates', () => {
    const item = example('jet')
    item.state.request = { ...item.state.request, model: 'hrdps_native', downloadGrid: true, force: true }
    item.state.fields = { ...item.state.fields, scalar: 'temperature' }
    item.state.level = 250
    item.state.volumeSource = 'forecast'
    const { state } = reopen(item)
    expect(state.request).toEqual({ model: 'hrdps_native', bounds: item.state.request.bounds })
    expect(state.level).toBe('surface')
    expect(state.volumeSource).toBe('radar')
    expect(state.fields.scalar).toBe('wind')
    expect(readScenes(json(item))[0].state.request.downloadGrid).toBeUndefined()
  })

  it('keeps the active replay timestamp only and lets live data choose fresh frames', () => {
    const replay: [SavedScene, number][] = [
      [example(), Date.UTC(2024, 10, 20)],
      [example('storm'), Date.parse(preset('storm').radar.times[2])],
      [example('smoke-replay'), BC_REPLAY_TIME],
      [example('smoke-replay', { clock: 'forecast' }), BC_REPLAY_TIME],
      [example('hurricane'), Date.UTC(2024, 9, 8, 15)],
      [example('clouds'), CLOUD_REPLAY_TIMES[0]],
      [example('clouds', { volumeSource: 'milton-tops' }), MILTON_CLOUD_TIMES[1]],
    ]
    for (const [item, time] of replay) {
      const clock = activeClock(item.state)
      item.state.times = { volume: 1, latest: 2, goes: 3, forecast: 4, [clock]: time }
      expect(reopen(item).state.times).toEqual({ [clock]: time })
    }
    for (const item of [
      example('smoke'),
      example('smoke', { clock: 'forecast' }),
      example('satellite'),
      example('quakes'),
      example('clouds', { volumeSource: 'goes-east' }),
    ]) {
      item.state.times = { [activeClock(item.state)]: BC_REPLAY_TIME }
      expect(reopen(item).state.times).toEqual({})
    }
  })

  it('ignores unknown versions and broken entries while retaining valid neighbours in order', () => {
    for (const raw of [null, '', 'not JSON', '{}', 'null', JSON.stringify({ version: 2, scenes: [example()] })])
      expect(readScenes(raw)).toEqual([])
    const item = example()
    const bad = [
      null,
      [],
      {},
      { ...item, scene: '__proto__' },
      { ...item, scene: 'constructor' },
      { ...item, name: '   ' },
      { ...item, name: 1 },
      { ...item, camera: { center: [0, 99], zoom: 4 } },
      { ...item, state: [] },
    ]
    const supplied = Array.from({ length: MAX_SAVED + 2 }, (_, i) => ({ ...item, name: '  Scene ' + i + '  ' }))
    const expected = supplied.slice(0, MAX_SAVED).map(({ name }) => name.trim())
    expect(readScenes(json(...bad, ...supplied)).map(({ name }) => name)).toEqual(expected)
    expect(readScenes(serializeScenes(supplied)).map(({ name }) => name)).toEqual(expected)
  })

  it('matches the library’s name length and uniqueness rules while preserving plain text', () => {
    const input = ['  Sample  ', 'SAMPLE', 'x'.repeat(80), 'https://example.test'].map((name) => ({
      ...example(),
      name,
    }))
    expect(readScenes(serializeScenes(input)).map(({ name }) => name)).toEqual([
      'Sample',
      'x'.repeat(60),
      'https://example.test',
    ])
  })

  it('restores known IDs only, clamps physical settings and rejects malformed geometry', () => {
    const item = example()
    const [loaded] = readScenes(
      json({
        ...item,
        camera: { center: [236, 50], zoom: 70, pitch: 96 },
        stormCamera: { yaw: 370, pitch: 140, zoom: 20, panX: -40, panY: 90, flight: [0, null, 1] },
        state: {
          ...item.state,
          radar: { kind: 'file', source: 'https://example.test', volumes: [{}] },
          request: { model: '__proto__', bounds: { west: 1, east: 1, north: 52, south: 50 }, force: true },
          clock: 'unknown',
          times: { forecast: 1e25 },
          panel: 'constructor',
          level: 903,
          accumulation: 73,
          fields: { scalar: 'wat', interval: 0, speed: 80, density: -1, opacity: '0.2' },
          imagery: { 'goes-east': 0.5, unlisted: 0.6, constructor: 1, goes: '0.1' },
          hazards: ['warnings-ca', 'unknown', 'warnings-ca', null],
          ocean: { region: '__proto__', index: 'missing' },
          base: { style: 'https://example.test', labels: 'true' },
          storm: { density: 800, threshold: -90, lightning: true },
        },
      }),
    )
    expect(loaded.camera).toEqual({ center: [-124, 50], zoom: 17, pitch: 76 })
    expect(loaded.stormCamera).toEqual({ yaw: 10, pitch: 90, zoom: 6, panX: -3, panY: 3 })
    expect(loaded.state).toMatchObject({
      request: item.state.request,
      level: 'surface',
      accumulation: 3,
      clock: 'forecast',
      panel: 'forecast',
      fields: { scalar: 'wind', interval: 4, speed: 3, density: 0.25, opacity: 0.8 },
      base: item.state.base,
      ocean: item.state.ocean,
      storm: { density: 220, threshold: -10, lightning: true },
    })
    expect(loaded.state.imagery).toEqual({ 'goes-east': 0.5 })
    expect(loaded.state.hazards).toEqual(['warnings-ca'])
    expect(loaded.state.times).toEqual({})
    expect(serializeScenes([loaded])).not.toContain('https://')
  })

  it('restores only known, local smoke products', () => {
    const item = example('smoke', { modelledSmoke: true, smokeSource: 'visible-3' })
    expect(reopen(item).state.smokeSource).toBe('visible-3')
    Object.assign(item.state, { smokeSource: 'https://example.org/payload' })
    expect(reopen(item).state.smokeSource).toBe('modelled')
  })

  it('retains the NOAA forecast settings without scheduling a volume download', () => {
    const item = example()
    item.state.request.model = 'gfs_native'
    item.state.volumeSource = 'forecast'
    item.state.fields = { ...item.state.fields, scalar: 'temperature' }
    expect(reopen(item).state.fields.scalar).toBe('temperature')
    item.state.fields.scalar = 'rain'
    expect(reopen(item).state.fields.scalar).toBe('wind')
    expect(reopen(item).state.volumeSource).toBe('forecast')
    expect(reopen(item).state.request.downloadGrid).toBeUndefined()
  })
})
