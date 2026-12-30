import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import type { Map as MapLibre } from 'maplibre-gl'
import { createElement, useState } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as jsonLoader from '@/lib/fetchJson'
import { SMOKE_LAYERS } from '@/maps/aqmap/lib/smokeLayers'
import { isSmokeSource, ModelledSmokePanel, parseModelledSmoke, useModelledSmoke, type SmokeSource } from './modelled'
import { parseNativePm25, parseVisibleSmoke } from './smokeArchives'

// Exercise the select contract in Node without mounting the Radix popover.
vi.mock('@/components/ui/styled-select', async (actual) => ({
  ...(await actual<typeof import('@/components/ui/styled-select')>()),
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))

const json = readFileSync(new URL('../../../../public/data/smoke/modelled.json', import.meta.url), 'utf8')
type Collection = Parameters<typeof parseModelledSmoke>[0]
const snapshot = (): Collection => JSON.parse(json)

function fakeMap() {
  const sources = new Set<string>()
  const map = {
    on: vi.fn(),
    off: vi.fn(),
    getStyle: () => ({}),
    getLayer: () => true,
    getSource: (id: string) => sources.has(id),
    addSource: vi.fn((id: string) => sources.add(id)),
    addLayer: vi.fn(),
    removeLayer: vi.fn(),
    removeSource: vi.fn((id: string) => sources.delete(id)),
    fitBounds: vi.fn(),
  }
  return { map, sources }
}

afterEach(() => vi.unstubAllGlobals())

describe('ECCC smoke forecast snapshot', () => {
  it('retains the source polygons, run and valid time of the checked-in AQMap file', () => {
    const data = snapshot()
    const archive = parseModelledSmoke(data)
    expect(archive.data).toBe(data)
    expect(archive.run).toBe(Date.UTC(2026, 5, 18, 12))
    expect(archive.valid).toBe(Date.UTC(2026, 5, 18, 14))
    expect(archive.message).toMatch(/Valid 18 Jun 2026.*14:00 UTC.*Run 12:00 UTC/)
    expect(archive.bounds.map((x) => +x.toFixed(2))).toEqual([-150.97, 35.07, -65.98, 66.62])
    expect(data.features.map((f) => f.properties.minPm25)).toEqual([5, 10, 25, 35, 50, 75, 100, 200, 300, 500])
    expect(data.features.flatMap((f) => f.geometry.coordinates)).toHaveLength(122)
  })

  it('rejects placeholder data, inconsistent snapshots, wrong units and broken contours', () => {
    expect(() => parseModelledSmoke(SMOKE_LAYERS[0].data as Collection)).toThrow(/archive/)
    for (const change of [
      { modelTime: null },
      { forecastTime: '2026-06-18T18:00:00.000Z' },
      { HeightUnit: 'km' },
      { fill: '#111' },
    ]) {
      const data = snapshot()
      Object.assign(data.features[1].properties, change)
      expect(() => parseModelledSmoke(data)).toThrow(/archive/)
    }
    const data = snapshot()
    data.features[0].geometry.coordinates[0][0].pop()
    expect(() => parseModelledSmoke(data)).toThrow(/archive/)
  })

  it('loads only on explicit selection, retries a failed fetch and draws contours below boundaries', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(new Response(json))
    vi.stubGlobal('fetch', fetcher)
    const { sources, map } = fakeMap()
    function Probe() {
      const [enabled, onChange] = useState(false)
      const [source, onSourceChange] = useState<SmokeSource>('modelled')
      const smoke = useModelledSmoke({ map: map as unknown as MapLibre, enabled, source, beforeId: 'borders' })
      return createElement(ModelledSmokePanel, { smoke, onChange, onSourceChange })
    }
    let tree!: ReactTestRenderer
    act(() => {
      tree = create(createElement(Probe))
    })
    const click = (i: number) => tree.root.findAllByType('button')[i].props.onClick()
    expect(fetcher).not.toHaveBeenCalled()
    await act(async () => click(0))
    expect(JSON.stringify(tree.toJSON())).toContain('archive unavailable')
    expect(map.addSource).not.toHaveBeenCalled()
    await act(async () => click(1))
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['/data/smoke/modelled.json', '/data/smoke/modelled.json'])
    expect(map.addLayer.mock.calls.map(([spec, before]) => [spec.type, before])).toEqual([
      ['fill', 'borders'],
      ['line', 'borders'],
    ])
    expect(map.fitBounds).not.toHaveBeenCalled()
    act(() => click(1))
    expect(map.fitBounds.mock.calls[0][0]).toEqual(parseModelledSmoke(snapshot()).bounds)
    expect(JSON.stringify(tree.toJSON())).toContain('14:00 UTC')
    act(() => click(0))
    expect(map.removeLayer).toHaveBeenCalledTimes(2)
    expect(sources.size).toBe(0)
    act(() => click(0))
    expect(fetcher).toHaveBeenCalledTimes(2)
    act(() => tree.unmount())
    expect(sources.size).toBe(0)
  })
})

// The real RAQDPS file is generated from bcdatamapper, which is optional in
// local test checkouts. This miniature uses its GRIB metadata and class schema.
function nativeData(): Parameters<typeof parseNativePm25>[0] {
  return {
    type: 'FeatureCollection',
    properties: {
      source:
        'https://dd.weather.gc.ca/today/model_raqdps/10km/grib2/12/005/20260623T12Z_MSC_RAQDPS_PM2.5_Sfc_RLatLon0.09_PT005H.grib2',
      driver: 'GRIB',
      scale: 1e9,
      minVisible: 1,
      classCounts: [20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
      grib: { unit: '[kg/(m^3)]', refTime: '1782216000', validTime: '1782234000', forecastSeconds: '18000' },
    },
    features: [
      {
        type: 'Feature',
        properties: { c: 0, label: '0-10', pm25_min: 0, pm25_max: 10, fill: '#21c5f4' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [-128, 52],
              [-122, 52],
              [-122, 56],
              [-128, 56],
              [-128, 52],
            ],
            [
              [-127, 53],
              [-127, 54],
              [-126, 54],
              [-126, 53],
              [-127, 53],
            ],
          ],
        },
      },
      {
        type: 'Feature',
        properties: { c: 10, label: '100+', pm25_min: 100, pm25_max: null, fill: '#650205' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [-121, 50],
              [-120, 50],
              [-120, 51],
              [-121, 51],
              [-121, 50],
            ],
          ],
        },
      },
    ],
  }
}

const visibleJson = readFileSync(new URL('../../../../public/data/smoke/visible.json', import.meta.url), 'utf8')
const visible = (): Parameters<typeof parseVisibleSmoke>[0] => JSON.parse(visibleJson)

describe('AQMap smoke archive choices', () => {
  it('accepts the six saved choices only', () => {
    const valid = ['modelled', 'native', 'visible-0', 'visible-1', 'visible-2', 'visible-3']
    expect([...valid, undefined, 'visible-4', 'visible-00', '', true, {}, '__proto__'].filter(isSmokeSource)).toEqual(
      valid,
    )
  })

  it('preserves native-grid holes and aligns visible lower bounds with the mask, GRIB run and lead', () => {
    const data = nativeData()
    const result = parseNativePm25(data)
    expect(result.data).toBe(data)
    expect(result.data.features[0].geometry.coordinates).toHaveLength(2)
    expect(result.bounds).toEqual([-128, 50, -120, 56])
    expect(result.bands.map((b) => b.label)).toEqual([1, 10, 20, 30, 40, 50, 60, 70, 80, 90, '100+'])
    expect(result.message).toMatch(/Valid 23 Jun 2026.*17:00 UTC.*Run 12:00 UTC/)
    expect(result.valid - result.run).toBe(5 * 3600000)
  })

  it('rejects incompatible fields, scales, timestamps, inconsistent classes and missing rings', () => {
    for (const change of [
      { source: 'https://example.org/wind.grib2' },
      { minVisible: 0 },
      { scale: 1 },
      { classCounts: [21] },
      ...[{ validTime: '1782234000000' }, { unit: 'm/s' }, { forecastSeconds: '3600' }].map((part) => ({
        grib: { ...nativeData().properties.grib, ...part },
      })),
    ]) {
      const data = nativeData()
      Object.assign(data.properties, change)
      expect(() => parseNativePm25(data)).toThrow(/archive/)
    }
    for (const change of [{ pm25_max: 100 }, { fill: '#000000' }, { c: 2 }]) {
      const data = nativeData()
      Object.assign(data.features[0].properties, change)
      expect(() => parseNativePm25(data)).toThrow(/archive/)
    }
    const data = nativeData()
    data.features[0].geometry.coordinates[1].pop()
    expect(() => parseNativePm25(data)).toThrow(/geometry/)
  })

  it('groups the checked-in HMS file into exact UTC windows with their own fit bounds', () => {
    const data = visible()
    data.features.reverse()
    const groups = parseVisibleSmoke(data)
    expect(groups.map((group) => group.data.features.length)).toEqual([46, 20, 23, 37])
    expect(groups[0].message).toContain('17 Jun 2026, 12:00–15:00 UTC · GOES-WEST')
    expect(groups[3].message).toContain('20:00–23:30 UTC · GOES-EAST')
    expect(groups[1].bounds.map((x) => +x.toFixed(2))).toEqual([-122.45, 17.25, -74.1, 45.91])
    expect(groups[3].bands.map((band) => band.label)).toEqual(['Light', 'Medium', 'Heavy'])
    const first = data.features[0].properties
    for (const change of [
      { Start: '2026169 1200' },
      { satellite: 'GOES-WEST' },
      { density: 'Low' },
      { fill: 'red' },
      { period: '' },
    ]) {
      const invalid = visible()
      invalid.features[invalid.features.length - 1].properties = { ...first, ...change }
      expect(() => parseVisibleSmoke(invalid)).toThrow(/archive/)
    }
    data.features = data.features.filter((f) => f.properties.satellite !== 'GOES-WEST')
    expect(() => parseVisibleSmoke(data)).toThrow(/archive/)
  })

  it('cancels a pending native request and ignores a delayed response after switching', async () => {
    let finish!: (response: Response) => void
    const pending = new Promise<Response>((resolve) => {
      finish = resolve
    })
    const fetcher = vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(new Response(visibleJson))
    vi.stubGlobal('fetch', fetcher)
    function Probe({ source }: { source: SmokeSource }) {
      const smoke = useModelledSmoke({ enabled: true, source })
      return createElement('output', null, smoke.status.credit)
    }
    let tree!: ReactTestRenderer
    await act(async () => {
      tree = create(createElement(Probe, { source: 'native' }))
    })
    await act(async () => tree.update(createElement(Probe, { source: 'visible-1' })))
    expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true)
    await act(async () => finish(new Response(JSON.stringify(nativeData()))))
    expect(tree.root.findByType('output').children[0]).toMatch(/NOAA HMS.*15:00–17:00 UTC/)
    act(() => tree.unmount())
  })

  it('shares the HMS file, removes old polygons on a missing native snapshot and retries gzip', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(visibleJson))
      .mockResolvedValueOnce(new Response('<html>SPA fallback</html>'))
      .mockResolvedValueOnce(new Response(new Uint8Array(gzipSync(JSON.stringify(nativeData())))))
    vi.stubGlobal('fetch', fetcher)
    const { sources, map } = fakeMap()
    function Probe() {
      const [source, onSourceChange] = useState<SmokeSource>('visible-0')
      const [enabled, onChange] = useState(true)
      const smoke = useModelledSmoke({ map: map as unknown as MapLibre, enabled, source })
      return createElement(ModelledSmokePanel, { smoke, onSourceChange, onChange })
    }
    let tree!: ReactTestRenderer
    await act(async () => {
      tree = create(createElement(Probe))
    })
    const latest = (): ReturnType<typeof useModelledSmoke> => tree.root.findByType(ModelledSmokePanel).props.smoke
    const choose = (value: SmokeSource) => tree.root.findByType('select').props.onChange({ target: { value } })
    expect(latest().status.credit).toMatch(/NOAA HMS.*12:00–15:00 UTC/)
    expect([...sources]).toEqual(['weather-studio-modelled-smoke'])
    await act(async () => choose('visible-3'))
    expect(latest().status.credit).toMatch(/NOAA HMS.*20:00–23:30 UTC/)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(map.addLayer.mock.calls.map(([spec]) => spec.type)).toEqual(['fill', 'fill'])
    expect(sources.size).toBe(1)
    await act(async () => choose('native'))
    expect(latest().status.state).toBe('error')
    expect(latest().status.credit).toBe('')
    expect(latest().fit).toBeUndefined()
    expect(sources.size).toBe(0)
    // Wait for the real gzip decoder inside act, then let React commit before reading the status.
    const request = vi.spyOn(jsonLoader, 'fetchJson')
    try {
      await act(async () => latest().retry())
      await act(async () => {
        await request.mock.results[0].value
      })
    } finally {
      request.mockRestore()
    }
    expect(latest().status.state).toBe('ready')
    expect(latest().status.credit).toMatch(/ECCC RAQDPS.*17:00 UTC.*12:00 UTC/)
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      '/data/smoke/visible.json',
      '/data/aqmap/modelled-pm25-native-vector.geojson.gz',
      '/data/aqmap/modelled-pm25-native-vector.geojson.gz',
    ])
    expect(JSON.stringify(tree.toJSON())).toContain('Surface PM2.5')
    expect(map.fitBounds).not.toHaveBeenCalled()
    latest().fit?.()
    expect(map.fitBounds.mock.calls[0][0]).toEqual([-128, 50, -120, 56])
    await act(async () => choose('visible-1'))
    expect(latest().status.credit).toMatch(/NOAA HMS.*15:00–17:00 UTC/)
    expect(fetcher).toHaveBeenCalledTimes(3)
    act(() => tree.unmount())
    expect(sources.size).toBe(0)
  })
})
