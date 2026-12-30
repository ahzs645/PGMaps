import { readFileSync } from 'node:fs'
import type { Map as MapLibre } from 'maplibre-gl'
import { useState } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import type { QuakeHours } from './catalog'
import { EarthquakePanel } from './EarthquakePanel'
import { HazardsPanel } from './HazardsPanel'
import { PLATE_CREDIT } from './earthquakeContext'
import { FAULT_CREDIT, FAULT_SOURCE, FAULT_URL } from './faultSections'
import { CWFIS_CITATION } from './fireDanger'
import { getHazardStamp, sourceId } from './layers'
import { TROPICAL_REPLAY_TIMES } from './milton'
import { HOUR } from './records'
import { useHazards } from './useHazards'

// Exercise the select contract in Node without mounting the Radix popover.
vi.mock('@/components/ui/styled-select', async (actual) => ({
  ...(await actual<typeof import('@/components/ui/styled-select')>()),
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))

const now = Date.UTC(2026, 11, 29, 19)
let view: ReactTestRenderer

afterEach(() => {
  act(() => view?.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function testMap(moving = false) {
  const sources = new Map<string, GeoJSON.FeatureCollection>()
  const refs = new Map<string, { setData(data: GeoJSON.FeatureCollection): void }>()
  const layers = new Set<string>()
  const events = new Map<string, (event?: unknown) => void>()
  const map = {
    isMoving: () => moving,
    getContainer: () => ({ clientWidth: 1000, clientHeight: 700 }),
    project: ([lon]: [number, number]) => ({ x: 500 + (lon + 84.5) * 30, y: 350 }),
    easeTo: vi.fn(),
    fitBounds: vi.fn(),
    getStyle: () => ({}),
    on: (event: string, cb: (event?: unknown) => void) => events.set(event, cb),
    once: (event: string, cb: (event?: unknown) => void) => events.set(event, cb),
    queryRenderedFeatures: vi.fn(() => {
      const source = sourceId('earthquakes')
      const feature = sources.get(source)?.features[0]
      return feature ? [{ source, properties: feature.properties }] : []
    }),
    off: (event: string) => events.delete(event),
    getSource: (id: string) => (sources.has(id) ? refs.get(id) : undefined),
    addSource: (id: string, source: { data: GeoJSON.FeatureCollection }) => {
      refs.set(id, { setData: (data) => sources.set(id, data) })
      sources.set(id, source.data)
    },
    removeSource: (id: string) => {
      refs.delete(id)
      sources.delete(id)
    },
    getLayer: (id: string) => (layers.has(id) ? { id } : undefined),
    addLayer: ({ id }: { id: string }, before?: string) => {
      const above = before ? [...layers].slice([...layers].indexOf(before)) : []
      above.forEach((name) => layers.delete(name))
      layers.add(id)
      above.forEach((name) => layers.add(name))
    },
    removeLayer: (id: string) => layers.delete(id),
  }
  return { map: map as unknown as MapLibre, events, sources, layers, query: map.queryRenderedFeatures }
}

it('moves archived wind sectors with the clock and cleans up after a style switch without network', () => {
  const { map, sources, layers, events } = testMap()
  const fetch = vi.fn()
  const controls = { ensemble: false, setFollow: vi.fn(), setEnsemble: vi.fn() }
  vi.stubGlobal('fetch', fetch)
  function Harness({ index, follow = true }: { index: number; follow?: boolean }) {
    const { replay } = useHazards({
      map,
      enabled: ['hurricanes', 'tropical-axes'],
      time: TROPICAL_REPLAY_TIMES[index],
      tropicalReplay: true,
      stormControls: { ...controls, follow },
    })
    return <button onClick={() => replay.fit(true)} />
  }
  act(() => {
    view = create(<Harness index={0} />)
  })
  const source = sourceId('hurricanes')
  const sectors = () => sources.get(source)!.features.filter((f) => f.geometry.type === 'Polygon')
  expect(layers.has(source + '-areas')).toBe(true)
  expect(sectors()).toHaveLength(3)
  expect(map.easeTo).not.toHaveBeenCalled()
  act(() => view.update(<Harness index={8} />))
  expect(map.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [-60.6, 31.8] }))
  expect(sectors()).toHaveLength(1)
  sources.clear()
  layers.clear()
  act(() => events.get('style.load')!())
  expect(sectors()).toHaveLength(1)
  act(() => view.root.findByType('button').props.onClick())
  expect(controls.setFollow).toHaveBeenCalledWith(false)
  expect(map.fitBounds).toHaveBeenCalledWith([-140, 7.5, -17, 31.8], expect.objectContaining({ duration: 450 }))
  act(() => view.update(<Harness index={7} follow={false} />))
  expect(map.easeTo).toHaveBeenCalledTimes(1)
  act(() => view.update(<Harness index={7} follow />))
  expect(map.easeTo).toHaveBeenCalledTimes(2)
  expect(fetch).not.toHaveBeenCalled()
  act(() => view.unmount())
  expect(sources.size + layers.size + events.size).toBe(0)
})

it('keeps GEFS optional and updates its positions and credits on the Milton clock', async () => {
  const { map, sources } = testMap()
  const tracks = readFileSync(new URL('./milton-gefs.json', import.meta.url))
  const fetch = vi.fn().mockRejectedValueOnce(new TypeError('offline'))
  fetch.mockImplementation(async () => new Response(tracks))
  const controls = { follow: true, setFollow: vi.fn(), setEnsemble: vi.fn() }
  vi.stubGlobal('fetch', fetch)
  function Harness({ index, ensemble = false }: { index: number; ensemble?: boolean }) {
    const { replay, statuses } = useHazards({
      map,
      enabled: ['hurricanes'],
      time: null,
      replayTime: TROPICAL_REPLAY_TIMES[index],
      tropicalReplay: true,
      stormControls: { ...controls, ensemble },
    })
    return (
      <button
        data-valid={replay.ensembleTime}
        data-failed={replay.ensembleFailed}
        title={statuses.hurricanes?.credit}
        onClick={() => replay.setEnsemble(!replay.ensemble)}
      />
    )
  }
  act(() => {
    view = create(<Harness index={0} />)
  })
  const button = () => view.root.findByType('button').props
  const points = () =>
    sources.get(sourceId('hurricanes'))!.features.filter((f) => f.geometry.type === 'Point' && f.properties?.ensemble)
  expect(points()).toHaveLength(0)
  act(() => button().onClick())
  expect(controls.setEnsemble).toHaveBeenCalledWith(true)
  expect(points()).toHaveLength(0)
  expect(fetch).not.toHaveBeenCalled()
  await act(async () => view.update(<Harness index={0} ensemble />))
  await vi.waitFor(() => expect(button()['data-failed']).toBe(true))
  expect(points()).toHaveLength(0)
  expect(button().title).not.toContain('GEFS')
  // Off and on again retries.
  act(() => view.update(<Harness index={0} />))
  expect(button()['data-failed']).toBe(false)
  await act(async () => view.update(<Harness index={0} ensemble />))
  await vi.waitFor(() => expect(points()).toHaveLength(32))
  expect(button().title).toContain('GEFS')
  expect(button()['data-valid']).toBe(Date.UTC(2024, 9, 8, 12))
  act(() => view.update(<Harness index={8} ensemble />))
  expect(points().find((f) => f.properties?.ensemble === 'mean')?.geometry).toEqual({
    type: 'Point',
    coordinates: [-65.2, 32.6],
  })
  expect(button()['data-valid']).toBe(Date.UTC(2024, 9, 13, 12))
  act(() => button().onClick())
  expect(controls.setEnsemble).toHaveBeenLastCalledWith(false)
  act(() => view.update(<Harness index={8} />))
  expect(points()).toHaveLength(0)
  expect(button().title).not.toContain('GEFS')
  expect(map.easeTo).toHaveBeenCalledTimes(1)
  // The archived tracks are read once and kept.
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('cancels a pending follow when restoring a scene with both storm controls disabled', () => {
  const { map, events } = testMap(true)
  const actions = { setFollow: vi.fn(), setEnsemble: vi.fn() }
  function Harness({ enabled }: { enabled: boolean }) {
    const { replay } = useHazards({
      map,
      enabled: ['hurricanes'],
      tropicalReplay: true,
      time: TROPICAL_REPLAY_TIMES[8],
      stormControls: { ...actions, follow: enabled, ensemble: enabled },
    })
    return <output>{[replay.follow, replay.ensemble].join(',')}</output>
  }
  act(() => {
    view = create(<Harness enabled />)
  })
  expect(events.has('moveend')).toBe(true)
  expect(view.root.findByType('output').children).toEqual(['true,true'])
  act(() => view.update(<Harness enabled={false} />))
  expect(events.has('moveend')).toBe(false)
  expect(view.root.findByType('output').children).toEqual(['false,false'])
  expect(map.easeTo).not.toHaveBeenCalled()
  expect(actions.setFollow).not.toHaveBeenCalled()
  expect(actions.setEnsemble).not.toHaveBeenCalled()
})

it('reads the fire danger relay on demand, holds its own date, and credits the map source', async () => {
  vi.useFakeTimers()
  const { map, sources } = testMap()
  const add = vi.spyOn(map, 'addSource')
  const feature = {
    properties: { FID: 1, GRIDCODE: 3, Updated: '2026-12-08 21:00:15' },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [-123, 51],
          [-123, 52],
          [-120, 52],
          [-123, 51],
        ],
      ],
    },
  }
  const fetch = vi.fn().mockImplementation(async () => Response.json({ features: [feature] }))
  vi.stubGlobal('fetch', fetch)
  function Harness({ active, time }: { active: boolean; time: number | null }) {
    const enabled = active ? ['fire-danger' as const] : []
    const { earthquakes, statuses, refresh } = useHazards({ map, enabled, time })
    return (
      <HazardsPanel
        earthquakes={earthquakes}
        statuses={statuses}
        enabled={enabled}
        onRefresh={refresh}
        quakeHours={168}
        onQuakeHoursChange={vi.fn()}
        minMagnitude={2.5}
        tornadoOnly={false}
        tropicalReplay={false}
        onMinMagnitudeChange={vi.fn()}
        onTornadoOnlyChange={vi.fn()}
        onTropicalReplayChange={vi.fn()}
        onChange={vi.fn()}
      />
    )
  }
  act(() => {
    view = create(<Harness active={false} time={null} />)
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100)
  })
  expect(fetch).not.toHaveBeenCalled()
  act(() => view.update(<Harness active time={null} />))
  await act(async () => {
    await vi.advanceTimersByTimeAsync(61 * 60_000)
  })
  const source = sourceId('fire-danger')
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch.mock.calls[0][0]).toContain('outFields=FID%2CGRIDCODE%2CUpdated')
  expect(add).toHaveBeenCalledWith(
    source,
    expect.objectContaining({ attribution: expect.stringContaining(CWFIS_CITATION) }),
  )
  const areas = sources.get(source)
  expect(areas?.features[0].properties?.color).toBe('#E0A000')
  act(() => view.update(<Harness active time={TROPICAL_REPLAY_TIMES[0]} />))
  expect(sources.get(source)).toBe(areas)
  const output = JSON.stringify(view.toJSON())
  expect(output).toContain('2026-12-08')
  expect(output).toContain('Very High')
  expect(output).toContain('January 2027')
  const button = (label: string) =>
    view.root
      .findAllByType('button')
      .find((node) => node.children.some((s) => typeof s === 'string' && s.includes(label)))!
  act(() => button('View rated areas').props.onClick())
  expect(map.fitBounds).toHaveBeenCalledWith([-123, 51, -120, 52], expect.anything())
  await act(async () => {
    button('Refresh feeds').props.onClick()
  })
  expect(fetch).toHaveBeenCalledTimes(2)
  act(() => view.update(<Harness active={false} time={null} />))
  expect(sources.has(source)).toBe(false)
})

it('reads MET Norway with a simple GET on demand and fits to the returned alert geometry', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  const { map, sources } = testMap()
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () =>
    Response.json({
      lang: 'en',
      lastChange: now,
      features: [
        {
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [5, 58],
                [5, 61],
                [7, 58],
                [5, 58],
              ],
            ],
          },
          properties: { status: 'Actual', type: 'Alert', event: 'Snow', riskMatrixColor: 'Yellow' },
          when: { interval: [now, now + 3600000] },
        },
      ],
    }),
  )
  vi.stubGlobal('fetch', fetch)
  function Harness() {
    const { statuses, refresh } = useHazards({ map, enabled: ['warnings-no'], time: null })
    const status = statuses['warnings-no']
    return <button onClick={status?.fit} onDoubleClick={refresh} title={status?.credit} />
  }
  act(() => {
    view = create(<Harness />)
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(11 * 60000)
  })
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch.mock.calls[0][0]).toBe('https://api.met.no/weatherapi/metalerts/2.0/current.json?lang=en')
  expect(fetch.mock.calls[0][1]).toEqual({ signal: expect.any(AbortSignal) })
  expect(sources.get(sourceId('warnings-no'))?.features).toHaveLength(1)
  const button = view.root.findByType('button')
  expect(button.props.title).toContain('creativecommons.org/licenses/by/4.0')
  act(() => button.props.onClick())
  expect(map.fitBounds).toHaveBeenCalledWith([5, 58, 7, 61], expect.any(Object))
  await act(async () => button.props.onDoubleClick())
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('filters without refetching, removes stale layers on failure and cancels superseded reads', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  const { map, sources } = testMap()
  const response = () =>
    Response.json({
      metadata: { generated: now },
      features: [3, 4].map((mag) => ({
        geometry: { type: 'Point', coordinates: [-126 + mag, 54, 20] },
        properties: { time: now, mag },
      })),
    })
  let settle!: (value: Response) => void
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(response())
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settle = resolve
        }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', fetch)
  function Harness({ min }: { min: number }) {
    const { refresh, statuses } = useHazards({ map, enabled: ['earthquakes'], time: null, minMagnitude: min })
    return <button onClick={refresh}>{statuses.earthquakes?.state}</button>
  }
  act(() => {
    view = create(<Harness min={2.5} />)
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1)
  })
  const source = sourceId('earthquakes')
  expect(sources.get(source)?.features).toHaveLength(2)
  act(() => view.update(<Harness min={4} />))
  expect(sources.get(source)?.features).toHaveLength(1)
  expect(fetch).toHaveBeenCalledTimes(1)
  act(() => view.root.findByType('button').props.onClick())
  expect(sources.has(source)).toBe(false)
  await act(async () => view.root.findByType('button').props.onClick())
  expect(fetch.mock.calls[1][1]?.signal?.aborted).toBe(true)
  await act(async () => {
    settle(response())
  })
  expect(view.root.findByType('button').children).toEqual(['error'])
  expect(sources.size).toBe(0)
  act(() => view.unmount())
  expect(vi.getTimerCount()).toBe(0)
})

it('keeps late alert polygons below points and discards reports on disable', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  const { map, layers, sources } = testMap()
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        features: [
          {
            geometry: { type: 'Point', coordinates: [-123, 49, 1] },
            properties: { time: now, mag: 4 },
          },
        ],
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        features: [
          {
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [-123, 49],
                  [-123, 50],
                  [-124, 49],
                  [-123, 49],
                ],
              ],
            },
            properties: { alert_name_en: 'Rain', publication_datetime: now, expiration_datetime: now + 60000 },
          },
        ],
      }),
    )
  vi.stubGlobal('fetch', fetch)
  function Harness({ alerts }: { alerts: boolean }) {
    const { statuses } = useHazards({
      map,
      time: null,
      enabled: alerts ? ['earthquakes', 'warnings-ca'] : ['earthquakes'],
    })
    return <span>{statuses['warnings-ca']?.state}</span>
  }
  act(() => {
    view = create(<Harness alerts={false} />)
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1)
  })
  act(() => view.update(<Harness alerts />))
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1)
  })
  const warnings = sourceId('warnings-ca')
  expect([...layers][0]).toBe(warnings + '-areas')
  expect(sources.has(warnings)).toBe(true)
  act(() => view.update(<Harness alerts={false} />))
  act(() => view.update(<Harness alerts />))
  expect(sources.has(warnings)).toBe(false)
  expect(view.root.findByType('span').children).toEqual(['loading'])
})

it('updates the map, inspection, event count and export credit from one USGS response', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  const { map, events, sources, query } = testMap()
  const source = sourceId('earthquakes')
  const fetch = vi.fn().mockResolvedValue(
    Response.json({
      metadata: { generated: now },
      features: [48, 2, 0.5].map((age, i) => ({
        id: 'eq' + i,
        geometry: { type: 'Point', coordinates: [-125, 45, 10] },
        properties: { time: now - age * HOUR, mag: 3 + i },
      })),
    }),
  )
  vi.stubGlobal('fetch', fetch)
  function Harness() {
    const [quakeHours, setQuakeHours] = useState<QuakeHours>(168)
    const { earthquakes, statuses, refresh } = useHazards({ map, enabled: ['earthquakes'], time: null, quakeHours })
    return (
      <>
        <output>
          {statuses.earthquakes?.count} · {statuses.earthquakes?.credit}
        </output>
        <HazardsPanel
          earthquakes={earthquakes}
          statuses={statuses}
          enabled={['earthquakes']}
          quakeHours={quakeHours}
          onQuakeHoursChange={setQuakeHours}
          onRefresh={refresh}
          minMagnitude={2.5}
          onMinMagnitudeChange={vi.fn()}
          tornadoOnly={false}
          tropicalReplay={false}
          onTornadoOnlyChange={vi.fn()}
          onTropicalReplayChange={vi.fn()}
          onChange={vi.fn()}
        />
      </>
    )
  }
  act(() => {
    view = create(<Harness />)
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1)
  })
  const select = () => view.root.findByProps({ 'aria-label': 'Select earthquake' })
  const pickRange = (index: number) => {
    const group = view.root.findByProps({ 'aria-label': 'Earthquake time range' })
    act(() => group.findAllByType('button')[index].props.onClick())
  }
  expect(sources.get(source)?.features).toHaveLength(3)
  act(() => events.get('click')!({ point: { x: 300, y: 200 }, preventDefault: vi.fn() }))
  expect(select().props.value).toBe('eq0')
  expect(sources.has('weather-studio-selected-quake')).toBe(true)
  const oldMarker = { source, properties: sources.get(source)!.features[0].properties }
  pickRange(1)
  expect(sources.get(source)?.features).toHaveLength(2)
  expect(select().props.value).toBe('')
  expect(sources.has('weather-studio-selected-quake')).toBe(false)
  // A worker can return an old map hit while re-tiling the reduced event set.
  query.mockReturnValueOnce([oldMarker])
  const preventDefault = vi.fn()
  act(() => events.get('click')!({ point: { x: 300, y: 200 }, preventDefault }))
  expect(preventDefault).not.toHaveBeenCalled()
  pickRange(0)
  expect(sources.get(source)?.features).toHaveLength(1)
  expect(select().findAllByType('option')).toHaveLength(2)
  expect(JSON.stringify(view.toJSON())).toContain('1 h through 2026-12-29 19:00 UTC')
  expect(view.root.findByType('output').children.join('')).toBe('1 · USGS · M2.5+ · 1 h')
  pickRange(2)
  expect(select().props.value).toBe('')
  expect(sources.get(source)?.features).toHaveLength(3)
  expect(fetch).toHaveBeenCalledOnce()
})

it('opens earthquake details from an actual layer hit and clears selection when filtered', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  const { map, events } = testMap()
  const press = vi.fn(),
    preventDefault = vi.fn()
  const fetch = vi.fn().mockResolvedValue(
    Response.json({
      features: [
        {
          id: 'us-test-1',
          geometry: { type: 'Point', coordinates: [-125, 45, 10] },
          properties: { mag: 4, time: now },
        },
      ],
    }),
  )
  vi.stubGlobal('fetch', fetch)
  function Harness({ min }: { min: number }) {
    const { earthquakes } = useHazards({
      map,
      enabled: ['earthquakes'],
      time: null,
      minMagnitude: min,
      onSelectEarthquake: press,
    })
    return <span>{earthquakes.selected?.eventId}</span>
  }
  act(() => {
    view = create(<Harness min={2.5} />)
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1)
  })
  act(() => events.get('click')!({ point: { x: 300, y: 200 }, preventDefault }))
  expect(press).toHaveBeenCalledOnce()
  expect(preventDefault).toHaveBeenCalledOnce()
  expect(view.root.findByType('span').children).toEqual(['us-test-1'])
  act(() => view.update(<Harness min={5} />))
  expect(view.root.findByType('span').children).toEqual([])
  act(() => view.update(<Harness min={2.5} />))
  expect(view.root.findByType('span').children).toEqual([])
})

it('keeps selected earthquake overlays and credits through Export, and removes them on clear', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  const { map, sources, events, layers, query } = testMap()
  const id = 'us-test-1'
  const quake = {
    id,
    properties: { time: now, mag: 5.8, types: ',shakemap,' },
    geometry: { type: 'Point', coordinates: [-125, 45, 10] },
  }
  const product = {
    status: 'UPDATE',
    updateTime: now,
    properties: { 'maxmmi-grid': '6.5', 'review-status': 'automatic' },
    contents: { 'download/cont_mi.json': { url: 'https://earthquake.usgs.gov/example/cont_mi.json' } },
  }
  const geometry = {
    type: 'LineString',
    coordinates: [
      [-126, 44],
      [-126, 46],
    ],
  }
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ features: [quake] }))
    .mockResolvedValueOnce(Response.json({ id, properties: { products: { shakemap: [product] } } }))
    .mockResolvedValueOnce(Response.json({ features: [{ geometry, properties: { value: 5, units: 'mmi' } }] }))
    .mockResolvedValueOnce(Response.json({ features: [{ geometry, properties: { Name: 'JF-NA' } }] }))
    .mockResolvedValueOnce(
      Response.json({
        features: [
          {
            geometry,
            properties: {
              SB_link: 'https://www.sciencebase.gov/catalog/item/655bebe7d34ee4b6e05cc19f',
              FaultID: '2827',
              FaultName: 'Birch Bay',
              State: 'WA',
              FaultDip: '60',
              Rake: '90',
              Proxy: 'No',
            },
          },
        ],
      }),
    )
  vi.stubGlobal('fetch', fetch)
  function Harness({ exporting = false }: { exporting?: boolean }) {
    const { earthquakes, statuses } = useHazards({ map, enabled: ['earthquakes'], time: null })
    return (
      <>
        {!exporting && <EarthquakePanel {...earthquakes} />}
        <output>{statuses.earthquakes?.credit}</output>
      </>
    )
  }
  const credit = () => view.root.findByType('output').children.join('')
  const radius = () => view.root.findByProps({ label: 'Profile radius' }).props
  act(() => {
    view = create(<Harness />)
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1)
  })
  expect(fetch).toHaveBeenCalledTimes(1)
  await act(async () => {
    events.get('click')!({ point: { x: 300, y: 200 }, preventDefault: vi.fn() })
  })
  await act(async () => {
    radius().onChange('500')
    view.root.findByProps({ label: 'Plate boundaries' }).props.onClick()
  })
  expect(JSON.stringify(view.toJSON())).toContain('Juan de Fuca and North America')
  expect(fetch).toHaveBeenCalledTimes(4)
  expect(sources.has(FAULT_SOURCE)).toBe(false)
  await act(async () => {
    view.root.findByProps({ label: 'Fault sections' }).props.onClick()
  })
  expect(fetch.mock.calls[4][0]).toBe(FAULT_URL)
  expect(JSON.stringify(view.toJSON())).toContain('Coverage near BC is limited')
  expect(layers.has(FAULT_SOURCE + '-line')).toBe(true)
  expect([...layers].indexOf(FAULT_SOURCE + '-line')).toBeLessThan(
    [...layers].indexOf(sourceId('earthquakes') + '-halo'),
  )
  expect(layers.has(FAULT_SOURCE + '-labels')).toBe(true)
  const fault = { source: FAULT_SOURCE, properties: { faultId: 2827 } }
  const source = sourceId('earthquakes')
  const marker = { source, properties: sources.get(source)!.features[0].properties }
  query.mockReturnValue([fault, marker])
  const click = { point: { x: 300, y: 200 }, preventDefault: vi.fn() }
  act(() => events.get('click')!(click))
  expect(click.preventDefault).toHaveBeenCalledOnce()
  expect(view.root.findByProps({ 'aria-label': 'Select earthquake' }).props.value).toBe(id)
  const overlays = [
    'weather-studio-selected-quake',
    'weather-studio-estimated-shaking',
    'weather-studio-plate-boundaries',
    FAULT_SOURCE,
  ]
  const before = overlays.map((name) => sources.get(name))
  before.forEach((source) => expect(source?.features.length).toBeGreaterThan(0))
  act(() => view.update(<Harness exporting />))
  expect(credit()).toContain(PLATE_CREDIT)
  expect(credit()).toContain('ShakeMap')
  expect(credit()).toContain(FAULT_CREDIT)
  overlays.forEach((name, index) => expect(sources.get(name)).toBe(before[index]))
  act(() => view.update(<Harness />))
  expect(radius().value).toBe('500')
  expect(fetch).toHaveBeenCalledTimes(5)
  act(() => view.root.findByProps({ clearLabel: 'Clear earthquake' }).props.onClear())
  expect([...sources.keys()]).toEqual([sourceId('earthquakes')])
  expect(credit()).toBe('USGS · M2.5+ · 7 d')
  expect([...layers].some((layer) => layer.startsWith(FAULT_SOURCE))).toBe(false)
  // A late map tile must not reopen a cleared section or suppress point inspection.
  query.mockReturnValue([fault])
  act(() => events.get('click')!(click))
  expect(click.preventDefault).toHaveBeenCalledOnce()
})

it('cancels a fault request if the selected earthquake disappears during loading', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  const { map, sources, events } = testMap()
  const quake = {
    id: 'us-test-3',
    properties: { time: now, mag: 4.8 },
    geometry: { type: 'Point', coordinates: [-122, 48, 10] },
  }
  let release: (response: Response) => void
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ features: [quake] }))
    .mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve
        }),
    )
  vi.stubGlobal('fetch', fetch)
  function Harness({ minMagnitude }: { minMagnitude: number }) {
    const { earthquakes } = useHazards({ map, enabled: ['earthquakes'], minMagnitude, time: null })
    return <EarthquakePanel {...earthquakes} />
  }
  act(() => {
    view = create(<Harness minMagnitude={2.5} />)
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1)
  })
  act(() => events.get('click')!({ point: { x: 300, y: 200 }, preventDefault: vi.fn() }))
  act(() => view.root.findByProps({ label: 'Fault sections' }).props.onClick())
  expect(fetch).toHaveBeenCalledTimes(2)
  act(() => view.update(<Harness minMagnitude={5} />))
  expect(fetch.mock.calls[1][1].signal.aborted).toBe(true)
  await act(async () => {
    release(Response.json({ features: [] }))
  })
  act(() => view.update(<Harness minMagnitude={2.5} />))
  expect(sources.has(FAULT_SOURCE)).toBe(false)
  expect(view.root.findAllByProps({ label: 'Fault sections' })).toHaveLength(0)
})

it('keeps retrospective analyses and optional wave motion distinct through the same Milton map sources', () => {
  const { map, sources } = testMap()
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const actions = { setConvergence: vi.fn(), setWaveMotion: vi.fn() }
  function Harness({ index, show = false }: { index: number; show?: boolean }) {
    const enabled: ('hurricanes' | 'tropical-axes')[] = ['hurricanes', 'tropical-axes']
    const { replay, statuses, earthquakes, refresh } = useHazards({
      map,
      enabled,
      time: TROPICAL_REPLAY_TIMES[index],
      tropicalReplay: true,
      stormControls: { ...actions, waveMotion: show, convergence: show },
    })
    return (
      <>
        <output>{statuses['tropical-axes']?.credit}</output>
        <HazardsPanel
          replay={replay}
          statuses={statuses}
          earthquakes={earthquakes}
          enabled={enabled}
          onChange={vi.fn()}
          quakeHours={168}
          onQuakeHoursChange={vi.fn()}
          minMagnitude={2.5}
          onMinMagnitudeChange={vi.fn()}
          onRefresh={refresh}
          tornadoOnly={false}
          onTornadoOnlyChange={vi.fn()}
          tropicalReplay
          onTropicalReplayChange={vi.fn()}
        />
      </>
    )
  }
  act(() => {
    view = create(<Harness index={0} />)
  })
  const source = sourceId('tropical-axes')
  const stamp = () => getHazardStamp(map.getSource(source))
  const credit = () => view.root.findByType('output').children.join('')
  expect(stamp()).toEqual({ asOf: Date.UTC(2024, 9, 8, 12, 5), motionEstimate: false })
  expect(credit()).toContain('Atlantic 2024-10-08 06:00 UTC')
  expect(JSON.stringify(view.toJSON())).not.toContain('NHC marine charts')
  act(() => {
    view.root.findByProps({ label: 'Wave motion' }).props.onClick()
    view.root.findByProps({ label: 'Wind convergence' }).props.onClick()
  })
  expect(actions.setWaveMotion).toHaveBeenCalledWith(true)
  expect(actions.setConvergence).toHaveBeenCalledWith(true)
  act(() => view.update(<Harness index={2} show />))
  expect(stamp()).toEqual({ asOf: Date.UTC(2024, 9, 9, 10, 5), motionEstimate: true })
  expect(getHazardStamp(map.getSource(sourceId('hurricanes')))?.asOf).toBe(TROPICAL_REPLAY_TIMES[2])
  expect(credit()).toContain('PGMaps experimental 6 h wave motion 2024-10-09 06:00 UTC')
  expect(credit()).toContain('Atlantic 2024-10-09 00:00 UTC')
  expect(sources.get(source)?.features.filter((x) => x.properties?.motionEstimate)).toHaveLength(6)
  act(() => view.update(<Harness index={7} show />))
  expect(stamp()).toEqual({ asOf: Date.UTC(2024, 9, 12, 10, 5), motionEstimate: false })
  expect(credit()).not.toContain('PGMaps experimental')
  expect(JSON.stringify(view.toJSON())).toContain('No estimate is shown')
  expect(fetch).not.toHaveBeenCalled()
})
