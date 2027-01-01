import { replayPath } from '../testing/replayPath'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it, vi } from 'vitest'
import { decodeTransport } from '../forecast/transport'
import { REPLAY_BOUNDS } from '../forecast/types'
import { atmosphericRivers, type RiverCandidate } from './rivers'
import { markRivers } from './riverOutline'
import { inverseNorthing, mercatorNorthing, type FieldView, type Label } from './view'

const candidate: RiverCandidate = {
  label: [4, 5],
  maximum: 510,
  spanKm: 2300,
  aspect: 3,
  outline: [
    [
      [-1, 2],
      [7, 2],
      [7, 8],
      [-1, 8],
      [-1, 2],
    ],
    [
      [5, 3],
      [6, 3],
      [6, 4],
      [5, 4],
      [5, 3],
    ],
  ],
  touchesEdge: true,
  touchesMissing: false,
}
const view: FieldView = {
  bounds: { west: 0, east: 10, south: 0, north: 10 },
  width: 400,
  height: 400,
  degreesPerPixel: 1 / 40,
  cities: [],
  project: (x, y) => ({ x: x * 40, y: 400 - y * 40 }),
}
function drawing() {
  return {
    fillText: vi.fn(),
    stroke: vi.fn(),
    measureText: () => ({ width: 70 }),
    fill: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    roundRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    setLineDash: vi.fn(),
  } as unknown as CanvasRenderingContext2D
}

it('clips the candidate outline to the map, preserves holes and marks truncated bands with dashes', () => {
  const ctx = drawing()
  const labels: Label[] = []
  const draw = markRivers(ctx, [{ ...candidate, anchors: [[2, 6]] }], view, labels)
  expect(ctx.moveTo).toHaveBeenCalledWith(0, 320)
  expect(ctx.moveTo).toHaveBeenCalledWith(200, 280)
  expect(ctx.setLineDash).toHaveBeenCalledWith([6, 4])
  expect(labels).toEqual([expect.objectContaining({ x: 160, y: 200 })])
  expect(ctx.fillText).not.toHaveBeenCalled()
  draw()
  expect(ctx.fillText).toHaveBeenCalledWith('AR candidate', 160, 200)
})

it('preserves a complete outline even where a city or map control blocks its label', () => {
  const ctx = drawing()
  const occupied = [{ x: 170, y: 201, halfWidth: 15, halfHeight: 5 }]
  markRivers(ctx, [{ ...candidate, touchesEdge: false }], view, occupied)()
  expect(ctx.stroke).toHaveBeenCalled()
  expect(ctx.setLineDash).toHaveBeenCalledWith([])
  expect(ctx.fillText).not.toHaveBeenCalled()
  expect(occupied).toHaveLength(1)
})

it('places the fallback on a real node even when the visible centre falls into a hole', () => {
  const ctx = drawing()
  const river: RiverCandidate = {
    ...candidate,
    label: [-1, 5],
    // The mean at 5.5, 3.5 falls inside the inner ring.
    anchors: [
      [4.5, 3.5],
      [6.5, 3.5],
    ],
  }
  const boxes: Label[] = []
  markRivers(ctx, [river], view, boxes)()
  expect(boxes[0]).toMatchObject({ x: 180, y: 260 })
  const occupied = [{ x: 180, y: 260, halfWidth: 10, halfHeight: 10 }]
  markRivers(ctx, [river], view, occupied)()
  expect(occupied[1]).toMatchObject({ x: 260, y: 260 })
  markRivers(ctx, [river], view, occupied)()
  expect(occupied).toHaveLength(2)
  expect(ctx.fillText).toHaveBeenCalledTimes(2)
})

it.each([
  [960, 600],
  [390, 505],
])('labels the Pacific +24 h band on the %i × %i initial camera', (width, height) => {
  const path = replayPath('ivt-pacific-20241119.bin.gz')
  const ivt = decodeTransport(gunzipSync(readFileSync(path)))[7]
  const grid = { ...REPLAY_BOUNDS, width: 121, height: 69 }
  const [river] = atmosphericRivers(grid, ivt)
  // Mirror StudioMap.startingView with a north-up Mercator camera.
  const scale = Math.max(width / 35, height / 34, (512 * 2 ** 3.8) / 360)
  const northing = mercatorNorthing(49.2)
  const project = (lng: number, lat: number) => ({
    x: width / 2 + (lng + 129) * scale,
    y: height / 2 + (northing - mercatorNorthing(lat)) * scale,
  })
  const bounds = {
    west: -129 - width / (2 * scale),
    east: -129 + width / (2 * scale),
    north: inverseNorthing(northing + height / (2 * scale)),
    south: inverseNorthing(northing - height / (2 * scale)),
  }
  expect(project(...river.label).y).toBeGreaterThan(height)
  const labels = [{ x: 155, y: height - 55, halfWidth: 155, halfHeight: 45 }]
  const ctx = drawing()
  markRivers(ctx, [river], { ...view, project, width, height, bounds }, labels)()
  expect(labels).toHaveLength(2)
  const { x, y } = labels[1]
  expect(ctx.fillText).toHaveBeenCalledWith('AR candidate', x, y)
  const col = ((x - width / 2) / scale - 129 - grid.west) * 2
  const row = (grid.north - inverseNorthing(northing - (y - height / 2) / scale)) * 2
  expect(row).toBeCloseTo(Math.round(row))
  expect(col).toBeCloseTo(Math.round(col))
  expect(ivt[Math.round(row) * grid.width + Math.round(col)]).toBeGreaterThanOrEqual(250)
})
