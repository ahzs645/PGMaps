import { describe, expect, it } from 'vitest'
import { projectToPhoto } from '@/lib/photoMatching/photoPose'
import type { ImageMatch } from '@/lib/photoMatching/photoOverlap'
import { photoFrame } from '../../campusPhoto'
import type { LibraryPhoto, PhotoCamera } from '../library'
import type { Sighting } from '../sight'
import { breaksIn, pairsOf, rowsOf, shadeOf } from './matrix'
import { cameraBetween, middle, pairKey, pairOf, pointErrors, pointsOff, viewOf, type PairPoints } from './pairs'
import { eyeRound, hungAt, inTheWay, roundOf, turnedRound } from './planes'
import { bearingFrom, sidesOf } from './spotSides'

const origin = { lng: -122.8138, lat: 53.8922 }
const frame = photoFrame(origin)
const camera = (x: number, z: number, bearing: number): PhotoCamera => {
  const { lng, lat } = frame.at(x, 762, z)
  return { lng, lat, altitudeMeters: 762, bearing, pitch: 2, roll: 1, hfov: 60 }
}
const size = { width: 360, height: 480 }
const things = Array.from({ length: 60 }, (_, i) =>
  frame.at(((i * 37) % 40) / 10 - 2, 761 + ((i * 53) % 20) / 10, -4 - ((i * 29) % 40) / 10),
)
const shared = (a: PhotoCamera, b: PhotoCamera): PairPoints => ({
  sizes: [size, size],
  matches: things.map(({ lng, lat, elevation }): ImageMatch => {
    const [p, q] = [a, b].map((one) => projectToPhoto(viewOf(one, size), lng, lat, elevation)!)
    return [
      [p.x, p.y],
      [q.x, q.y],
    ]
  }),
})

describe('the points of two photos', () => {
  const [a, b] = [camera(0, 0, 0), camera(1.5, 0.5, -8)]
  it('agree with the two cameras that saw them, and not with one that is turned', () => {
    expect(Math.max(...pointsOff(shared(a, b), a, b))).toBeLessThan(0.05)
    expect(middle(pointsOff(shared(a, b), a, { ...b, pitch: b.pitch + 5 }))).toBeGreaterThan(2)
    const turned = { ...a, bearing: 6 }
    expect(Math.max(...pointsOff(shared(a, turned), a, turned))).toBeLessThan(0.05)
  })
  it('are the same from either side', () => {
    const kept = new Map([[pairKey('a', 'b'), shared(a, b)]])
    const [[p, q]] = pairOf(kept, 'a', 'b')!.matches
    expect(pairOf(kept, 'b', 'a')!.matches[0]).toEqual([q, p])
    expect(pairOf(kept, 'a', 'c')).toBeUndefined()
  })
  it('tell what a camera is out by', () => {
    const view = viewOf(a, size)
    const known = things.map((at) => {
      const { x, y } = projectToPhoto(view, at.lng, at.lat, at.elevation)!
      return { x: x / size.width, y: y / size.height, at }
    })
    expect(middle(pointErrors(view, known).map(({ off }) => off))).toBeLessThan(0.01)
    const off = middle(pointErrors(viewOf({ ...a, bearing: 3 }, size), known).map((one) => one.off))!
    expect(off).toBeGreaterThan(2.5)
    expect(off).toBeLessThan(3.5)
  })
  it('has a camera turn the short way, and end where it goes', () => {
    const [from, to] = [camera(0, 0, 350), camera(2, 0, 20)]
    expect(cameraBetween(from, to, 0.5).bearing).toBeCloseTo(5)
    expect(cameraBetween(from, to, 1)).toBe(to)
  })
})

describe('the table of a walk', () => {
  const walk = Array.from({ length: 60 }, (_, i): LibraryPhoto => {
    const at = frame.at(i * 5, 762, 0)
    const time = new Date(Date.UTC(2026, 11, 26, 17, 0, i * 5)).toISOString().slice(0, 19)
    return { id: String(i).padStart(2, '0'), name: `${i}.jpg`, time, spot: { lng: at.lng, lat: at.lat } }
  })
  it('has the part of the walk round the photo', () => {
    const rows = rowsOf(walk[50], walk, 20)
    expect(rows.map(({ id }) => id)).toEqual(walk.slice(40, 60).map(({ id }) => id))
    expect(rowsOf(walk[1], walk, 20)[0].id).toBe('00')
  })
  it('compares neighbours first, none that are far apart, and none twice', () => {
    const rows = walk.slice(0, 20)
    const all = pairsOf(rows, new Map())
    expect(all.slice(0, 19).every(([a, b]) => Number(b) - Number(a) === 1)).toBe(true)
    expect(Math.max(...all.map(([a, b]) => Number(b) - Number(a)))).toBeLessThanOrEqual(12)
    const none: PairPoints = { matches: [], sizes: [size, size] }
    const done = new Map([[pairKey('03', '04'), none]])
    expect(pairsOf(rows, done)).toHaveLength(all.length - 1)
    expect(breaksIn(rows, done)).toEqual([3])
  })
  it('has a colour for each many points', () => {
    expect([0, 1, 39, 40, 5000].map(shadeOf)).toEqual([0, 1, 1, 2, 5])
  })
})

it('puts the photos of a spot on the side they stand, and none behind its wall', () => {
  const seen = (x: number, z: number, sharp: number) =>
    ({ photo: { id: `${x} ${z}`, name: '', camera: camera(x, z, 0) }, sharp, far: 1, x: 0, y: 0, metre: 1 }) as Sighting
  // On the south face of a wall, so the way into it is north.
  const spot = { ...origin, facing: [0, 0, -1] as [number, number, number] }
  expect(bearingFrom(spot, seen(5, 0, 1))).toBeCloseTo(90, 0)
  const sides = sidesOf(spot, [seen(0, 8, 10), seen(1, 8, 50), seen(6, 0, 5)])
  expect(sides[6].sightings.map(({ sharp }) => sharp)).toEqual([50, 10])
  expect(sides[3].sightings).toHaveLength(1)
  expect(sides[0].behind).toBe(true)
  expect(sides[6].behind).toBe(false)
  expect(sidesOf({ ...origin, facing: [0, -1, 0] }, []).some(({ behind }) => behind)).toBe(false)
})

describe('photos in space', () => {
  const place = ([lng, lat]: readonly number[]) => {
    const [x, , z] = frame.point({ lng, lat, elevation: 0 })
    return [x, z] as const
  }
  const level = { ...camera(0, 0, 0), pitch: 0, roll: 0 }
  it('hang upright before their camera, as wide as it sees', () => {
    const { corners } = hungAt({ id: 'a', name: 'a', width: 400, height: 300, camera: level }, place, 3)!
    const [left, right, , low] = corners
    expect(left[2]).toBeCloseTo(-3)
    expect(right[0] - left[0]).toBeCloseTo(2 * 3 * Math.tan(Math.PI / 6))
    expect(left[1]).toBeGreaterThan(low[1])
    expect(hungAt({ id: 'a', name: 'a' }, place, 3)).toBeUndefined()
  })
  it('leaves one out only while the eye is right before it', () => {
    const one = hungAt({ id: 'a', name: 'a', width: 400, height: 300, camera: level }, place, 3)!
    const middle = one.corners[0].map((v, i) => (v + one.corners[2][i]) / 2) as [number, number, number]
    expect(inTheWay(one, middle)).toBe(true)
    expect(inTheWay(one, one.eye)).toBe(false)
  })
  it('are gone round at one distance, from over the shoulder at first', () => {
    const start = roundOf(0, false)
    const [x, y, z] = eyeRound([0, 762, 0], start)
    expect(Math.hypot(x, y - 762, z)).toBeCloseTo(start.far)
    expect(y).toBeGreaterThan(762)
    expect(z).toBeGreaterThan(0)
    expect(turnedRound(start, 40, -200)).toMatchObject({ bearing: 15, pitch: -85 })
  })
})
