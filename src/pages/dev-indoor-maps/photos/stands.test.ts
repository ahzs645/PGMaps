import { expect, it } from 'vitest'
import type { LibraryPhoto } from './library'
import { metresPerPixel, standsOf, waysOf } from './stands'

const photo = (id: string, east: number, bearing = 0, more: Partial<LibraryPhoto> = {}): LibraryPhoto => ({
  id,
  name: id,
  camera: { lng: -122.81 + east / 65_600, lat: 53.89, altitudeMeters: 0, bearing, pitch: 0, roll: 0, hfov: 60 },
  ...more,
})
const ids = (photos: LibraryPhoto[], metres: number, value = () => '') =>
  standsOf(photos, metres, value).map((stand) => stand.photos.map(({ id }) => id).join())

it('puts photos of one spot together however near one looks, and parts the rest closer in', () => {
  const walk = [photo('a', 0), photo('b', 0), photo('c', 3), photo('d', 9)]
  expect(ids(walk, 5)).toEqual(['a,b,c', 'd'])
  expect(ids(walk, 0.5)).toEqual(['a,b', 'c', 'd'])
})

it('keeps photos of two colours apart, and panoramas from photos', () => {
  const both = [photo('in', 0, 0, { level: 'indoors' }), photo('out', 0), photo('all round', 0, 0, { pano: true })]
  expect(standsOf(both, 5, ({ level }) => level ?? 'outdoors').map(({ value }) => value)).toEqual([
    'indoors',
    'outdoors',
    'outdoors',
  ])
})

it('leaves out a photo without a place', () => {
  expect(ids([{ id: 'lost', name: 'lost' }, photo('a', 0)], 5)).toEqual(['a'])
})

it('gives each way a stand looks once, across north too', () => {
  expect(waysOf({ photos: [photo('a', 0, 2), photo('b', 0, 355), photo('c', 0, 91)] })).toEqual([2, 91])
  expect(waysOf({ photos: [photo('a', 0, 90, { pano: true })] })).toEqual([])
})

it('knows what a pixel covers', () => {
  expect(metresPerPixel(17, 53.89)).toBeCloseTo(0.352, 3)
})
