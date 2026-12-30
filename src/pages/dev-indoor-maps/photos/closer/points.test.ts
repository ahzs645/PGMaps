import { describe, expect, it } from 'vitest'
import { projectToPhoto } from '@/lib/photoMatching/photoPose'
import { photoFrame } from '../../campusPhoto'
import type { PhotoCamera } from '../library'
import { viewOf, type KnownPoint } from './pairs'
import { cameraOn, inLoop, pairFrom, pointsFrom, type PairedPoint } from './points'
import { withEdit, withoutEdit, type Edits } from './usePointEdits'

const frame = photoFrame({ lng: -122.8138, lat: 53.8922 })
const size = { width: 825, height: 1100 }
const at = (x: number, z: number, bearing: number): PhotoCamera => {
  const { lng, lat } = frame.at(x, 762, z)
  return { lng, lat, altitudeMeters: 762, bearing, pitch: 2, roll: 1, hfov: 60 }
}
const things = Array.from({ length: 40 }, (_, i) =>
  frame.at(((i * 37) % 80) / 10 - 4, 760 + ((i * 53) % 50) / 10, -6 - ((i * 29) % 90) / 10),
)
const seenBy = (camera: PhotoCamera, some = things) =>
  some.flatMap((thing): KnownPoint[] => {
    const spot = projectToPhoto(viewOf(camera, size), thing.lng, thing.lat, thing.elevation)
    if (!spot || spot.x < 0 || spot.y < 0 || spot.x > size.width || spot.y > size.height) return []
    return [{ x: spot.x / size.width, y: spot.y / size.height, at: thing }]
  })

describe('a camera from points', () => {
  const right = at(0, 0, 0)
  const start = at(1.2, 0.8, 9)
  const points = seenBy(right)
  it('is the one that saw them, from one near it', () => {
    const fit = cameraOn(start, size, points)!
    expect(fit.sound).toBe(true)
    expect(fit.agree).toBe(points.length)
    expect(fit.camera.bearing > 180 ? fit.camera.bearing - 360 : fit.camera.bearing).toBeCloseTo(0, 0)
    expect(fit.metres).toBeCloseTo(Math.hypot(1.2, 0.8), 0)
    expect(fit.turned).toBeCloseTo(9, 0)
  })
  it('does not follow a third that are wrong, and tells which they are', () => {
    const some = points.map((one, i) => (i % 3 ? one : { ...one, x: 1 - one.x, y: (one.y + 0.4) % 1 }))
    const fit = cameraOn(start, size, some)!
    expect(fit.sound).toBe(true)
    expect(Math.max(...fit.off.filter((_, i) => i % 3))).toBeLessThan(0.5)
    expect(fit.off.filter((off, i) => i % 3 === 0 && off > 1).length).toBeGreaterThan(points.length / 4)
  })
  it('stays where it is when it was right', () => {
    const fit = cameraOn(right, size, points)!
    expect(fit.metres).toBeLessThan(0.05)
    expect(fit.turned).toBeLessThan(0.1)
  })
  it('only turns by two points, and needs more than one', () => {
    const fit = cameraOn({ ...right, bearing: 6 }, size, points.slice(0, 2))!
    expect(fit.metres).toBe(0)
    expect(fit.turned).toBeCloseTo(6, 0)
    expect(fit.sound).toBe(false)
    expect(cameraOn(start, size, points.slice(0, 1))).toBeUndefined()
  })
})

describe('the points of a pair', () => {
  const sizes = [
    { width: 100, height: 200 },
    { width: 400, height: 300 },
  ] as const
  const pair = { sizes, matches: [[[10, 20], [200, 150]], [[90, 180], [40, 30]]] as [[number, number], [number, number]][] } // prettier-ignore
  it('come as shares of each picture, and go back', () => {
    const points = pointsFrom(pair)
    expect(points[0]).toEqual({ id: '0', a: { x: 0.1, y: 0.1 }, b: { x: 0.5, y: 0.5 } })
    expect(pairFrom(points, sizes)).toEqual(pair)
  })
  it('are in a loop with either end', () => {
    const points: PairedPoint[] = [...pointsFrom(pair), { id: 'model', a: { x: 0.5, y: 0.5 } }]
    const box = (x: number, y: number) =>
      [[x - 5, y - 5], [x + 5, y - 5], [x + 5, y + 5], [x - 5, y + 5]] as [number, number][] // prettier-ignore
    const place = (end: 'a' | 'b', { x, y }: { x: number; y: number }) =>
      [x * 100 + (end === 'b' ? 200 : 0), y * 100] as const
    expect(inLoop(points, box(10, 10), place)).toEqual(['0'])
    expect(inLoop(points, box(210, 10), place)).toEqual(['1'])
    expect(inLoop(points, box(50, 50), place)).toEqual(['model'])
  })
  it('keep what a person did to each, and go back from it', () => {
    const [one, two] = pointsFrom(pair)
    let edits: Edits = new Map()
    edits = withEdit(edits, 'p', [one, two])
    edits = withEdit(edits, 'p', [two])
    edits = withEdit(edits, 'q', [one])
    expect(edits.get('p')!.at(-1)).toEqual([two])
    expect(withoutEdit(edits, 'p').get('p')!.at(-1)).toEqual([one, two])
    expect([...withoutEdit(edits, 'p', true).keys()]).toEqual(['q'])
  })
})
