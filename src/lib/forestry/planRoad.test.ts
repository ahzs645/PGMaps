import { describe, expect, it } from 'vitest'
import { validRoadLine } from './planRoad'

describe('plan road centreline', () => {
  const coordinates = [
    [-122.7, 53.8],
    [-122.69, 53.81],
  ]
  const line = { type: 'LineString', coordinates }

  it('requires distinct geographic positions in order, even after a backup import', () => {
    expect(validRoadLine(line)).toBe(true)
    expect(validRoadLine({ ...line, coordinates: [...coordinates, ...Array(30_000).fill(coordinates[1])] })).toBe(false)
    for (const geometry of [
      null,
      {},
      { ...line, type: 'Polygon' },
      { type: 'LineString' },
      ...[
        [],
        [coordinates[0]],
        [coordinates[0], coordinates[0]],
        ...[[181, 0], [0, -85], [-122, 54, 100], [0, NaN], ['-122', 54], null].map((point) => [coordinates[0], point]),
      ].map((points) => ({ ...line, coordinates: points })),
    ])
      expect(validRoadLine(geometry)).toBe(false)
  })
})
