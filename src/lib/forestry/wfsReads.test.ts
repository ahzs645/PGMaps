import type { MultiPolygon, Position } from 'geojson'
import { describe, expect, it } from 'vitest'
import { MAX_READ_VERTICES, partGroups, PER_PART, ringFilter, ringsFilter, TOGETHER } from './wfsReads'

const ring = (west: number, south: number, east: number, north: number): Position[] => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south],
]
const shape = (...rings: Position[][]): MultiPolygon => ({ type: 'MultiPolygon', coordinates: rings.map((r) => [r]) })
// An L, and a square in its notch that shares no point with it, though the L's box takes it in.
const L: Position[] = [
  [-122.5, 54],
  [-122.49, 54],
  [-122.49, 54.004],
  [-122.496, 54.004],
  [-122.496, 54.01],
  [-122.5, 54.01],
  [-122.5, 54],
]
const NOTCH = ring(-122.494, 54.006, -122.491, 54.009)

describe('putting a footprint’s parts into reads', () => {
  it('reads each part on its own by default, as before', () => {
    const parts = shape(ring(-122.5, 54, -122.49, 54.01), ring(-122.4, 54, -122.39, 54.01))
    expect(partGroups(parts)).toEqual([[parts.coordinates[0][0]], [parts.coordinates[1][0]]])
    expect(partGroups(parts, false, PER_PART)).toHaveLength(2)
  })

  it('puts parts that share no point into one read, a MULTIPOLYGON', () => {
    const parts = shape(L, ring(-122.48, 54, -122.47, 54.01), NOTCH)
    const groups = partGroups(parts, false, TOGETHER)
    expect(groups).toEqual([[L, parts.coordinates[1][0], NOTCH]])
    expect(ringsFilter('GEOMETRY', groups[0])).toMatch(
      /^INTERSECTS\(GEOMETRY,SRID=4326;MULTIPOLYGON\(\(\(-122\.50000 54\.00000,.*\)\),\(\(.*\)\),\(\(.*\)\)\)\)$/,
    )
    // One ring is the POLYGON it always was.
    expect(ringsFilter('GEOMETRY', [L])).toBe(ringFilter('GEOMETRY', L))
  })

  it('reads apart parts that touch or overlap once printed, and hulls that overlap', () => {
    const touching = ring(-122.496, 54.006, -122.491, 54.009)
    expect(partGroups(shape(L, touching), false, TOGETHER)).toHaveLength(2)
    // A few centimetres apart on the ground, the same edge once rounded to five decimals.
    const nearly = ring(-122.4960004, 54.006, -122.491, 54.009)
    expect(partGroups(shape(L, nearly), false, TOGETHER)).toHaveLength(2)
    // The L's hull takes in the notch: read apart; its ring does not.
    expect(partGroups(shape(L, NOTCH), true, TOGETHER)).toHaveLength(2)
    expect(partGroups(shape(L, NOTCH), false, TOGETHER)).toHaveLength(1)
    // A ring inside another, sharing no edge, is not apart either.
    expect(
      partGroups(shape(ring(-122.5, 54, -122.4, 54.1), ring(-122.45, 54.05, -122.44, 54.06)), false, TOGETHER),
    ).toHaveLength(2)
  })

  it('keeps each read within its vertex limit', () => {
    const many = (n: number, west: number): Position[] => {
      const points: Position[] = Array.from({ length: n - 1 }, (_, i) => {
        const a = (2 * Math.PI * i) / (n - 1)
        return [west + 0.004 * Math.cos(a), 54 + 0.004 * Math.sin(a)]
      })
      return [...points, points[0]]
    }
    const big = Math.floor(MAX_READ_VERTICES / 2) + 1
    const parts = shape(many(big, -122.5), many(big, -122.48), many(10, -122.46))
    expect(partGroups(parts, false, TOGETHER).map((g) => g.length)).toEqual([2, 1])
    expect(partGroups(parts, false, { maxParts: 2, maxVertices: Infinity }).map((g) => g.length)).toEqual([2, 1])
  })
})
