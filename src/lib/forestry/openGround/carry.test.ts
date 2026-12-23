import { describe, expect, it } from 'vitest'
import { CLOSED_COLOR, closedShare } from './carry'

const box = (w: number, s: number, e: number, n: number): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ],
})

describe('a drawn block on closed ground', () => {
  // Ten by ten over a hundredth of a degree, with the west half closed.
  const [width, height] = [10, 10]
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++)
    if (i % width < 5) data.set([1, 3, 5].map((at) => parseInt(CLOSED_COLOR.slice(at, at + 2), 16)).concat(255), i * 4)
  const ground = {
    picture: { width, height, data } as unknown as ImageData,
    corners: [
      [-122.01, 54.01],
      [-122, 54.01],
      [-122, 54],
      [-122.01, 54],
    ] as [number, number][],
  }

  it('counts the part on closed ground', () => {
    expect(closedShare(ground, box(-122.01, 54, -122, 54.01))).toBeCloseTo(0.5)
    expect(closedShare(ground, box(-122.004, 54.001, -122.001, 54.009))).toBe(0)
  })
  it('says nothing for a shape past the picture or too small to hold a cell', () => {
    expect(closedShare(ground, box(-122.004, 54.001, -121.99, 54.009))).toBeUndefined()
    expect(closedShare(ground, box(-122.00401, 54.00101, -122.004, 54.00102))).toBeUndefined()
  })
})
