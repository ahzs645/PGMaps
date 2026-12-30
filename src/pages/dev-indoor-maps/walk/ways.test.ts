import { describe, expect, it } from 'vitest'
import { buildings } from '../buildingMaterials'
import { holds } from '../shellSurfaces'
import { readSpot, spotAddress, spots } from './address'
import type { IndoorWay } from './indoorWays'
import { mainFrame, metres } from './outdoors'
import { doorAhead, facing, waysIn, waysNear } from './ways'

const way = (x: number, y: number, label: string, floor: IndoorWay['to']['floor'] = '2'): IndoorWay => ({
  kind: floor === 'outdoors' ? 'door' : 'stairs',
  at: [x, 0],
  y,
  to: { floor, at: [x, 2], y: y + 0.1 },
  label,
})

describe('what a walker is next to', () => {
  it('is offered nearest first, and each thing once', () => {
    const ways = [way(2, 0, 'Go up'), way(1, 0, 'Go down'), way(-1.5, 0, 'Go up'), way(5, 0, 'Too far')]
    expect(waysNear(ways, [0, 0, 0])).toEqual([ways[1], ways[2]])
  })
  it('is on their own floor', () => {
    expect(waysNear([way(0, 4.4, 'Go up')], [0, 0, 0])).toEqual([])
  })
  it('is behind them once they are through a door', () => {
    expect(facing({ ...way(0, 0, '', 'outdoors') }, 45)).toBe(180)
    expect(facing(way(0, 0, 'Go up'), 45)).toBe(45)
  })
  it('is a door that they go through by walking into it, either way', () => {
    // From z 0 inside to z 2 outside, so the door is at z 1 and south of who is inside.
    const out = way(0, 0, 'Go outside', 'outdoors')
    expect(doorAhead([way(0, 0, 'Go up'), out], [0, 0, 0.6], 170)).toBe(out)
    for (const [foot, heading] of [
      [[0, 0, 0], 180], // Not there yet.
      [[0, 0, 0.6], 90], // Along the wall.
      [[1, 0, 0.6], 180], // Beside the door.
      [[0, 4.4, 0.6], 180], // On the floor over it.
    ] as const)
      expect(doorAhead([out], [...foot], heading)).toBeUndefined()
    const [back] = waysIn('1', [out])
    expect(doorAhead([back], [0, 0, 1.3], 0)).toBe(back)
    // Who has just come through goes on.
    expect(doorAhead([back], [0, 0, 2], 180)).toBeUndefined()
  })
  it('is a door from outside too', () => {
    const out = way(3, 760, 'Go outside', 'outdoors')
    expect(waysIn('1', [out, way(4, 760, 'Go up')])).toEqual([
      { kind: 'door', at: out.to.at, y: out.to.y, to: { floor: '1', at: out.at, y: out.y }, label: 'Go in' },
    ])
  })
})

describe('the address of a spot', () => {
  it('says the floor of one indoors', () => {
    for (const spot of spots) {
      const read = readSpot(spotAddress(spot))
      expect(read.floor).toBe(spot.floor)
      expect(read.bearing).toBe(spot.bearing)
    }
    expect(readSpot('-122.8138,53.8928,90,7').floor).toBeUndefined()
    // In the rows of a theatre the height tells them from the rooms under them.
    const row = { lng: -122.814314, lat: 53.891862, bearing: 95, floor: '2', up: 1.4 } as const
    expect(readSpot(spotAddress(row))).toEqual(row)
    expect(spotAddress({ ...row, up: 0.1 })).toBe('-122.814314,53.891862,95,2')
  })
  it('is in the open, or in the main buildings if it says so', () => {
    const outlines = buildings.flatMap(({ outline }) =>
      outline
        ? [
            outline.map(([x, z]) =>
              mainFrame
                .put(x, z, 0)
                .slice(0, 2)
                .map((v) => v / mainFrame.metre),
            ),
          ]
        : [],
    )
    for (const { id, lng, lat, floor } of spots) {
      const [x, z] = metres.at([lng, lat])
      expect([id, outlines.some((ring) => holds(ring, x, z))]).toEqual([id, !!floor])
    }
  })
})
