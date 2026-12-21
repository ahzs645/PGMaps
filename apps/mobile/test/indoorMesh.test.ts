import { describe, expect, it, vi } from 'vitest'
import type { ViewState } from '@maplibre/maplibre-react-native'
import { mercator } from '@/pages/dev-indoor-maps/mercator'
import { calibrateFloor, floorCamera, floorMatrix, followFloorCamera, screenPoint } from '../src/indoor/meshCamera'
import type { XY } from '../src/indoor/model'

// Captured from MapLibre GL's project() on a 393×852 surface with padding
// (left 42, top 130, right 20, bottom 64). The four calibration samples
// are distinct from the ground points that the matrix must reproduce.
const view: ViewState = {
  center: [-122.814, 53.89],
  bearing: 42,
  pitch: 42,
  zoom: 17,
  bounds: [-122.82, 53.88, -122.8, 53.9],
}
const samples: XY[] = [
  [207.5, 459],
  [319.5, 459],
  [207.5, 547.4170449502],
  [207.5, 380.3782051468],
]

function camera() {
  let next = 0
  return {
    getViewState: vi.fn(async () => view),
    project: vi.fn(async () => samples[next++ % samples.length]),
  }
}

describe('UNBC cutaway on the Field camera', () => {
  it('matches the padded, rotated and tilted map away from the calibration cross', async () => {
    const calibration = await calibrateFloor(camera(), view)
    expect(calibration.focal).toBeCloseTo(1278, 4)
    const matrix = floorMatrix({ ...view, ...calibration }, 393, 852)
    const [cx, cy] = mercator(view.center)
    for (const [dx, dy, u, v] of [
      [1, 1, 302.523318, 462.700832],
      [-1, 1, 202.273645, 533.10997],
      [1, -1, 212.232187, 391.897363],
      [-1, -1, 112.969637, 455.318367],
      [2, -3, 176.424899, 300.893062],
    ]) {
      const x = cx + dx * 1e-6,
        y = cy + dy * 1e-6
      const row = (i: number) => matrix[i] * x + matrix[4 + i] * y + matrix[12 + i]
      expect(((1 + row(0) / row(3)) * 393) / 2).toBeCloseTo(u, 4)
      expect(((1 - row(1) / row(3)) * 852) / 2).toBeCloseTo(v, 4)
    }
  })

  it('keeps camera motion free of extra native reads and detaches an old surface', async () => {
    vi.useFakeTimers()
    try {
      const map = camera()
      const send = vi.fn()
      const unsubscribe = vi.fn()
      let update: (view: ViewState) => void = () => {}
      const stop = followFloorCamera(
        map,
        (notify) => {
          update = notify
          return unsubscribe
        },
        send,
      )
      await vi.advanceTimersByTimeAsync(1)
      expect(map.project).toHaveBeenCalledTimes(4)
      for (let i = 0; i < 24; i++) update({ ...view, bearing: i, center: [-122.814 + i / 1e5, 53.89] })
      expect(send.mock.calls.at(-1)?.[0]).toMatchObject({ bearing: 23 })
      expect(map.project).toHaveBeenCalledTimes(4)
      stop()
      expect(unsubscribe).toHaveBeenCalledOnce()
      await vi.advanceTimersByTimeAsync(500)
      expect(map.getViewState).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the native fallback when camera samples cannot be trusted', async () => {
    vi.useFakeTimers()
    try {
      const map = camera()
      map.project.mockResolvedValue([0, 0])
      const send = vi.fn()
      const stop = followFloorCamera(map, () => () => {}, send)
      await vi.advanceTimersByTimeAsync(500)
      expect(send).toHaveBeenCalledWith(null)
      expect(map.getViewState).toHaveBeenCalledTimes(3)
      stop()
    } finally {
      vi.useRealTimers()
    }
  })

  it('rejects malformed bridge messages before drawing or picking', () => {
    const camera = { ...view, pixelRatio: 1, anchor: samples[0] }
    expect(floorCamera(camera)).toBe(true)
    expect(floorCamera({ ...camera, zoom: NaN })).toBe(false)
    expect(floorCamera({ ...camera, focal: 0 })).toBe(false)
    expect(screenPoint([1, Infinity])).toBe(false)
    expect(screenPoint([1, 2, 3])).toBe(false)
  })
})
