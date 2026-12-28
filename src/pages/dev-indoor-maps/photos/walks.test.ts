import { expect, it } from 'vitest'
import { storeyElevation } from '../mapFloors'
import type { LibraryPhoto } from './library'
import { floorHint, metresBetween, walksOf, walkTime } from './walks'

const start = Date.parse('2026-07-01T16:00:00Z')
/** A photo `seconds` after the start, `metres` north of it. */
const photo = (id: string, seconds: number, metres: number, more: Partial<LibraryPhoto> = {}): LibraryPhoto => ({
  id,
  name: id + '.HEIC',
  time: new Date(start + seconds * 1000).toISOString(),
  spot: { lng: -122.814, lat: 53.89 + metres / 110574 },
  ...more,
})
const ids = (photos: LibraryPhoto[]) => walksOf(photos).map((walk) => walk.photos.map(({ id }) => id).join(''))

it('orders a walk by time and ends it at a long rest or a jump', () => {
  // The camera's names began again in the middle, so they do not tell the order.
  expect(ids([photo('c', 20, 20), photo('a', 0, 0), photo('b', 10, 10)])).toEqual(['abc'])
  const rest = [photo('d', 2000, 20), photo('e', 2010, 20), photo('f', 2020, 20)]
  expect(ids([photo('a', 0, 0), photo('b', 10, 10), photo('c', 20, 20), ...rest])).toEqual(['abc', 'def'])
  const far = [photo('d', 30, 900), photo('e', 40, 900), photo('f', 50, 900)]
  expect(ids([photo('a', 0, 0), photo('b', 10, 10), photo('c', 20, 20), ...far])).toEqual(['abc', 'def'])
})
it('leaves out photos without a time or a place, two alone, and other collections', () => {
  expect(ids([photo('a', 0, 0), photo('b', 10, 10), photo('c', 20, 20, { spot: undefined })])).toEqual([])
  expect(ids([photo('a', 0, 0), photo('b', 10, 10), photo('c', 20, 20, { set: 'Other' })])).toEqual([])
  const lost = photo('c', 20, 0, { spot: undefined, phone: { lng: -122.814, lat: 53.8901 } })
  expect(ids([photo('a', 0, 0), photo('b', 10, 10), lost])).toEqual(['abc'])
})
it('says when a walk was by the camera’s own clock', () => {
  const at = (id: string, time: string) => photo(id, 0, 0, { time })
  const [walk] = walksOf([
    at('a', '2026-07-01T09:10:53.1-07:00'),
    at('b', '2026-07-01T09:12:00-07:00'),
    at('c', '2026-07-01T09:20:04-07:00'),
  ])
  expect(walkTime(walk)).toBe('2026-07-01, 09:10–09:20')
})
it('measures along the ground', () => {
  expect(metresBetween({ lng: -122.8, lat: 53.89 }, { lng: -122.8, lat: 53.891 })).toBeCloseTo(110.6, 0)
  expect(metresBetween({ lng: -122.8, lat: 53.89 }, { lng: -122.801, lat: 53.89 })).toBeCloseTo(65.6, 0)
})
it('suggests a floor only from photos beside it whose floor is known', () => {
  // A phone that reads six metres high all along.
  const on = (id: string, seconds: number, floor: '1' | '2' | '3', level?: '1' | '2' | '3') =>
    photo(id, seconds, 0, { level, phone: { height: storeyElevation(floor) + 1.6 + 6 } })
  const known = [on('a', 0, '1', '1'), on('b', 10, '1', '1'), on('c', 20, '2', '2')]
  const asked = on('d', 30, '3')
  expect(floorHint(asked, [...known, asked])).toEqual({ level: '3', from: 3 })
  expect(floorHint(asked, [known[0], known[1], asked])).toBeUndefined()
  // Hours later the error is another.
  const later = on('e', 20_000, '3')
  expect(floorHint(later, [...known, later])).toBeUndefined()
  expect(floorHint(known[0], known)).toBeUndefined()
})
