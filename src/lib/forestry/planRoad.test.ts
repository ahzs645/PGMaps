import { describe, expect, it } from 'vitest'
import { readRoadCost, roadCostText, validRoadLine } from './planRoad'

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

describe('plan road cost', () => {
  it('reads an estimate with or without drainage, and drops one that is not an amount', () => {
    expect(readRoadCost({ cost: { build: 19_973, drainage: 8_944 } })).toEqual({
      cost: { build: 19_973, drainage: 8_944 },
    })
    expect(readRoadCost({ cost: { build: 19_973, drainage: 0 } })).toEqual({ cost: { build: 19_973 } })
    for (const cost of [undefined, null, 5, { build: 0 }, { build: '9' }, { build: -1 }, { drainage: 50 }])
      expect(readRoadCost({ cost })).toEqual({})
  })
  it('says the whole amount, and says when drainage is not in it', () => {
    expect(roadCostText({ build: 19_973, drainage: 8_944 })).toBe('about $28,917, $8,944 of it for drainage')
    expect(roadCostText({ build: 19_973 })).toBe('about $19,973, drainage not priced')
  })
})
