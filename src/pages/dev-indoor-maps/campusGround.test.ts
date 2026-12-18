import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import { buildingVertices, type LidarBuilding } from './campusBuildings'
import grid from './campus-ground.json'
import {
  FLOOR_AGREES,
  floorOffset,
  groundReader,
  joinProfiles,
  networkSlopes,
  slopeClass,
  slopeLegend,
  slopeRuns,
  walkingMinutes,
  walkProfile,
  type GroundHeight,
} from './campusGround'
import { createWalking, type XY } from './walking'
import { SPORT_DATUM, SPORT_FOOT } from './sportCentre'

const read = (name: string) => readFileSync(new URL('./' + name, import.meta.url))
const json = (name: string) => JSON.parse(read(name).toString('utf8'))
const bytes = new Uint8Array(read('campus-ground.bin'))
const heightAt = groundReader(grid, bytes)
const network = createWalking(json('trails.json'), json('campus-paths.json'))
const buildings: LidarBuilding[] = json('campus-buildings.json')

const metre = 1 / 111_320
/** A straight walk north with a point every 10 m. */
const north = (metres: number): XY[] =>
  Array.from({ length: metres / 10 + 1 }, (_, i): XY => [-122.81, 53.89 + i * 10 * metre])
const along = ([, lat]: readonly number[]) => (lat - 53.89) / metre

describe('campus ground file', () => {
  it('is the file its description names, for the trails and the placement in use', () => {
    const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
    expect(digest(bytes)).toBe(grid.sha256)
    expect(grid.trails).toBe(network.walks.sourceSha256)
    expect(() => groundReader(grid, bytes.subarray(2))).toThrow()
    // prepare-ground.py places the doors with these numbers.
    const script = readFileSync(new URL('../../../scripts/indoor-maps/prepare-ground.py', import.meta.url), 'utf8')
    for (const value of fitCampus(original).matrix3857!.flat()) {
      const near = [...script.matchAll(/-?\d+\.\d{6,}/g)].map((m) => Number(m[0]))
      expect(near.some((n) => Math.abs(n - value) <= Math.abs(value) * 1e-9)).toBe(true)
    }
  })
  it('puts three of the four doors on their own floor and 07-211 a storey off', () => {
    const offsets = Object.fromEntries(grid.doors.map((d) => [d.room, floorOffset(d, grid.floor1)]))
    expect(Object.keys(offsets)).toHaveLength(4)
    for (const room of ['06-201', '04-238', '10-1314']) expect(Math.abs(offsets[room])).toBeLessThan(FLOOR_AGREES)
    expect(offsets['07-211']).toBeCloseTo(4.6, 1)
  })
  it('has no height away from the campus', () => {
    expect(heightAt([-122.9, 53.89])).toBeNull()
    expect(heightAt(network.anchor('P01').coordinate)).toBeGreaterThan(750)
  })
})

describe('slope of a walk', () => {
  it('reads an even grade, its climb and its direction', () => {
    const ramp: GroundHeight = (at) => 700 + along(at) * 0.08
    const up = walkProfile(north(100), ramp)
    expect(up.metres).toBeCloseTo(100, 0)
    expect(up.climb).toBeGreaterThan(7.4)
    expect(up.descent).toBe(0)
    expect(up.steepest?.grade).toBeCloseTo(8, 0)
    const down = walkProfile([...north(100)].reverse(), ramp)
    expect(down.climb).toBe(0)
    expect(down.steepest?.grade).toBeCloseTo(-8, 0)
  })
  it('does not add up the LiDAR’s own noise', () => {
    const noisy: GroundHeight = (at) => 700 + 0.04 * Math.sin(along(at))
    const flat = walkProfile(north(400), noisy)
    expect(flat.climb).toBe(0)
    expect(flat.points.every((p) => slopeClass(p.grade) === 'gentle')).toBe(true)
  })
  it('leaves an unmeasured stretch empty instead of bridging it', () => {
    const roofed: GroundHeight = (at) => (along(at) > 40 && along(at) < 60 ? null : 700)
    const { points, measured, metres } = walkProfile(north(100), roofed)
    expect(metres - measured).toBeGreaterThan(18)
    expect(slopeRuns(points).map((r) => r.slope)).toEqual(['gentle', 'unmeasured', 'gentle'])
  })
  it('keeps two legs of a trip on one axis', () => {
    const leg = walkProfile(north(50), (at) => 700 + along(at) * 0.1)
    const both = joinProfiles([leg, leg])
    expect(both.metres).toBeCloseTo(leg.metres * 2)
    expect(both.climb).toBeCloseTo(leg.climb * 2)
    expect(both.points.at(-1)!.distance).toBeCloseTo(both.metres)
    expect(joinProfiles([]).points).toEqual([])
  })
  it('classes grades at the accessible-design breaks and keys every class', () => {
    expect([0, -4.9, 5, 8.4, -13, null].map(slopeClass)).toEqual([
      'gentle',
      'gentle',
      'ramp',
      'steep',
      'very-steep',
      'unmeasured',
    ])
    expect(slopeLegend()).toHaveLength(4)
    expect([10, 72 * 5].map(walkingMinutes)).toEqual([1, 5])
  })
  it('covers the whole walking network', () => {
    const { lines, metres, steepest } = networkSlopes(network, heightAt)
    const drawn = Object.values(metres).reduce((a, b) => a + b, 0)
    const mapped = network.walks.edges.reduce((sum, e) => sum + (e.sourceRoute ? e.lengthMetres : 0), 0)
    expect(drawn / mapped).toBeCloseTo(1, 2)
    expect(metres.unmeasured / drawn).toBeLessThan(0.08)
    expect(new Set(lines.features.map((f) => f.properties.id)).size).toBe(35)
    expect(steepest.get('L12')).toBeLessThan(12)
  })
})

describe('LiDAR buildings', () => {
  it('stand in the ground they were measured with', () => {
    expect(buildings.map((b) => b.feature)).toEqual([187676, 187629])
    for (const { center, parts } of buildings) {
      const east = metre / Math.cos((center[1] * Math.PI) / 180)
      let beside = 0
      for (const { foot, vertices, rings } of parts)
        for (const i of rings.flat()) {
          const [x, y, top] = vertices.slice(i * 3, i * 3 + 3).map((v) => v / 100)
          expect(top).toBeGreaterThan(foot / 100)
          const ground = heightAt([center[0] + x * east, center[1] + y * metre])
          if (ground === null) continue
          beside++
          expect(foot / 100).toBeLessThan(ground)
        }
      expect(beside).toBeGreaterThan(0)
    }
  })
  it('become finite vertices at their own elevation', () => {
    for (const building of buildings) {
      const vertices = buildingVertices(building, [196, 219, 227], [132, 160, 171])
      expect(vertices.length % 18).toBe(0)
      expect(vertices.every(Number.isFinite)).toBe(true)
      const unit = 1 / (40075016.68557849 * Math.cos((building.center[1] * Math.PI) / 180))
      const heights = vertices.filter((_, i) => i % 6 === 2).map((z) => z / unit)
      expect(heights.reduce((a, b) => Math.min(a, b))).toBeGreaterThan(745)
      expect(heights.reduce((a, b) => Math.max(a, b))).toBeLessThan(810)
      expect(vertices.filter((_, i) => i % 6 > 2).every((c) => c >= 0 && c <= 1)).toBe(true)
    }
  })
  it('gives the Sport Centre walls that reach the ground round it', () => {
    const { geometry } = json('unbc-187677.geojson') as GeoJSON.Feature<GeoJSON.Polygon>
    const ground = geometry.coordinates[0].map(heightAt).filter((h) => h !== null)
    expect(ground.length).toBeGreaterThan(10)
    expect(Math.min(...ground)).toBeGreaterThan(SPORT_DATUM + SPORT_FOOT / 100)
  })
})
