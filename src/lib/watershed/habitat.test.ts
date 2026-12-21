import { expect, it } from 'vitest'
import { sitesInCatchment, summarizeHabitat, type HabitatPiece } from './habitat'

it('includes boundary sites once and respects polygon holes', () => {
  const basin: GeoJSON.Polygon = {
    type: 'Polygon',
    coordinates: [
      [
        [0, 0],
        [4, 0],
        [4, 4],
        [0, 4],
        [0, 0],
      ],
      [
        [1, 1],
        [1, 3],
        [3, 3],
        [3, 1],
        [1, 1],
      ],
    ],
  }
  const sites = [
    [
      [0, 0],
      [0, 1],
    ],
    [[2, 2]],
    [[6, 7]],
  ].map((coordinates, id) => ({ id, geometry: { type: 'MultiPoint' as const, coordinates } }))
  expect(sitesInCatchment(basin, sites)).toEqual([sites[0]])
})
it('preserves long IDs and counts split lengths without inferring access or double-counting flags', () => {
  const piece: HabitatPiece = {
    streamId: '9007199254740992',
    lengthM: 25,
    accessible: true,
    spawning: true,
    rearing: true,
    lakeRearing: true,
  }
  expect(
    summarizeHabitat([
      piece,
      { ...piece, spawning: false },
      { ...piece, streamId: '9007199254740993', accessible: null },
    ]),
  ).toEqual({
    streams: 2,
    habitatStreams: 1,
    lengthM: { Spawning: 25, Rearing: 25, 'Lake rearing': 0 },
    unclassifiedM: 25,
  })
  expect(() => summarizeHabitat([{ ...piece, lengthM: NaN }])).toThrow()
})
