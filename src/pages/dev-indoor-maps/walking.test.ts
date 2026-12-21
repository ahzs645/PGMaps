import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createWalking } from './walking'
const { anchor, walks, choices, onEdge, pathIds, point, totalLength, walkBetween, busLoopEntry } = createWalking(
  JSON.parse(readFileSync(new URL('./trails.json', import.meta.url), 'utf8')),
)

describe('UNBC outdoor network', () => {
  it('retains every source trace and keeps review-only decisions out of routing', () => {
    expect(pathIds).toHaveLength(19)
    expect(choices).toHaveLength(20)
    expect(totalLength).toBeCloseTo(4412.468585, 4)
    expect(Object.keys(walks.nodes)).toHaveLength(338)
    expect(walks.edges).toHaveLength(344)
    expect(walks.review).toHaveLength(35)
    expect(walks.edges.filter((e) => e.assumptionId)).toHaveLength(21)
    const crossings = Object.values(walks.nodes).flatMap((n) => n.assumptionIds ?? [])
    expect(crossings).toHaveLength(5)
    expect([...crossings, ...walks.edges.flatMap((e) => e.assumptionId ?? [])].sort()).toEqual(
      walks.review
        .filter((d) => d.status === 'assumed_applied')
        .map((d) => d.id)
        .sort(),
    )
  })
  it('matches all 190 supplied shortest distances and assumption lists, including the reverse routes', () => {
    // Digest of sorted verification.json testRoutes with distances to five decimal places.
    const lines: string[] = []
    const ids = Object.keys(walks.anchors).sort()
    for (const a of ids)
      for (const b of ids) {
        const trip = walkBetween(anchor(a), anchor(b))!
        expect(trip.coordinates[0]).toEqual(anchor(a).coordinate)
        expect(trip.coordinates.at(-1)).toEqual(anchor(b).coordinate)
        if (a === b) expect(trip.metres).toBe(0)
        else if (a < b) {
          expect(trip.metres).toBeCloseTo(walkBetween(anchor(b), anchor(a))!.metres, 7)
          lines.push(
            [
              a,
              b,
              trip.metres.toFixed(5),
              trip.contacts
                .map((d) => d.id)
                .sort()
                .join(' '),
            ].join(' '),
          )
        }
      }
    expect(lines).toHaveLength(190)
    expect(createHash('sha256').update(lines.sort().join('\n')).digest('hex')).toBe(
      '16ae7772b9650a9e0fd2e05c5c1a36ef57e322a5b5a31f3896b4ee23c2def0db',
    )
  })
  it('keeps the unresolved floor and missing Building 4 link visible when used', () => {
    const route = walkBetween(anchor('P01'), anchor('L16'))!
    expect(route.metres).toBeCloseTo(274.239, 3)
    expect(route.missing).toBe(true)
    expect(route.floorSensitive).toBe(true)
    expect(walkBetween(anchor('P01'), anchor('L12'))?.missing).toBe(false)
  })
  it('charges only the part between two taps on the same trail edge', () => {
    const edge = walks.edges[0]
    const [x, y] = point(edge.from),
      [u, v] = point(edge.to)
    const at = (t: number) => onEdge(edge.id, [x + t * (u - x), y + t * (v - y)])
    const result = walkBetween(at(0.8), at(0.3))!
    expect(result.metres).toBeCloseTo(edge.lengthMetres * 0.5, 6)
    expect(result.coordinates).toHaveLength(2)
    expect(walkBetween(at(0.25), at(0.25))?.metres).toBe(0)
    expect(walkBetween(at(0.5), anchor('P01'))!.coordinates[0]).toEqual(at(0.5).coordinate)
  })
  it('splits the bus loop at the south wall and avoids the part over buildings for mixed walks', () => {
    expect(busLoopEntry.split?.t).toBeCloseTo(0.542, 2)
    const approach = walkBetween(anchor('P01'), busLoopEntry, true)!
    expect(approach.metres).toBeCloseTo(81.8, 1)
    expect(approach.coordinates.at(-1)).toEqual(busLoopEntry.coordinate)
    expect(walkBetween(busLoopEntry, anchor('P01'), true)?.metres).toBeCloseTo(approach.metres)
    expect(walkBetween(busLoopEntry, anchor('L11'), true)).toBeNull()
    expect(walkBetween(busLoopEntry, anchor('L11'))?.floorSensitive).toBe(true)
  })
})
