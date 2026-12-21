import { describe, expect, it } from 'vitest'
import {
  bearingBetween,
  frameOnTerrain,
  framingDuration,
  heightNear,
  sameCamera,
  screenProjector,
  uphillView,
  type FramingView,
  type GroundPoint,
} from './terrainFraming'

/** A run falling to the south-west from a 2,200 m top: 700 m down over about 1.9 km. */
const RUN: GroundPoint[] = Array.from({ length: 20 }, (_, i) => [
  -118.1 - i * 0.001 + (i % 3) * 0.0003,
  50.965 - i * 0.0005,
  2200 - i * 37,
])
const NONE = { top: 0, right: 0, bottom: 0, left: 0 }
const DESKTOP: FramingView = {
  width: 1100,
  height: 800,
  insets: { top: 30, right: 30, bottom: 30, left: 30 },
  exaggeration: 1.5,
  minZoom: 10,
  maxZoom: 17,
}
const PHONE: FramingView = {
  ...DESKTOP,
  width: 390,
  height: 780,
  insets: { top: 70, right: 60, bottom: 320, left: 20 },
}

function box(points: readonly GroundPoint[], direction: { bearing: number; pitch: number }, view: FramingView) {
  const camera = frameOnTerrain(points, direction, view)
  if (!camera) throw new Error('no camera')
  const ground = view.groundHeight?.(...camera.center)
  const placed = points.map(
    screenProjector(camera, view, ground ?? heightNear(points, ...camera.center) * view.exaggeration),
  )
  return {
    camera,
    placed,
    left: Math.min(...placed.map((p) => p.x)),
    right: Math.max(...placed.map((p) => p.x)),
    top: Math.min(...placed.map((p) => p.y)),
    bottom: Math.max(...placed.map((p) => p.y)),
  }
}

describe('uphillView', () => {
  it('faces from the lowest point to the highest, whichever way the line was drawn', () => {
    const down = uphillView(RUN)
    expect(down.bearing).toBeCloseTo(bearingBetween(RUN[19], RUN[0]), 6)
    expect(uphillView([...RUN].reverse())).toEqual(down)
  })

  it('tilts 2.5 degrees for each degree of slope, no more than 60 and no less than 48 on a real slope', () => {
    const climbing = (rise: number): GroundPoint[] => [
      [-122.8, 54, 800],
      [-122.8, 54.001, 800 + rise],
    ]
    expect(uphillView(climbing(45)).pitch).toBeCloseTo(((Math.atan(45 / 111.2) * 180) / Math.PI) * 2.5, 1)
    expect(uphillView(climbing(200)).pitch).toBe(60)
    expect(uphillView(climbing(10)).pitch).toBe(48)
    // Nearly level ground is seen from nearly above, so there is no jump between the two.
    expect(uphillView(climbing(0.2)).pitch).toBeLessThan(3)
  })

  it('leaves the direction alone on level ground', () => {
    expect(
      uphillView([
        [0, 50, 10],
        [0.01, 50, 10],
      ]),
    ).toEqual({ bearing: null, pitch: 0 })
  })
})

describe('frameOnTerrain', () => {
  const direction = { bearing: uphillView(RUN).bearing!, pitch: 50 }

  it.each([
    ['desktop', DESKTOP, direction],
    ['phone under a card', PHONE, direction],
    ['flat map', { ...DESKTOP, exaggeration: 0 }, { ...direction, pitch: 0 }],
    ['steepest tilt', PHONE, { ...direction, pitch: 60 }],
    ['ground that is not on the line', { ...PHONE, groundHeight: () => 2600 }, direction],
    [
      'docked pane',
      { ...DESKTOP, padding: { ...NONE, bottom: 300 }, insets: { ...DESKTOP.insets, bottom: 330 } },
      direction,
    ],
  ])('keeps the whole line in the clear area and fills it: %s', (_name, view, seen) => {
    const { left, right, top, bottom } = box(RUN, seen, view)
    expect(left).toBeGreaterThanOrEqual(view.insets.left - 1)
    expect(top).toBeGreaterThanOrEqual(view.insets.top - 1)
    expect(right).toBeLessThanOrEqual(view.width - view.insets.right + 1)
    expect(bottom).toBeLessThanOrEqual(view.height - view.insets.bottom + 1)
    const width = (right - left) / (view.width - view.insets.left - view.insets.right)
    const height = (bottom - top) / (view.height - view.insets.top - view.insets.bottom)
    expect(Math.max(width, height)).toBeGreaterThan(0.98)
  })

  it('puts the top of the run at the top of the screen', () => {
    const { placed } = box(RUN, direction, DESKTOP)
    expect(placed[0].y).toBeLessThan(placed[19].y)
  })

  it('stops at the closest zoom and still centres a short line', () => {
    const short = RUN.slice(0, 2)
    const { camera, left, right } = box(short, direction, { ...DESKTOP, maxZoom: 15 })
    expect(camera.zoom).toBe(15)
    expect((left + right) / 2).toBeCloseTo(550, 0)
  })

  it('has no answer for an empty line or a map with no size', () => {
    expect(frameOnTerrain([], direction, DESKTOP)).toBeNull()
    expect(frameOnTerrain(RUN, direction, { ...DESKTOP, width: 0 })).toBeNull()
  })
})

describe('moving between views', () => {
  const here = { center: [-118.1, 50.96] as [number, number], zoom: 14, bearing: 350, pitch: 40 }

  it('takes longer to turn round than to step aside, and turns the short way', () => {
    expect(framingDuration(here, { ...here, bearing: 10 }, 1000)).toBeLessThan(600)
    expect(framingDuration(here, { ...here, bearing: 170 }, 1000)).toBe(1000)
  })

  it('tells a moved camera from one that only settled', () => {
    expect(sameCamera(here, { ...here, bearing: -10 })).toBe(true)
    expect(sameCamera(here, { ...here, zoom: 14.3 })).toBe(false)
    expect(sameCamera(here, { ...here, center: [-118.101, 50.96] })).toBe(false)
  })
})
