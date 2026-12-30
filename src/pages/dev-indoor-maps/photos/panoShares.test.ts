import { describe, expect, it } from 'vitest'
import { cameraFromEye } from '../campusPhoto'
import { seenShare, wholeShare } from './panoShares'
import type { Share } from './fixes'

const facing = { bearing: 200, pitch: 3, roll: -2 }
const looking = (bearing: number, pitch = 0) =>
  cameraFromEye(
    {
      width: 1600,
      height: 1000,
      exif: { position: null, heading: null, fov: null, takenAt: null, camera: null, altitudeMeters: null },
    },
    { lng: -122.8138, lat: 53.8925, elevation: 762 },
    { bearing, pitch, roll: 0, hfov: 85 },
  )

describe('a place in a panorama', () => {
  it('comes back to where it was drawn, whichever way one looked', () => {
    for (const [bearing, pitch] of [[200, 0], [20, 10], [290, -25]]) // prettier-ignore
      for (const at of [
        [0.5, 0.5],
        [0.1, 0.9],
        [0.83, 0.2],
      ] as Share[]) {
        const look = looking(bearing, pitch)
        const seen = seenShare(look, facing, wholeShare(look, facing, at))!
        expect(seen[0]).toBeCloseTo(at[0], 6)
        expect(seen[1]).toBeCloseTo(at[1], 6)
      }
  })

  it('has the middle of the picture where the camera faces, and nothing of what is behind', () => {
    const level = { bearing: 200, pitch: 0, roll: 0 }
    const [x, y] = wholeShare(looking(200), level, [0.5, 0.5])
    expect(x).toBeCloseTo(0.5)
    expect(y).toBeCloseTo(0.5)
    // A quarter of the way round to the right.
    expect(wholeShare(looking(290), level, [0.5, 0.5])[0]).toBeCloseTo(0.75)
    expect(seenShare(looking(20), level, [0.5, 0.5])).toBeUndefined()
  })
})
