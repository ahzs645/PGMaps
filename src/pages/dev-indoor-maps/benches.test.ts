import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { groundDistance } from '../dev-georeference/transforms'
import { fitCampus, original } from './alignment'
import { seatKinds, seats, type Seat } from './benches'
import historyFile from './campus-history.json'
import siteFile from './campus-site.json'
import { readCampusHistory } from './campusHistory'
import { notStanding } from './campusHistoryGround'
import { readCampusSite } from './campusSite'
import { BURIED } from './courtyard'
import { venueFrame } from './mapFloors'
import { standingPieces, standingPlaces, standingVertices } from './outdoorPieces'
import { createWalking, type XY } from './walking'

const json = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
const network = createWalking(json('./trails.json'), json('./campus-paths.json'), json('./approaches.json'))
const site = readCampusSite(siteFile)
const frame = venueFrame('main', fitCampus(original))
const flat = standingPlaces.map(() => 760)

/** Places over all of a piece, a quarter of a metre apart or less. */
function footprint({ kind, at, toward }: Seat): XY[] {
  const { length, width } = seatKinds[kind]
  const [s, c] = [Math.sin((toward * Math.PI) / 180), Math.cos((toward * Math.PI) / 180)]
  const shares = Array.from({ length: 11 }, (_, i) => i / 10 - 0.5)
  return shares.flatMap((u) =>
    shares.map((v): XY => {
      const [ahead, right] = [u * length, v * width]
      return [at[0] + (ahead * s + right * c) / site.metres[0], at[1] + (ahead * c - right * s) / site.metres[1]]
    }),
  )
}

describe('Benches and picnic tables', () => {
  it('has one row for each', () => {
    expect(new Set(seats.map(({ id }) => id)).size).toBe(seats.length)
    for (const { kind, toward, from } of seats) {
      expect(seatKinds).toHaveProperty(kind)
      expect(toward >= 0 && toward < 360 && from.length > 0).toBe(true)
    }
    for (const [i, a] of seats.entries())
      for (const b of seats.slice(i + 1)) expect(groundDistance(a.at, b.at)).toBeGreaterThan(1.5)
  })

  it('keeps them off the paths', () => {
    const [mx, my] = site.metres
    const lines = network.walks.edges.map(
      ({ id, from, to }) => network.curves.get(id) ?? [network.point(from), network.point(to)],
    )
    const away = ([x, y]: XY, line: readonly (readonly number[])[]) => {
      let least = Infinity
      for (let i = 1; i < line.length; i++) {
        const [ax, ay] = [(line[i - 1][0] - x) * mx, (line[i - 1][1] - y) * my]
        const [dx, dy] = [(line[i][0] - x) * mx - ax, (line[i][1] - y) * my - ay]
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)))
        least = Math.min(least, Math.hypot(ax + dx * t, ay + dy * t))
      }
      return least
    }
    for (const seat of seats) {
      let gap = Infinity
      for (const at of footprint(seat)) for (const line of lines) gap = Math.min(gap, away(at, line))
      expect(gap, seat.id).toBeGreaterThan(0.3)
    }
  })

  it('stands them outside the buildings, but for those on the terrace', () => {
    const inside = ([x, y]: readonly number[], ring: readonly (readonly number[])[]) =>
      ring.reduce((odd, [ax, ay], i) => {
        const [bx, by] = ring[(i + 1) % ring.length]
        return ay > y !== by > y && x < ax + ((bx - ax) * (y - ay)) / (by - ay) ? !odd : odd
      }, false)
    const indoors = seats.filter((seat) =>
      footprint(seat).some(([lng, lat]) => {
        const at = [(lng - site.origin[0]) * site.metres[0], (lat - site.origin[1]) * site.metres[1]]
        return site.buildings.some(({ parts }) =>
          parts.some(([outline, ...holes]) => inside(at, outline) && !holes.some((hole) => inside(at, hole))),
        )
      }),
    )
    expect(indoors.map(({ id }) => id)).toEqual(seats.flatMap(({ id, deck }) => (deck === undefined ? [] : id)))
  })

  it('draws each at its own size, and none on a deck over a floor', () => {
    // The lights, stairs and ramps are left out too, as drawing them all for each piece is slow.
    const all = new Set(standingPieces.map(({ id }) => id))
    const bare = new Map(
      [0, BURIED].map((buried) => [buried, standingVertices(frame, false, flat, buried, all).length]),
    )
    /** Metres above 760 of what one piece adds. */
    const heights = (seat: Seat, buried: number) => {
      const others = new Set([...all].filter((id) => id !== seat.id))
      const zero = frame.locate(seat.at, 760)[2]
      return Array.from(standingVertices(frame, false, flat, buried, others).slice(bare.get(buried)))
        .filter((_, i) => i % 6 === 2)
        .map((z) => (z - zero) / frame.metre)
    }
    for (const seat of seats) {
      const up = heights(seat, BURIED)
      const deck = seat.deck === undefined ? 0 : seat.deck - 760
      expect(Math.max(...up)).toBeCloseTo(deck + seatKinds[seat.kind].height, 1)
      expect(Math.min(...up)).toBeCloseTo(seat.deck === undefined ? -BURIED : deck, 1)
      expect(heights(seat, 0).length > 0).toBe(seat.deck === undefined)
    }
  })

  it('shows none before the shelter or lot that it belongs to', () => {
    const { opened } = readCampusHistory(historyFile)
    const year = (id: string) => opened.find((item) => item.id === id)!.year
    for (const [id, first] of [
      ['seat-bus-shelter', year('bus-shelter')],
      ['seat-mccaffray-lot', year('lot-admin')],
      ['seat-10-loop', opened.find(({ building }) => building === '10')!.year],
      ['seat-sport-lawn', opened.find(({ building }) => building === '14')!.year],
    ] as const) {
      expect(notStanding(first - 1)).toContain(id)
      expect(notStanding(first)).not.toContain(id)
    }
  })
})
