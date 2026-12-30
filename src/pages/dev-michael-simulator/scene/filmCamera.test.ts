import * as T from 'three'
import { describe, expect, it } from 'vitest'
import { stages } from '../core/route'
import { ground } from '../core/trail'
import { onCow, onEd, placeFilmCamera } from './filmCamera'

const pose = {
  lng: -117,
  lat: 37,
  altitudeMeters: 1200,
  bearing: 0,
  pitch: 0,
  roll: 0,
  focalPx: 640,
  width: 1280,
  height: 720,
  k1: 0,
  k2: 0,
  eye: 1.6,
}
const stage = stages.find((s) => s.land === 'salt')!
const looking = (change: Partial<typeof pose>) => {
  const camera = new T.PerspectiveCamera(50, 16 / 9)
  placeFilmCamera(camera, { ...pose, bearing: stage.bearing, ...change }, stage, new T.Vector3(2, 0, -100), false)
  return { camera, way: camera.getWorldDirection(new T.Vector3()) }
}

describe('the simulator through a matched camera', () => {
  it('keeps the film camera heading, tilt and lens', () => {
    const ahead = looking({})
    expect(ahead.way.toArray().map((v) => Math.round(v * 1e6) / 1e6 + 0)).toEqual([0, 0, -1])
    // A 90 degree lens across a 16:9 picture.
    expect(ahead.camera.fov).toBeCloseTo((2 * Math.atan(9 / 16) * 180) / Math.PI)
    const right = looking({ bearing: stage.bearing + 90 })
    expect(right.way.x).toBeCloseTo(1)
    expect(looking({ pitch: 30 }).way.y).toBeCloseTo(0.5)
    const tipped = new T.Vector3(1, 0, 0).applyQuaternion(looking({ roll: 10 }).camera.quaternion)
    expect(tipped.y).toBeGreaterThan(0.1)
  })

  it('stands behind the subject at eye height, farther back for a long lens', () => {
    const { camera } = looking({})
    expect(camera.position.x).toBeCloseTo(2)
    expect(camera.position.z).toBeGreaterThan(-100)
    expect(camera.position.y).toBeCloseTo(ground(stage.land, 2, -camera.position.z) + 1.6)
    expect(looking({ focalPx: 3000 }).camera.position.z).toBeGreaterThan(camera.position.z + 4)
    expect(looking({ eye: 4000 }).camera.position.y).toBeLessThan(60)
  })

  it('tips a drone view so that the squeezed ranges stay on the ridge', () => {
    const { camera, way } = looking({ eye: 40 })
    const horizon = way
      .clone()
      .multiplyScalar(2000 / Math.hypot(way.x, way.z))
      .add(camera.position)
    expect(horizon.y).toBeCloseTo(camera.position.y - 38.4, 1)
  })

  it('keeps the mower in the foot of a drone picture', () => {
    const { camera } = looking({ eye: 40, pitch: -8 })
    const at = new T.Vector3(2, ground(stage.land, 2, 100), -100).project(camera)
    expect(at.y).toBeGreaterThan(-1)
    expect(at.y).toBeLessThan(-0.4)
  })

  it('follows Ed only in the shots taken of him', () => {
    expect(onEd(1261)).toBe(true)
    expect(onEd(1239)).toBe(false)
    expect(onCow(1590)).toBe(true)
    expect(onCow(1600)).toBe(false)
  })
})
