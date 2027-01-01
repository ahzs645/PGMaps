import { afterEach, expect, it, vi } from 'vitest'
import type { AtlasDetail } from '../atlasDetail'
import type { RadarVolume } from '../radar-volume/types'
import { regionalGround } from './atlasGround'
import { atmosphericGround } from './ground'

const volume: RadarVolume = {
  site: 'TEST',
  bounds: [0, -1, 2, 1],
  time: '2026-12-01T12:00:00Z',
  width: 2,
  height: 2,
  depth: 2,
  data: new Uint8Array(8),
  bottomKm: 0,
  topKm: 10,
}
const empty: AtlasDetail = { land: [], lakes: [], rivers: [] }
const borders: GeoJSON.Feature[] = []

class Path {
  points: number[][] = []
  moveTo(x: number, y: number) {
    this.points.push([x, y])
  }
  lineTo = this.moveTo
  closePath = vi.fn()
  rect = vi.fn()
}

function surfaces() {
  const ctx = {
    stroke: vi.fn((_path: Path) => undefined),
    fill: vi.fn(),
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    setLineDash: vi.fn(),
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: vi.fn(),
  }
  vi.stubGlobal('Path2D', Path)
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) })
  return ctx
}
afterEach(() => vi.unstubAllGlobals())

it('projects the river across the date line onto the north-first texture and discards distant paths', () => {
  const ctx = surfaces()
  const draw = regionalGround({
    ...empty,
    rivers: [
      {
        type: 'Feature',
        bbox: [-179.75, -0.5, -179.25, 0],
        properties: { rank: 11 },
        geometry: {
          type: 'LineString',
          coordinates: [
            [-179.75, 0],
            [-179.25, -0.5],
          ],
        },
      },
      {
        type: 'Feature',
        bbox: [0, 0, 1, 1],
        properties: { rank: 11 },
        geometry: {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
      },
    ],
  })
  const texture = draw({ ...volume, bounds: [179, -1, -179, 1] }, null, borders)
  expect(texture).toMatchObject({ width: 1024, height: 1024 })
  const paths = new Set(ctx.stroke.mock.calls.map(([path]) => path).filter((path) => path.points.length))
  expect(paths.size).toBe(1)
  expect([...paths][0].points).toEqual([
    [640, 512],
    [896, 768],
  ])
})

it('keeps a surrounding land ring intact even if all vertices lie outside the region', () => {
  const ctx = surfaces()
  const draw = regionalGround({
    ...empty,
    land: [
      {
        type: 'Feature',
        bbox: [-5, -4, 5, 4],
        properties: {},
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [-5, 4],
              [-4, 4],
              [2, 4],
              [5, 4],
              [5, -4],
              [-5, -4],
              [-5, 4],
            ],
          ],
        },
      },
    ],
  })
  draw(volume, null, borders)
  const [shore] = ctx.stroke.mock.calls[0]
  expect(shore.points).toEqual([
    [-2560, -1536],
    [2560, -1536],
    [2560, 2560],
    [-2560, 2560],
    [-2560, -1536],
  ])
  expect(shore.closePath).toHaveBeenCalledOnce()
  expect(ctx.fill.mock.calls[0][1]).toBe('evenodd')
})

it('uses a shoreline mask to preserve sea-level land and reuses the texture across matching grids', () => {
  const ctx = surfaces()
  const draw = regionalGround(empty)
  const terrain = { width: 2, height: 2, metres: Float32Array.of(0, 5, 0, 100) }
  const first = { ...volume, terrain }
  const fallback = atmosphericGround(first)
  const texture = draw(first, null, borders)
  expect(texture).toBeTruthy()
  expect(ctx.putImageData.mock.calls[0][0].data.slice(0, 3)).toEqual(Uint8ClampedArray.of(16, 59, 87))
  expect(ctx.putImageData.mock.calls[1][0].data.slice(0, 3)).not.toEqual(Uint8ClampedArray.of(16, 59, 87))
  expect(atmosphericGround(first)).toBe(fallback)
  expect(terrain.metres).toEqual(Float32Array.of(0, 5, 0, 100))
  const copy = { ...terrain, metres: terrain.metres.slice() }
  expect(draw({ ...volume, time: '2026-12-01T13:00:00Z', terrain: copy }, null, borders)).toBe(texture)
  expect(ctx.drawImage).toHaveBeenCalledOnce()
  const next = draw({ ...first, bounds: [1, -1, 3, 1] }, null, borders)
  expect(next).not.toBe(texture)
  expect(draw({ ...volume, bounds: [1, -1, 3, 1] }, null, borders)).not.toBe(next)
})

it('skips broad domains and leaves the default map available if drawing fails', () => {
  const createElement = vi.fn(() => ({ getContext: () => null }))
  vi.stubGlobal('document', { createElement })
  const draw = regionalGround(empty)
  expect(draw({ ...volume, bounds: [-140, 20, -100, 70] }, null, borders)).toBeNull()
  expect(createElement).not.toHaveBeenCalled()
  expect(draw(volume, null, borders)).toBeNull()
  expect(draw(volume, null, borders)).toBeNull()
  expect(createElement).toHaveBeenCalledOnce()
})
