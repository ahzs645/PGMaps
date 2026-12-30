import { describe, expect, it } from 'vitest'
import type { LibraryPhoto } from '../library'
import { around, listOf, photosOn, readDeskList } from './deskList'

const camera = { lng: -122.8, lat: 53.9, altitudeMeters: 780, bearing: 0, pitch: 0, roll: 0, hfov: 60 }
const fix = (state: 'open' | 'look') => ({ state, about: 'camera' as const, asked: '' })
const photos: LibraryPhoto[] = [
  { id: 'none', name: 'a.jpg' },
  { id: 'wrong', name: 'b.jpg', fix: fix('open') },
  { id: 'area', name: 'c.jpg', spot: { lng: -122.8, lat: 53.9 } },
  { id: 'moved', name: 'd.jpg', camera, fix: fix('look') },
  { id: 'cannot', name: 'e.jpg', cannotPlace: true },
]
const on = (list: Parameters<typeof photosOn>[0], placed: LibraryPhoto[] = []) =>
  photosOn(list, photos, placed).map(({ id }) => id)

describe('the lists of the photo workplace', () => {
  it('takes each photo that waits for something', () => {
    expect(on('unplaced')).toEqual(['none', 'wrong'])
    expect(on('area')).toEqual(['area'])
    expect(on('open')).toEqual(['wrong'])
    expect(on('look')).toEqual(['moved'])
    expect(on('all')).toHaveLength(5)
    expect(on('placed', [photos[3]])).toEqual(['moved'])
  })
  it('opens on the list that has the photo, and on the first when the address is not understood', () => {
    expect(photos.map(listOf)).toEqual(['unplaced', 'unplaced', 'area', 'all', 'all'])
    expect(listOf()).toBe('unplaced')
    expect(readDeskList('look')).toBe('look')
    expect(readDeskList('nonsense')).toBe('unplaced')
    expect(readDeskList(null)).toBe('unplaced')
  })
  it('goes on from where a photo was once it has left the list', () => {
    const [a, b, c] = photos
    expect(around([a, b, c], 'wrong', 0)).toEqual({ at: 1, before: a, after: c })
    // `b` was second and has gone: `c` came up into its place.
    expect(around([a, c], 'wrong', 1)).toEqual({ at: -1, before: a, after: c })
    expect(around([a, c], 'gone from the end', 2)).toEqual({ at: -1, before: c, after: a })
    expect(around([], undefined, 0)).toEqual({ at: -1, before: undefined, after: undefined })
  })
})
