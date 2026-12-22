import { describe, expect, it } from 'vitest'

import { frameOnTerrain } from '@/lib/geo/terrainFraming'
import {
  DIVE_PAUSE_MS,
  DIVE_WHEEL_PX,
  diveSubject,
  downhillBearing,
  placeFromAddress,
  placeInAddress,
  pushFurther,
} from './dive'

describe('the wheel past the closest zoom', () => {
  it('goes in after a few notches kept up, and not on the one that arrives', () => {
    let push = pushFurther(null, -120, 0, 0)
    expect(push.travel).toBeLessThan(DIVE_WHEEL_PX)
    for (let notch = 1; notch < 4; notch += 1) push = pushFurther(push, -120, 0, notch * 150)
    expect(push.travel).toBeGreaterThanOrEqual(DIVE_WHEEL_PX)
  })

  it('starts again after a pause or a turn back out', () => {
    const push = { travel: 300, at: 0 }
    expect(pushFurther(push, -100, 0, DIVE_PAUSE_MS + 1).travel).toBe(100)
    expect(pushFurther(push, 40, 0, 50).travel).toBe(0)
  })
})

describe('downhillBearing', () => {
  it('points at the low side', () => {
    expect(downhillBearing({ north: 100, south: 120, east: 110, west: 110 })).toBeCloseTo(0)
    expect(downhillBearing({ north: 110, south: 110, east: 100, west: 120 })).toBeCloseTo(90)
    expect(downhillBearing({ north: 120, south: 100, east: 110, west: 110 })).toBeCloseTo(180)
  })

  it('has no answer on level ground', () => {
    expect(downhillBearing({ north: 110, south: 110, east: 110, west: 110 })).toBeNull()
  })
})

describe('the place in the address', () => {
  const boundary = [
    [-118.2, 50.9],
    [-118.0, 50.9],
    [-118.0, 51.1],
    [-118.2, 51.1],
    [-118.2, 50.9],
  ]

  it('comes back as it went', () => {
    expect(placeFromAddress(placeInAddress([-118.1234567, 51]), boundary)).toEqual([-118.123457, 51])
  })

  it('is nothing off the hill or when it is not a place', () => {
    for (const text of [null, '', '-118.1', '-118.1,51,3', 'a,b', '-117,51']) {
      expect(placeFromAddress(text, boundary)).toBeNull()
    }
  })
})

describe('diveSubject', () => {
  it('ends as close as the map goes, over the place, with real metres in and drawn heights from the map', () => {
    const at = [-118.1, 51, 1800] as const
    const subject = diveSubject(at, 40)
    const camera = frameOnTerrain(
      subject.points,
      { bearing: subject.bearing!, pitch: subject.pitch },
      {
        width: 1000,
        height: 700,
        insets: { top: 0, right: 0, bottom: 0, left: 0 },
        exaggeration: 2.5,
        minZoom: 10,
        maxZoom: 18,
        groundHeight: () => 1800 * 2.5,
      },
    )!
    expect(camera.zoom).toBeCloseTo(18, 1)
    expect(camera.center[0]).toBeCloseTo(at[0], 3)
    expect(camera.center[1]).toBeCloseTo(at[1], 3)
  })
})
