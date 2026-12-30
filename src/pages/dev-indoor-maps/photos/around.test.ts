import { describe, expect, it } from 'vitest'
import { photosAround, turnWords } from './around'
import type { LibraryPhoto } from './library'

/** Metres east of the one in the middle. */
const photo = (id: string, east: number, bearing: number, more: Partial<LibraryPhoto> = {}): LibraryPhoto => ({
  id,
  name: id,
  level: '1',
  check: 'good',
  camera: { lng: -122.8138 + east / 65_526.8, lat: 53.8925, altitudeMeters: 760, bearing, pitch: 0, roll: 0, hfov: 66 },
  ...more,
})
const middle = photo('middle', 0, 350)

describe('the photos around one', () => {
  it('has those of the same floor, near it, that look the same way first', () => {
    const found = photosAround(middle, [
      middle,
      photo('behind', 2, 170),
      photo('same', 5, 10),
      photo('upstairs', 1, 350, { level: '2' }),
      photo('far', 40, 350),
      photo('unknown floor', 14, 350, { level: undefined }),
      { id: 'no place', name: 'x' },
    ])
    expect(found.map(({ photo }) => photo.id)).toEqual(['same', 'behind', 'unknown floor'])
    expect(found[0].turn).toBeCloseTo(20)
    expect(found[0].metres).toBeCloseTo(5, 0)
  })

  it('looks further outdoors, and gives a panorama no way of its own', () => {
    const outdoors = { level: 'outdoors' } as const
    const [found] = photosAround({ ...middle, ...outdoors }, [photo('pano', 25, 90, { ...outdoors, pano: true })])
    expect(found.photo.id).toBe('pano')
    expect(found.turn).toBeUndefined()
  })

  it('has none for a photo with no place', () => {
    expect(photosAround({ id: 'a', name: 'a' }, [middle])).toEqual([])
  })

  it('says which way each looks', () => {
    expect([10, 40, -90, 170].map(turnWords)).toEqual([
      'looks the same way',
      'looks a little to the right',
      'looks to the left',
      'looks the other way',
    ])
  })
})
