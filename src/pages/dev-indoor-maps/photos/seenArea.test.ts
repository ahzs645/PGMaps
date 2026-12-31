import area from '@turf/area'
import { expect, it } from 'vitest'

import type { LibraryPhoto } from './library'
import { SEEN_REACH, seenArea } from './seenArea'

type Camera = NonNullable<LibraryPhoto['camera']>
const photo = (east: number, bearing: number, pano = false) => ({
  pano,
  camera: { lng: -122.8138 + east / 65_600, lat: 53.8925, bearing, pitch: 0, roll: 0, hfov: 60 } as Camera,
})
const sector = (Math.PI * SEEN_REACH ** 2) / 6
const size = ({ features }: ReturnType<typeof seenArea>) => features.reduce((sum, one) => sum + area(one), 0)
const seen = (...photos: Parameters<typeof seenArea>[0]) => size(seenArea(photos))

it('is a sector for a photo and all round for a panorama', () => {
  expect(seen(photo(0, 0)) / sector).toBeCloseTo(1, 1)
  expect(seen(photo(0, 0, true)) / sector / 6).toBeCloseTo(1, 1)
  expect(seenArea([{ camera: undefined }]).features).toEqual([])
})

it('is one shape, with what two photos both look over in it once', () => {
  const both = seenArea([photo(0, 0), photo(0, 30)])
  expect(both.features).toHaveLength(1)
  expect(size(both) / sector).toBeCloseTo(1.5, 1)
  expect(seen(photo(0, 0), photo(0.1, 1), photo(0, 359.9)) / sector).toBeLessThan(1.15)
  expect(seen(photo(0, 0), photo(100, 0), photo(200, 0)) / sector).toBeCloseTo(3, 1)
})
