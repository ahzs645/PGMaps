import type { Map as MapLibreMap, RasterSourceSpecification } from 'maplibre-gl'
import { act, create } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { ImageryControls, useImagery, type ImagerySelection, type ImageryStatuses } from './index'

// Exercise the select contract in Node without mounting the Radix popover.
vi.mock('@/components/ui/styled-select', async (actual) => ({
  ...(await actual<typeof import('@/components/ui/styled-select')>()),
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))

const now = Date.UTC(2026, 11, 29, 19)
const gibs = '<Domains><Domain>2026-12-29T17:00:00Z/2026-12-29T18:00:00Z/PT10M</Domain></Domains>'
function stubMetadata(get: (url: string) => Promise<Response>) {
  vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
    init.method === 'HEAD'
      ? Promise.resolve(new Response(null, { headers: { 'Content-Type': 'image/png' } }))
      : get(url),
  )
}
let view: ReturnType<typeof create>
function statuses(): ImageryStatuses {
  return JSON.parse(view.root.findByType('output').children[0] as string)
}
afterEach(() => {
  act(() => view?.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

// Observe the real source, paint and layer order passed to MapLibre.
function createMap() {
  type Listener = (event: unknown) => void
  const events = new Map<string, Set<Listener>>()
  const sources = new Map<string, RasterSourceSpecification>()
  const layers = ['borders', 'places']
  const appearance = new Map<string, Record<string, unknown>>()
  const paint = vi.fn((id: string, key: string, value: unknown) => {
    appearance.get(id)![key] = value
  })
  const intersects = vi.fn(() => true)
  const map = {
    on(name: string, callback: Listener) {
      if (!events.has(name)) events.set(name, new Set())
      events.get(name)!.add(callback)
    },
    off(name: string, callback: Listener) {
      events.get(name)?.delete(callback)
    },
    addSource(id: string, source: RasterSourceSpecification) {
      sources.set(id, source)
    },
    getBounds: () => ({ intersects }),
    getSource: (id: string) => sources.get(id),
    removeSource: (id: string) => sources.delete(id),
    getStyle: () => ({ layers: layers.map((id) => ({ id, type: id === 'places' ? 'symbol' : 'line' })) }),
    addLayer: ({ id, paint }: { id: string; paint: Record<string, unknown> }, before: string) => {
      appearance.set(id, paint)
      layers.splice(layers.indexOf(before), 0, id)
    },
    getLayer: (id: string) => layers.includes(id),
    removeLayer: (id: string) => {
      appearance.delete(id)
      layers.splice(layers.indexOf(id), 1)
    },
    setPaintProperty: paint,
    isSourceLoaded: () => true,
  }
  const emit = (name: string, event: unknown = {}) => {
    act(() => {
      events.get(name)?.forEach((callback) => callback(event))
    })
  }
  return { sources, layers, paint, appearance, events, emit, intersects, map: map as unknown as MapLibreMap }
}

it('removes a held frame if its own tiles fail while the next frame is still loading', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(gibs))
  stubMetadata(fetcher)
  const { map, sources, layers, paint, events, emit } = createMap()
  function Harness({ time, selection }: { time: number | null; selection: ImagerySelection }) {
    const result = useImagery({ map, selection, time, beforeId: 'borders' })
    return <output>{JSON.stringify(result)}</output>
  }
  await act(async () => {
    view = create(<Harness time={null} selection={{ goes: 0.73 }} />)
  })
  const id = 'weather-studio-imagery-goes'
  expect(layers).toEqual([id, 'borders', 'places'])
  const oldSource = [...sources.keys()][0]
  expect(sources.get(oldSource)?.tiles?.[0]).toContain('2026-12-29T18:00:00Z')
  expect(statuses().goes?.state).toBe('loading')
  emit('sourcedata', { sourceId: oldSource, isSourceLoaded: true, tile: {} })
  expect(statuses().goes?.state).toBe('ready')
  act(() => view.update(<Harness time={null} selection={{ goes: 0.2 }} />))
  expect(paint).toHaveBeenCalledWith(id, 'raster-opacity', 0.2)
  expect([...sources.keys()]).toEqual([oldSource])
  act(() => view.update(<Harness time={now - 2 * 3600_000} selection={{ goes: 0.2 }} />))
  expect(sources.has(oldSource)).toBe(true)
  expect(statuses().goes).toMatchObject({
    time: now - 2 * 3600_000,
    shown: { time: now - 3600_000, run: null },
    message: expect.stringContaining('18:00Z'),
  })
  const newSource = [...sources.keys()][1]
  expect(sources.get(newSource)?.tiles?.[0]).toContain('2026-12-29T17:00:00Z')
  emit('error', { sourceId: oldSource })
  expect(statuses().goes?.state).toBe('loading')
  expect(statuses().goes?.shown).toBeUndefined()
  expect([...sources.keys()]).toEqual([newSource])
  emit('error', { sourceId: newSource })
  expect(statuses().goes?.state).toBe('error')
  expect(statuses().goes?.shown).toBeUndefined()
  expect(sources.size).toBe(0)
  act(() => view.update(<Harness time={now + 3600_000} selection={{ goes: 0.2 }} />))
  expect(sources.size).toBe(0)
  expect(layers).toEqual(['borders', 'places'])
  expect(statuses().goes?.state).toBe('unavailable')
  act(() => view.update(<Harness time={null} selection={{}} />))
  expect(statuses()).toEqual({})
  expect([...events.values()].every((set) => !set.size)).toBe(true)
  expect(fetcher).toHaveBeenCalledTimes(1)
})

it('drops partial tiles, dates the retained scan and retries the same frame only on refresh', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  const fetcher = vi.fn(async () => new Response(gibs))
  stubMetadata(fetcher)
  const { map, appearance, sources, emit } = createMap()
  const first = now - 3600_000
  const target = first - 600_000
  const id = 'weather-studio-imagery-goes'
  function Harness({ time, refreshKey = 0, opacity = 0.7 }: { time: number; refreshKey?: number; opacity?: number }) {
    const selection = { goes: opacity }
    const result = useImagery({ map, selection, time, refreshKey })
    return (
      <>
        <ImageryControls
          selection={selection}
          statuses={result}
          clock="goes"
          onChange={vi.fn()}
          onClockChange={vi.fn()}
          onRefresh={vi.fn()}
        />
        <output>{JSON.stringify(result)}</output>
      </>
    )
  }
  await act(async () => {
    view = create(<Harness time={first} />)
  })
  const original = [...sources.keys()][0]
  const complete = (sourceId: string) => emit('sourcedata', { sourceId, tile: {}, isSourceLoaded: true })
  complete(original)
  act(() => view.update(<Harness time={target} />))
  const partial = [...sources.keys()][1]
  emit('sourcedata', { sourceId: partial, tile: {}, isSourceLoaded: false })
  expect(appearance.get(id + '-handoff')?.['raster-opacity']).toBe(0)
  emit('error', { sourceId: partial })
  complete(partial)
  expect([...sources.keys()]).toEqual([original])
  expect(statuses().goes).toMatchObject({
    state: 'error',
    time: target,
    shown: { time: first, run: null },
    message: 'Frame failed · showing 2026-12-29 18:00Z. Refresh to retry.',
  })
  expect(view.root.findByType('time').props.dateTime).toBe(new Date(first).toISOString())
  expect(view.root.findByType('time').findAllByType('svg')).toHaveLength(0)
  expect(view.root.findAll((item) => item.children.includes(statuses().goes!.message)).length).toBeGreaterThan(0)
  act(() => view.update(<Harness time={target} opacity={0.3} />))
  expect(appearance.get(id)?.['raster-opacity']).toBe(0.3)
  expect([...sources.keys()]).toEqual([original])
  expect(fetcher).toHaveBeenCalledTimes(1)
  await act(async () => view.update(<Harness time={target} refreshKey={1} />))
  const retry = [...sources.keys()][1]
  expect(retry).not.toBe(partial)
  expect(statuses().goes).toMatchObject({ state: 'loading', shown: { time: first } })
  complete(retry)
  expect([...sources.keys()]).toEqual([retry])
  expect(statuses().goes).toMatchObject({ state: 'ready', time: target })
  expect(statuses().goes?.shown).toBeUndefined()
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it('keeps initial partial tiles hidden and handles timeouts and later pan failures without stale pixels', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(now)
  stubMetadata(async () => new Response(gibs))
  const { map, sources, appearance, emit } = createMap()
  function Harness({ time }: { time: number }) {
    const result = useImagery({ map, selection: { goes: 0.8 }, time })
    return <output>{JSON.stringify(result)}</output>
  }
  const start = now - 3600_000
  await act(async () => {
    view = create(<Harness time={start} />)
  })
  const sourceId = [...sources.keys()][0]
  emit('sourcedata', { sourceId, tile: {}, isSourceLoaded: false })
  expect(appearance.get('weather-studio-imagery-goes')?.['raster-opacity']).toBe(0)
  const timeOut = () =>
    act(() => {
      vi.advanceTimersByTime(45000)
    })
  timeOut()
  expect(sources.size).toBe(0)
  expect(statuses().goes?.state).toBe('error')
  expect(statuses().goes?.shown).toBeUndefined()
  emit('sourcedata', { sourceId, tile: {}, isSourceLoaded: true })
  expect(sources.size).toBe(0)
  act(() => view.update(<Harness time={start - 600_000} />))
  const good = [...sources.keys()][0]
  emit('sourcedata', { sourceId: good, tile: {}, isSourceLoaded: true })
  act(() => view.update(<Harness time={start} />))
  timeOut()
  expect([...sources.keys()]).toEqual([good])
  expect(statuses().goes).toMatchObject({ state: 'error', shown: { time: start - 600_000 } })
  emit('error', { sourceId: good })
  expect(sources.size).toBe(0)
  expect(statuses().goes?.shown).toBeUndefined()
  expect(statuses().goes?.state).toBe('error')
})

it('keeps only two sources, promotes only after the last tile and reverses to a loaded frame without a fetch', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  stubMetadata(async () => new Response(gibs))
  const { map, appearance, sources, emit } = createMap()
  function Harness({ time, opacity = 0.73 }: { time: number; opacity?: number }) {
    const result = useImagery({ map, selection: { goes: opacity }, time, beforeId: 'borders' })
    return <output>{JSON.stringify(result)}</output>
  }
  const start = now - 3600_000
  const id = 'weather-studio-imagery-goes'
  const next = id + '-handoff'
  await act(async () => {
    view = create(<Harness time={start} />)
  })
  const initial = [...sources.keys()][0]
  const complete = (sourceId: string) => emit('sourcedata', { sourceId, isSourceLoaded: true, tile: {} })
  complete(initial)
  act(() => view.update(<Harness time={start - 600_000} />))
  const skipped = [...sources.keys()][1]
  expect(appearance.get(id)?.['raster-opacity']).toBe(0.73)
  expect(appearance.get(next)).toMatchObject({
    'raster-opacity': 0,
    'raster-opacity-transition': { duration: 0, delay: 0 },
  })
  act(() => view.update(<Harness time={start - 1200_000} opacity={0.41} />))
  expect(appearance.get(id)?.['raster-opacity']).toBe(0.41)
  expect(appearance.get(next)?.['raster-opacity']).toBe(0)
  expect(sources.size).toBe(2)
  expect(sources.has(skipped)).toBe(false)
  const active = [...sources.keys()][1]
  complete(skipped)
  emit('error', { sourceId: skipped })
  emit('sourcedata', { sourceId: active, isSourceLoaded: true })
  emit('sourcedata', { sourceId: active, tile: {}, isSourceLoaded: false })
  expect(statuses().goes).toMatchObject({ state: 'loading', time: start - 1200_000, shown: { time: start } })
  expect(sources.has(initial)).toBe(true)
  complete(active)
  expect(appearance.has(id)).toBe(false)
  expect(appearance.get(next)?.['raster-opacity']).toBe(0.41)
  expect(statuses().goes).toMatchObject({ state: 'ready', time: start - 1200_000 })
  expect(statuses().goes?.shown).toBeUndefined()
  act(() => view.update(<Harness time={start} />))
  expect(sources.size).toBe(2)
  act(() => view.update(<Harness time={start - 1200_000} />))
  expect([...sources.keys()]).toEqual([active])
  expect(statuses().goes?.state).toBe('ready')
  act(() => view.update(<Harness time={start} />))
  act(() => view.update(<Harness time={start} opacity={0} />))
  expect(sources.size).toBe(0)
})

it('retains bounded tiles while panning away and back, even when the first frame begins outside', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  const conus = '<Layer><Name>conus_bref_qcd</Name><Dimension name="time">2026-12-29T18:57:04Z</Dimension></Layer>'
  stubMetadata(async () => new Response(conus))
  const { map, sources, intersects, emit } = createMap()
  function Harness() {
    const result = useImagery({ map, selection: { nexrad: 0.9 }, time: null, beforeId: 'borders' })
    return <output>{JSON.stringify(result)}</output>
  }
  intersects.mockReturnValue(false)
  await act(async () => {
    view = create(<Harness />)
  })
  const sourceId = [...sources.keys()][0]
  emit('idle')
  expect(statuses().nexrad?.state).toBe('unavailable')
  intersects.mockReturnValue(true)
  emit('moveend')
  expect(statuses().nexrad?.state).toBe('loading')
  emit('sourcedata', { sourceId, isSourceLoaded: true, tile: {} })
  expect(statuses().nexrad?.state).toBe('ready')
  intersects.mockReturnValue(false)
  emit('moveend')
  expect(statuses().nexrad?.state).toBe('unavailable')
  intersects.mockReturnValue(true)
  emit('moveend')
  expect(statuses().nexrad?.state).toBe('ready')
  expect([...sources.keys()]).toEqual([sourceId])
})

it('uses the daily VIIRS aerosol classification and never blends categories at the edges of a plume', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  stubMetadata(async () => new Response('<Domain>2023-02-25/2026-12-28/P1D</Domain>'))
  const { map, sources, appearance } = createMap()
  function Harness() {
    const result = useImagery({ map, selection: { 'aerosol-type': 0.9 }, time: null, beforeId: 'borders' })
    return <output>{JSON.stringify(result)}</output>
  }
  await act(async () => {
    view = create(<Harness />)
  })
  expect([...sources.values()][0].tiles![0]).toContain(
    '/VIIRS_NOAA21_Aerosol_Type_Deep_Blue_Land_Ocean/default/2026-12-28/GoogleMapsCompatible_Level6/',
  )
  expect(appearance.get('weather-studio-imagery-aerosol-type')?.['raster-resampling']).toBe('nearest')
})

it('lists land observations independently and computes pass age from the drawn sensor day', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  stubMetadata(async (url) => new Response(`<Domain>2026-03-02/2026-12-${url.includes('L30') ? 27 : 26}/P1D</Domain>`))
  const { map, emit, sources } = createMap()
  function Harness({ clock }: { clock?: 'hls-l30' | 'hls-s30' }) {
    const result = useImagery({
      map,
      selection: { 'hls-l30': 1, 'hls-s30': 1 },
      time: null,
      clock,
      beforeId: 'borders',
    })
    return <output>{JSON.stringify(result)}</output>
  }
  await act(async () => {
    view = create(<Harness />)
  })
  for (const sourceId of sources.keys()) emit('sourcedata', { sourceId, tile: {}, isSourceLoaded: true })
  expect(statuses()['hls-l30']?.passAgeDays).toBe(2)
  expect(statuses()['hls-s30']?.passAgeDays).toBe(3)
  act(() => view.update(<Harness clock="hls-l30" />))
  expect(statuses()['hls-s30']?.state).toBe('unavailable')
  expect(sources.size).toBe(1)
  act(() => view.update(<Harness clock="hls-s30" />))
  expect(statuses()['hls-l30']).toMatchObject({
    state: 'loading',
    passAgeDays: 2,
    shown: { time: Date.UTC(2026, 11, 27) },
  })
  const incoming = [...sources.keys()].find((id) => id.includes('hls-l30-handoff'))
  emit('sourcedata', { sourceId: incoming, tile: {}, isSourceLoaded: true })
  expect(statuses()['hls-l30']).toMatchObject({ state: 'ready', passAgeDays: 3, time: Date.UTC(2026, 11, 26) })
})

it('keeps overlay order across out-of-order responses and clears obsolete imagery on failed refresh', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  let deliver!: (response: Response) => void
  const fetcher = vi
    .fn()
    .mockReturnValueOnce(
      new Promise((resolve) => {
        deliver = resolve
      }),
    )
    .mockResolvedValueOnce(new Response(gibs))
    .mockResolvedValue(new Response(null, { status: 503 }))
  stubMetadata(fetcher)
  const { map, layers, sources } = createMap()
  function Harness({ refreshKey }: { refreshKey: number }) {
    const result = useImagery({
      map,
      time: null,
      selection: { goes: 0.75, imerg: 0.9 },
      refreshKey,
      beforeId: 'borders',
    })
    return <output>{JSON.stringify(result)}</output>
  }
  await act(async () => {
    view = create(<Harness refreshKey={1} />)
  })
  expect(layers[0]).toBe('weather-studio-imagery-imerg')
  await act(async () => {
    deliver(new Response(gibs))
  })
  expect(layers).toEqual(['weather-studio-imagery-goes', 'weather-studio-imagery-imerg', 'borders', 'places'])
  expect(sources.size).toBe(2)
  await act(async () => view.update(<Harness refreshKey={2} />))
  expect(sources.size).toBe(0)
  expect(statuses().goes).toMatchObject({ state: 'error', time: null, times: [] })
  expect(statuses().imerg).toMatchObject({ state: 'error', time: null, times: [] })
  expect(fetcher).toHaveBeenCalledTimes(4)
})

it('labels the actual valid hour and model cycle throughout a replacement, even when only the run changes', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  const capabilities = (run: number) =>
    new Response(`<Layer><Name>GDPS_15km_AirTemp_2m</Name>
      <Dimension name="reference_time" default="2026-12-29T${run}:00:00Z">2026-12-29T${run}:00:00Z</Dimension>
      <Dimension name="time">2026-12-29T17:00:00Z/2026-12-29T21:00:00Z/PT1H</Dimension>
      </Layer>`)
  let deliver!: (value: Response) => void
  stubMetadata(
    vi
      .fn()
      .mockResolvedValueOnce(capabilities(12))
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          deliver = resolve
        }),
      ),
  )
  const { map, sources, emit } = createMap()
  const selection = { 'gdps-temperature': 0.74 }
  function Harness({ refreshKey }: { refreshKey: number }) {
    const result = useImagery({ map, selection, time: now, refreshKey, beforeId: 'borders' })
    return (
      <>
        <ImageryControls
          selection={selection}
          clock="gdps-temperature"
          statuses={result}
          onChange={vi.fn()}
          onClockChange={vi.fn()}
          onRefresh={vi.fn()}
        />
        <output>{JSON.stringify(result)}</output>
      </>
    )
  }
  await act(async () => {
    view = create(<Harness refreshKey={0} />)
  })
  const first = [...sources.keys()][0]
  emit('sourcedata', { sourceId: first, tile: {}, isSourceLoaded: true })
  act(() => view.update(<Harness refreshKey={1} />))
  expect([...sources.keys()]).toEqual([first])
  await act(async () => deliver(capabilities(18)))
  expect(statuses()['gdps-temperature']).toMatchObject({
    state: 'loading',
    time: now,
    run: now - 3600_000,
    shown: { time: now, run: now - 7 * 3600_000 },
  })
  const modelRun = () =>
    view.root
      .findAllByType('p')
      .map((p) => p.children.join(''))
      .find((s) => s.startsWith('Model run'))
  expect(modelRun()).toContain('12:00Z')
  const second = [...sources.keys()][1]
  expect(new URL(sources.get(second)!.tiles![0]).searchParams.get('DIM_REFERENCE_TIME')).toContain('18:00:00Z')
  emit('sourcedata', { sourceId: second, tile: {}, isSourceLoaded: true })
  expect(modelRun()).toContain('18:00Z')
  expect(statuses()['gdps-temperature']?.shown).toBeUndefined()
  expect([...sources.keys()]).toEqual([second])
})

it('preserves other opacities and only switches the clock on an explicit timeline click', () => {
  const onChange = vi.fn()
  const onClockChange = vi.fn()
  const props = { onChange, onClockChange, statuses: {}, onRefresh: vi.fn() }
  act(() => {
    view = create(<ImageryControls {...props} selection={{}} clock={null} />)
  })
  act(() => view.root.findByType('select').props.onChange({ target: { value: 'goes' } }))
  expect(onClockChange).not.toHaveBeenCalled()
  expect(onChange).toHaveBeenCalledWith({ goes: 0.72 })
  act(() => view.update(<ImageryControls {...props} selection={{ goes: 0.72, smoke: 0.5 }} clock="goes" />))
  act(() =>
    view.root
      .findAllByType('input')
      .find((node) => node.props['aria-label'] === 'NOAA HMS Visible smoke opacity')!
      .props.onChange({ target: { value: '35' } }),
  )
  expect(onChange).toHaveBeenLastCalledWith({ goes: 0.72, smoke: 0.35 })
  act(() =>
    view.root
      .findAllByType('button')
      .find((node) => node.props['aria-label'] === 'Remove NASA GIBS GOES-West · infrared')!
      .props.onClick(),
  )
  expect(onClockChange).not.toHaveBeenCalled()
  expect(onChange).toHaveBeenLastCalledWith({ smoke: 0.5 })
  act(() =>
    view.root
      .findAllByType('button')
      .find((node) => node.props['aria-label'] === 'Use NOAA HMS Visible smoke timeline')!
      .props.onClick(),
  )
  expect(onClockChange).toHaveBeenCalledWith('smoke')
})

it('uses the master observation time for other layers even before the first seek', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  stubMetadata(
    vi.fn(async (url) => new Response(url.includes('IMERG') ? '<Domain>2026-12-29T17:30:00Z</Domain>' : gibs)),
  )
  function Harness() {
    const result = useImagery({ map: null, selection: { goes: 0.72, imerg: 0.9 }, clock: 'imerg', time: null })
    return <output>{JSON.stringify(result)}</output>
  }
  await act(async () => {
    view = create(<Harness />)
  })
  expect(statuses().imerg?.time).toBe(now - 90 * 60_000)
  expect(statuses().goes?.time).toBe(statuses().imerg?.time)
})

it('holds a faster secondary layer until the master publishes and removes it when the master fails', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  let resolveMaster!: (response: Response) => void
  stubMetadata(
    vi.fn(async (url: string) =>
      url.includes('IMERG')
        ? new Promise<Response>((resolve) => {
            resolveMaster = resolve
          })
        : new Response(gibs),
    ),
  )
  const { map, sources } = createMap()
  function Harness({ refreshKey = 0, time = null }: { refreshKey?: number; time?: number | null }) {
    const result = useImagery({ map, selection: { goes: 0.72, imerg: 0.9 }, clock: 'imerg', time, refreshKey })
    return <output>{JSON.stringify(result)}</output>
  }
  await act(async () => {
    view = create(<Harness />)
  })
  expect(sources.size).toBe(0)
  expect(statuses().goes?.time).toBeNull()
  await act(async () => resolveMaster(new Response('<Domain>2026-12-29T17:00:00Z/2026-12-29T17:30:00Z/PT30M</Domain>')))
  expect(sources.size).toBe(2)
  expect([...sources.values()].every((source) => source.tiles?.[0].includes('17:30:00Z'))).toBe(true)
  await act(async () => view.update(<Harness time={now - 4 * 3600000} />))
  expect([...sources.values()].every((source) => source.tiles?.[0].includes('17:00:00Z'))).toBe(true)
  await act(async () => view.update(<Harness refreshKey={1} />))
  await act(async () => resolveMaster(new Response(null, { status: 503 })))
  expect(sources.size).toBe(0)
  expect(statuses().goes?.state).toBe('unavailable')
  expect(statuses().imerg?.state).toBe('error')
})

it('retains metadata while the map style starts and when the canvas changes', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  const fetcher = vi.fn(async () => new Response(gibs))
  stubMetadata(fetcher)
  const first = createMap(),
    second = createMap()
  function Harness({ map }: { map: MapLibreMap | null }) {
    const result = useImagery({ map, selection: { goes: 0.9 }, time: null })
    return <output>{JSON.stringify(result)}</output>
  }
  await act(async () => {
    view = create(<Harness map={null} />)
  })
  expect(statuses().goes?.time).toBe(now - 3600000)
  await act(async () => view.update(<Harness map={first.map} />))
  expect(first.sources.size).toBe(1)
  await act(async () => view.update(<Harness map={second.map} />))
  expect(second.sources.size).toBe(1)
  expect(first.sources.size).toBe(0)
  expect(fetcher).toHaveBeenCalledTimes(1)
})

it('draws the requested Meteosat polygons and cell labels only for their UTC scan', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  const time = '2026-12-29T18:45:00Z'
  const earlier = '2026-12-29T18:30:00Z'
  const capabilities = `<Layer><Name>msg_fes:rdt</Name><Dimension name="time">${earlier},${time}</Dimension></Layer>`
  const cell = (stage: string, bt: number, time: string) => ({
    type: 'Feature',
    id: stage,
    geometry: {
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [0, 0],
            [0, 1],
            [1, 0],
            [0, 0],
          ],
        ],
      ],
    },
    properties: {
      time,
      point: { type: 'Point', coordinates: [0.2, 0.3] },
      PhaseLife: stage,
      BTmin: bt,
      BTmoy: -9999,
      CTPressure: 142,
    },
  })
  const detections = {
    type: 'FeatureCollection',
    features: [cell('Growing', -63.3, time), cell('Decaying', -72, time), cell('Growing', -61, earlier)],
  }
  let deliver!: (response: Response) => void
  const requests = vi
    .fn()
    .mockResolvedValueOnce(new Response(capabilities))
    .mockResolvedValueOnce(Response.json(detections))
    .mockImplementationOnce(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new Error('Cancelled')))),
    )
    .mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        deliver = resolve
      }),
    )
  vi.stubGlobal('fetch', requests)
  const { map, layers, sources, emit, paint, appearance } = createMap()
  function Harness({ opacity, at = null }: { opacity: number; at?: number | null }) {
    const result = useImagery({ time: at, map, selection: { 'convective-cells': opacity }, beforeId: 'borders' })
    return <output>{JSON.stringify(result)}</output>
  }
  await act(async () => {
    view = create(<Harness opacity={0.8} />)
  })
  const id = 'weather-studio-imagery-convective-cells'
  expect(layers).toEqual([id, id + '-outlines', id + '-labels', 'borders', 'places'])
  expect(new URL(requests.mock.calls[1][0]).searchParams.get('CQL_FILTER')).toBe('time=' + time)
  emit('idle')
  const status = statuses()['convective-cells']
  expect(status?.state).toBe('ready')
  expect(status?.cells).toHaveLength(2)
  expect(status?.cells?.[0]).toMatchObject({ phase: 'Decaying', minimum: -72, pressure: 142, mean: null })
  expect(status?.cells?.[1]).toMatchObject({ phase: 'Growing', minimum: -63.3 })
  act(() => view.update(<Harness opacity={0.6} />))
  expect(paint).toHaveBeenCalledWith(id + '-labels', 'text-opacity', 0.6)
  expect(requests).toHaveBeenCalledTimes(2)
  act(() => view.update(<Harness opacity={0.6} at={Date.parse(earlier)} />))
  expect(sources.size).toBe(1)
  await act(async () => view.update(<Harness opacity={0.6} />))
  expect(requests.mock.calls[2][1].signal.aborted).toBe(true)
  expect(requests).toHaveBeenCalledTimes(3)
  expect(statuses()['convective-cells']?.state).toBe('ready')
  act(() => view.update(<Harness opacity={0.6} at={Date.parse(earlier)} />))
  expect(statuses()['convective-cells']).toMatchObject({
    state: 'loading',
    time: Date.parse(earlier),
    shown: { time: Date.parse(time) },
    cells: status?.cells,
  })
  await act(async () => deliver(Response.json(detections)))
  expect(statuses()['convective-cells']?.cells).toHaveLength(2)
  expect(sources.size).toBe(2)
  expect(appearance.get(id + '-handoff-labels')?.['text-opacity']).toBe(0)
  emit('idle')
  expect(sources.size).toBe(1)
  expect(statuses()['convective-cells']?.cells).toHaveLength(1)
  expect(statuses()['convective-cells']?.cells?.[0]?.minimum).toBe(-61)
  expect(appearance.get(id + '-handoff-labels')?.['text-opacity']).toBe(0.6)
  act(() => view.update(<Harness opacity={0} />))
  expect(layers).toEqual(['borders', 'places'])
  expect(sources.size).toBe(0)
})
