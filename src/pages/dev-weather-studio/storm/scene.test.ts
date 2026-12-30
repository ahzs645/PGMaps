import { expect, it, vi } from 'vitest'
import { loadAtlasDetail } from '../atlasDetail'
import type { RadarVolume } from '../radar-volume/types'
import { annotate } from './annotations'
import { mountScene } from './scene'
import { DEFAULT_STORM_SETTINGS } from './types'

vi.mock('../basemap', () => ({ loadGeography: async () => ({ land: [], lines: [], places: [] }) }))
vi.mock('../atlasDetail', () => ({ loadAtlasDetail: vi.fn(() => new Promise(() => undefined)) }))
vi.mock('./annotations', () => ({ annotate: vi.fn() }))
vi.mock('./webgl', () => ({ createRenderer: () => ({ draw: vi.fn(), dispose: vi.fn() }) }))

const volume: RadarVolume = {
  width: 2,
  height: 2,
  depth: 2,
  data: new Uint8Array(8),
  bounds: [-92, 25, -90, 27],
  bottomKm: 0,
  topKm: 18,
  time: '2024-10-09T19:20:00Z',
  site: 'TEST',
  surfaceFlow: {
    time: Date.UTC(2024, 9, 9, 19),
    level: 'surface',
    provider: 'Forecast',
    sourceUrl: '',
    grid: { width: 2, height: 2, west: -94, east: -88, south: 24, north: 29 },
    u: new Float32Array(4).fill(11),
    v: new Float32Array(4).fill(5),
  },
}

function context() {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    setTransform: vi.fn(),
    drawImage: vi.fn(),
    stroke: vi.fn(),
  } as unknown as CanvasRenderingContext2D
}

it('exports repeatable storm streaks from the settled buffer without changing the live render clock', () => {
  vi.useFakeTimers()
  const motion = { matches: false, addEventListener: vi.fn() }
  vi.stubGlobal('window', { matchMedia: () => motion, setTimeout, devicePixelRatio: 2 })
  const buffer = {}
  vi.stubGlobal('document', { createElement: () => buffer })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      disconnect = vi.fn()
    },
  )
  vi.stubGlobal(
    'Path2D',
    class {
      points: number[] = []
      moveTo(x: number, y: number) {
        this.points.push(x, y)
      }
      lineTo(x: number, y: number) {
        this.points.push(x, y)
      }
    },
  )
  const raf = vi.fn((_callback: FrameRequestCallback) => 1)
  vi.stubGlobal('requestAnimationFrame', raf)
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  const live = context()
  const canvas = Object.assign(new EventTarget(), {
    clientWidth: 640,
    clientHeight: 480,
    dataset: {},
    getContext: () => live,
  }) as unknown as HTMLCanvasElement
  const scene = mountScene(canvas, vi.fn())
  try {
    scene.update(volume, { ...DEFAULT_STORM_SETTINGS, wind: true })
    expect(loadAtlasDetail).not.toHaveBeenCalled()
    raf.mock.lastCall![0](4500)
    expect(scene.drawForExport(context(), 0)).toBe(false)
    vi.advanceTimersByTime(220)
    raf.mock.lastCall![0](4720)
    const camera = scene.getCamera()
    const timers = vi.getTimerCount()
    const count = raf.mock.calls.length
    function exportAt(ms: number) {
      const target = context()
      expect(scene.drawForExport(target, ms)).toBe(true)
      expect(target.rect).toHaveBeenCalledWith(0, 0, 640, 480)
      expect(target.clip).toHaveBeenCalledOnce()
      expect(target.drawImage).toHaveBeenCalledWith(buffer, 0, 0, 640, 480)
      expect(vi.mocked(annotate).mock.lastCall?.[0]).toBe(target)
      expect(vi.mocked(target.restore).mock.calls.length).toBe(vi.mocked(target.save).mock.calls.length)
      return vi.mocked(target.stroke).mock.calls
    }
    const first = exportAt(0)
    expect(first.length).toBeGreaterThan(0)
    expect(exportAt(500)).not.toEqual(first)
    expect(exportAt(0)).toEqual(first)
    expect(raf).toHaveBeenCalledTimes(count)
    expect(vi.getTimerCount()).toBe(timers)
    expect(scene.getCamera()).toEqual(camera)
    expect(live.drawImage).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(42)
    raf.mock.lastCall![0](4762)
    expect(live.drawImage).toHaveBeenCalledTimes(3)
    motion.matches = true
    expect(exportAt(500)).toHaveLength(0)
    scene.setCamera({ ...camera, yaw: 18 })
    expect(scene.drawForExport(context(), 500)).toBe(false)
    // A still or live recording repeats the picture on screen, with the scale drawn in.
    scene.setCard({ right: 326, top: 400 }, false)
    raf.mock.lastCall![0](4800)
    expect(vi.mocked(annotate).mock.lastCall?.[4].card).toEqual({ right: 326, top: 400 })
    const still = context()
    expect(scene.drawForExport(still)).toBe(true)
    expect(vi.mocked(annotate).mock.lastCall?.[0]).toBe(still)
    expect(vi.mocked(annotate).mock.lastCall?.[4].card).toBeUndefined()
    expect(loadAtlasDetail).toHaveBeenCalledOnce()
  } finally {
    scene.dispose()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
  expect(vi.mocked(loadAtlasDetail).mock.calls[0][0].aborted).toBe(true)
})
