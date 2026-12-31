import type { Map as MapLibreMap } from 'maplibre-gl'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { FORECAST_FIELDS, type ForecastFrame } from '../forecast/types'
import { DEFAULT_FIELD_SETTINGS } from './scales'
import { useWeatherFields } from './useWeatherFields'

it('redraws wind and pressure inside the changed camera render and drops pending work when the model goes away', () => {
  const events = new Map<string, () => void>()
  const map = {
    on: (type: string, cb: () => void) => events.set(type, cb),
    off: (type: string) => events.delete(type),
    triggerRepaint: vi.fn(),
    getCanvas: () => ({ clientWidth: 200, clientHeight: 200, closest: () => null, after: vi.fn() }),
    getCenter: () => ({ lng: 0 }),
    getBounds: () => ({ getWest: () => -1, getEast: () => 1, getNorth: () => 1, getSouth: () => -1 }),
    getZoom: () => 6,
    getPitch: () => 30,
    getRenderWorldCopies: () => false,
    getStyle: () => null,
    project: ([lng, lat]: number[]) => ({ x: 100 + 100 * lng, y: 100 - 100 * lat }),
    isMoving: () => false,
  }
  const layers: {
    clear: ReturnType<typeof vi.fn>
    remove: ReturnType<typeof vi.fn>
    dataset: Record<string, string>
  }[] = []
  function createElement() {
    const clear = vi.fn()
    const canvas = { dataset: {} as Record<string, string>, style: {}, remove: vi.fn(), setAttribute: vi.fn() }
    const ctx = {
      canvas,
      clearRect: clear,
      setTransform() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      stroke() {},
      save() {},
      restore() {},
    }
    layers.push({ clear, remove: canvas.remove, dataset: canvas.dataset })
    return { ...canvas, getContext: () => ctx }
  }
  const values = new Float32Array(4).fill(5)
  const frame: ForecastFrame = {
    time: 123,
    level: 'surface',
    accumulationHours: 3,
    grid: { west: -1, east: 1, north: 1, south: -1, width: 2, height: 2 },
    u: values,
    v: values,
    fields: Object.fromEntries(FORECAST_FIELDS.map((field) => [field, values])) as ForecastFrame['fields'],
    cloudLayers: { low: values, mid: values, high: values },
  }
  const settings = { ...DEFAULT_FIELD_SETTINGS, scalar: 'none' as const, isobars: false }
  function Layer({ frame }: { frame: ForecastFrame | null }) {
    useWeatherFields({ map: map as unknown as MapLibreMap, settings, frame })
    return null
  }
  vi.stubGlobal('document', { createElement })
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  let root: ReactTestRenderer | undefined
  try {
    act(() => {
      root = create(<Layer frame={frame} />)
    })
    const overlays = layers.filter((layer) => layer.dataset.weatherOverlay)
    expect(overlays.map((layer) => layer.dataset.weatherOverlay)).toEqual(['wind', 'annotations'])
    events.get('move')!()
    events.get('move')!()
    expect(map.triggerRepaint).toHaveBeenCalledTimes(1)
    events.get('render')!()
    for (const layer of overlays) expect(layer.clear).toHaveBeenCalledTimes(2)
    events.get('move')!()
    act(() => {
      root!.update(<Layer frame={null} />)
    })
    events.get('render')!()
    for (const layer of overlays) {
      expect(layer.clear).toHaveBeenCalledTimes(2)
      expect(layer.remove).toHaveBeenCalledTimes(1)
    }
  } finally {
    act(() => root?.unmount())
    vi.unstubAllGlobals()
  }
  expect(events.size).toBe(0)
})
