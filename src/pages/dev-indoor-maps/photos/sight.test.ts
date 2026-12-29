import { describe, expect, it } from 'vitest'
import type { LibraryPhoto } from './library'
import {
  bestFirst,
  facingViews,
  inSight,
  kept,
  readSpot,
  sightingOf,
  slackFor,
  spotText,
  viewsOf,
  type PhotoView,
} from './sight'

/** Ten metres to a thousandth of a degree, so the places are easy to follow. */
const place = ([lng, lat]: readonly number[]) => [(lng + 122.8138) * 1e4, (53.8925 - lat) * 1e4] as const
const photo = (more: Partial<LibraryPhoto> = {}): LibraryPhoto => ({
  id: 'one',
  name: 'one.jpg',
  level: '1',
  check: 'good',
  width: 3000,
  height: 4000,
  camera: { lng: -122.8138, lat: 53.8925, altitudeMeters: 764, bearing: 0, pitch: 0, roll: 0, hfov: 57 },
  ...more,
})
const look = (more?: Partial<LibraryPhoto>) => viewsOf(photo(more), place)
/** A view that sees `metres` everywhere. */
const wall = ({ width, height }: PhotoView, metres: number) => kept(new Float32Array(width * height).fill(metres))

describe('the photos that show a spot', () => {
  it('has what is before the camera in the middle of its picture', () => {
    const [view] = look()
    const [found] = facingViews([view], { at: [0, 764, -5], floor: '1' })
    expect(found.look.x).toBeCloseTo(0.5)
    expect(found.look.y).toBeCloseTo(0.5)
    expect(found.look.far).toBeCloseTo(5)
  })
  it('looks where the lens of a straightened picture does, off its middle', () => {
    const camera = { ...photo().camera!, shiftX: 0.1, shiftY: 0.2 }
    const [{ look: far }] = facingViews(look({ camera }), { at: [0, 764, -5], floor: '1' })
    expect(far.x).toBeCloseTo(0.6)
    // Both are shares of the width, and this one is three wide and four high.
    expect(far.y).toBeCloseTo(0.5 + 0.2 * 0.75, 2)
  })
  it('leaves out what is behind the camera, to the side of it, too far or on another floor', () => {
    const views = look()
    expect(facingViews(views, { at: [0, 764, 5], floor: '1' })).toEqual([])
    expect(facingViews(views, { at: [20, 764, -5], floor: '1' })).toEqual([])
    expect(facingViews(views, { at: [0, 764, -400], floor: '1' })).toEqual([])
    expect(facingViews(views, { at: [0, 764, -5], floor: '2' })).toEqual([])
    expect(facingViews(views, { at: [0, 764, -5] })).toEqual([])
  })
  it('does not see through a wall, however near the camera is', () => {
    const [view] = look()
    const [{ look: far }] = facingViews([view], { at: [0, 764, -5], floor: '1' })
    expect(inSight(view, wall(view, 5), far)).toBe(true)
    expect(inSight(view, wall(view, 3), far)).toBe(false)
  })
  it('gives a rough camera more room than a good one, but not through the back of the wall itself', () => {
    const [good, rough] = [look(), look({ check: 'rough' })].map(([view]) => view)
    const [{ look: far }] = facingViews([good], { at: [0, 764, -5], floor: '1' })
    expect(inSight(good, wall(good, 4.4), far)).toBe(false)
    expect(inSight(rough, wall(rough, 4.4), far)).toBe(true)
    // Clicked from the far side, so the surface faces this camera.
    const poster = { at: [0, 764, -5] as [number, number, number], facing: [0, 0, 1] as [number, number, number] }
    expect(inSight(rough, wall(rough, 4.4), far, slackFor(rough, poster))).toBe(false)
    expect(slackFor(rough, { ...poster, facing: [0, 0, -1] })).toBe(rough.slack)
  })
  it('asks nothing of a photo that only the phone placed, or whose floor is not known', () => {
    expect(look({ how: 'Recorded by the phone', check: 'rough' })).toEqual([])
    expect(look({ level: 'indoors' })).toEqual([])
    expect(look({ level: undefined })).toEqual([])
  })
  it('finds a place in the whole picture of a panorama from any of its sides', () => {
    const views = look({ pano: true, width: 4096, height: 2048 })
    expect(views).toHaveLength(4)
    const spot = { at: [5, 764, 0] as [number, number, number], floor: '1' as const }
    const [east] = facingViews(views, spot)
    expect(sightingOf(east.view, east.look, spot).x).toBeCloseTo(0.75)
  })
  it('puts a near photo before a far one, and a good one before a rough one', () => {
    const spot = { at: [0, 764, -20] as [number, number, number], floor: '1' as const }
    const seen = [
      look({ id: 'far' }),
      look({ id: 'near', camera: { ...photo().camera!, lat: 53.8925 + 0.0015 } }),
      look({ id: 'rough', check: 'rough' }),
    ]
      .flat()
      .flatMap((view) => facingViews([view], spot).map((one) => sightingOf(view, one.look, spot)))
    expect(bestFirst(seen).map(({ photo: { id } }) => id)).toEqual(['near', 'far', 'rough'])
  })
})

describe('a spot in an address', () => {
  const spot = { lng: -122.8138, lat: 53.8925, height: 764.25 }
  it('comes back as it was, indoors and outdoors, with the way its surface faces', () => {
    for (const one of [
      spot,
      { ...spot, floor: '1' as const },
      { ...spot, facing: [0, 0, -1] as [number, number, number] },
      { ...spot, floor: '14-2' as const, facing: [0.6, 0, 0.8] as [number, number, number] },
    ])
      expect(readSpot(spotText(one))).toEqual(one)
  })
  it('is nothing when it is not on the campus or not whole', () => {
    for (const text of [null, '', '1,2,3', '-122.8138,53.8925', '-122.8138,53.8925,764,99', 'thing'])
      expect(readSpot(text)).toBeUndefined()
  })
})
