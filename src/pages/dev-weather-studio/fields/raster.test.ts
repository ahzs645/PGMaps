import { expect, it, vi } from 'vitest'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { mountScalarRaster } from './raster'
import { legend, legendColor } from './scales'

it('keeps a timestamped canvas below map lines, refreshes only on data changes and removes stale frames', () => {
  const context = {
    createImageData: vi.fn((width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    })),
    putImageData: vi.fn(),
  }
  const canvas = { dataset: {} as Record<string, string>, getContext: () => context }
  const source = { attribution: '', play: vi.fn(), pause: vi.fn() }
  let exists = false
  let visible = false
  const map = {
    style: {},
    getStyle: () => ({
      layers: [{ id: 'weather-studio-imagery-radar' }, { id: 'borders' }, { id: 'cities', type: 'symbol' }],
    }),
    getLayer: () => visible,
    getSource: () => (exists ? source : undefined),
    addSource: () => {
      exists = true
    },
    addLayer: vi.fn(() => {
      visible = true
    }),
    moveLayer: vi.fn(),
    removeLayer: () => {
      visible = false
    },
    removeSource: () => {
      exists = false
    },
    on: vi.fn(),
    off: vi.fn(),
    getPaintProperty: () => 0.5,
    setPaintProperty: vi.fn(),
  }
  vi.stubGlobal('document', { createElement: () => canvas })
  try {
    const raster = mountScalarRaster(map as unknown as MapLibreMap, 'smoke')
    const scale = legend('PM2.5', 'µg/m³', [0, 10, 20], ['#00112200', '#ffaa99', '#ff0055'])
    const color = legendColor(scale)
    const grid = { west: -129, east: -128, north: 52, south: 51, width: 2, height: 2 }
    const data = { grid, time: 100, values: Float32Array.of(2, 12, 17, 9) }
    raster.update(data, color, 0.5, 'borders', 'Provider')
    expect(source.attribution).toBe('Provider')
    expect(map.addLayer).toHaveBeenCalledWith(expect.objectContaining({ id: 'smoke' }), 'borders')
    expect(canvas.dataset.validTime).toBe('100')
    raster.update({ ...data }, legendColor(scale), 0.7, 'borders', 'Provider')
    expect(context.putImageData).toHaveBeenCalledTimes(1)
    expect(map.setPaintProperty).toHaveBeenCalledWith('smoke', 'raster-opacity', 0.7)
    raster.update({ ...data, time: 200 }, color, 0.5, 'borders', 'Provider')
    expect(source.play).toHaveBeenCalledTimes(1)
    expect(source.pause).toHaveBeenCalledTimes(1)
    expect(canvas.dataset.validTime).toBe('200')
    expect(context.createImageData).toHaveBeenCalledTimes(1)
    raster.update({ ...data, time: 200 }, color, 0.5, 'cities', 'Provider')
    expect(map.moveLayer).toHaveBeenCalledWith('smoke', 'cities')
    expect(map.addLayer).toHaveBeenCalledTimes(1)
    expect(context.putImageData).toHaveBeenCalledTimes(2)
    const tileReady = map.on.mock.calls[1][1]
    tileReady({ sourceId: 'other', sourceDataType: 'idle' })
    expect(source.play).toHaveBeenCalledTimes(1)
    tileReady({ sourceId: 'smoke', sourceDataType: 'idle' })
    expect(source.play).toHaveBeenCalledTimes(2)
    raster.update(null, color, 0.5)
    expect(visible).toBe(false)
    expect(exists).toBe(false)
    raster.dispose()
    expect(map.off).toHaveBeenCalledWith('styledata', map.on.mock.calls[0][1])
    expect(map.off).toHaveBeenCalledWith('sourcedata', tileReady)
  } finally {
    vi.unstubAllGlobals()
  }
})
