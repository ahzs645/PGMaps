import { describe, expect, it } from 'vitest'
import type { LibraryPhoto } from '../library'
import {
  around,
  deskListNames,
  listOf,
  mapUseOf,
  nextAt,
  nextWaiting,
  onFloorMap,
  photosOn,
  readDeskList,
  staying,
} from './deskList'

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
    expect(on('cannot')).toEqual(['cannot'])
    expect(on('open')).toEqual(['wrong'])
    expect(on('look')).toEqual(['moved'])
    expect(on('have')).toEqual(['moved'])
    expect(on('all')).toHaveLength(5)
    expect(on('placed', [photos[3]])).toEqual(['moved'])
  })
  it('opens on the list that has the photo, and on the first when the address is not understood', () => {
    expect(photos.map(listOf)).toEqual(['unplaced', 'unplaced', 'area', 'have', 'cannot'])
    expect(listOf()).toBe('unplaced')
    expect(readDeskList('look')).toBe('look')
    expect(readDeskList('nonsense')).toBe('unplaced')
    expect(readDeskList(null)).toBe('unplaced')
  })
  it('opens one after another of the photos on one dot', () => {
    expect(nextAt(['a', 'b', 'c'])).toBe('a')
    expect(nextAt(['a', 'b', 'c'], 'elsewhere')).toBe('a')
    expect(nextAt(['a', 'b', 'c'], 'a')).toBe('b')
    expect(nextAt(['a', 'b', 'c'], 'c')).toBe('a')
    expect(nextAt([], 'a')).toBeUndefined()
  })
  it('places on the lists that wait for a place, and looks on the others', () => {
    expect(deskListNames.filter((name) => mapUseOf(name) === 'place')).toEqual(['unplaced', 'area', 'cannot'])
  })
  it('keeps a photo that was answered at its place until the list is left', () => {
    const [none, wrong, area] = photos
    const seen = new Set(['none', 'wrong'])
    const placed = { ...none, spot: { lng: -122.8, lat: 53.9 } }
    const after = [placed, ...photos.slice(1)]
    const left = photosOn('unplaced', after, [placed])
    expect(left).toEqual([wrong])
    expect(staying('unplaced', after, left, seen)).toEqual([placed, wrong])
    expect(staying('unplaced', after, left, new Set(['wrong']))).toBe(left)
    // A correction that is done stays where it was shown.
    const fixed = photos.map((photo) => (photo === wrong ? { ...photo, fix: undefined } : photo))
    expect(staying('open', fixed, [], new Set(['wrong'])).map(({ id }) => id)).toEqual(['wrong'])
    expect(staying('placed', after, [placed], new Set(['area']))).toEqual([placed])
    // What was answered is passed over.
    const waits = (id: string) => id !== 'wrong'
    expect(nextWaiting([none, wrong, area], 'none', waits)).toBe('area')
    expect(nextWaiting([none, wrong, area], 'area', waits)).toBe('none')
    expect(nextWaiting([none, wrong], 'none', waits)).toBeUndefined()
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

it('shows the photos of a floor with those whose floor is not known, and all of them from outdoors', () => {
  const some: LibraryPhoto[] = [
    { id: 'out', name: 'a.jpg', level: 'outdoors' },
    { id: 'one', name: 'b.jpg', level: '1' },
    { id: 'two', name: 'c.jpg', level: '2' },
    { id: 'in', name: 'd.jpg', level: 'indoors' },
  ]
  expect(onFloorMap(some, '1').map(({ id }) => id)).toEqual(['one', 'in'])
  expect(onFloorMap(some, null)).toBe(some)
})
