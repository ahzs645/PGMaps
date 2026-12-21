import { describe, expect, it } from 'vitest'
import {
  TERRAIN_ONLY,
  effectiveGround,
  groundChoiceText,
  groundJoins,
  GROUND_LAYER_NAMES,
  groundShares,
  groundSource,
  groundStretches,
  isLayeredGround,
  parseGroundChoice,
  readingOrder,
  readsTerrainOnly,
  regionalBox,
  regionalCellM,
  storedGround,
  type GroundChoice,
} from './groundLayers'
import type { TerrainSource } from './types'

// A terrain with ground west of longitude -122.5 only, and a regional DEM everywhere, 100 m lower.
const terrain: TerrainSource = { elevationAt: (lon) => (lon < -122.5 ? 800 + lon : Number.NaN) }
const regional: TerrainSource = { elevationAt: (lon) => 700 + lon }
const both: GroundChoice = { order: ['terrain', 'regional'], read: ['terrain', 'regional'], priority: 'finer' }

describe('the ground the road reads', () => {
  it('reads the terrain alone, as the same source object, when nothing is chosen', () => {
    expect(effectiveGround(undefined, { kind: 'geotiff', epsg: 3157 })).toBe(TERRAIN_ONLY)
    expect(groundSource([{ id: 'terrain', source: terrain }], terrain)).toBe(terrain)
    expect(groundSource([], terrain)).toBe(terrain)
    expect(storedGround(TERRAIN_ONLY)).toBeUndefined()
    expect(readsTerrainOnly(undefined)).toBe(true)
  })

  it('reads each point from the first layer with ground there, and names it', () => {
    const ground = groundSource(
      [
        { id: 'terrain', source: terrain },
        { id: 'regional', source: regional },
      ],
      terrain,
    )
    expect(isLayeredGround(ground)).toBe(true)
    expect(ground.elevationAt(-122.6, 54)).toBeCloseTo(800 - 122.6)
    expect(ground.elevationAt(-122.4, 54)).toBeCloseTo(700 - 122.4)
    expect(isLayeredGround(ground) && ground.layerAt(-122.4, 54)).toBe('regional')
    // The regional DEM first answers everywhere it has ground.
    const regionalFirst = groundSource(
      [
        { id: 'regional', source: regional },
        { id: 'terrain', source: terrain },
      ],
      terrain,
    )
    expect(regionalFirst.elevationAt(-122.6, 54)).toBeCloseTo(700 - 122.6)
    const none = groundSource(
      [
        { id: 'terrain', source: terrain },
        { id: 'regional', source: { elevationAt: () => Number.NaN } },
      ],
      terrain,
    )
    expect(none.elevationAt(-122.4, 54)).toBeNaN()
  })

  it('orders the layers by cell size, or as listed', () => {
    const cells = { terrain: 1, regional: regionalCellM(54) }
    expect(cells.regional).toBeGreaterThan(20)
    expect(cells.regional).toBeLessThan(25)
    expect(readingOrder(both, cells)).toEqual(['terrain', 'regional'])
    expect(readingOrder({ ...both, order: ['regional', 'terrain'] }, cells)).toEqual(['terrain', 'regional'])
    // A terrain coarser than the regional DEM reads after it.
    expect(readingOrder(both, { terrain: 30, regional: 22 })).toEqual(['regional', 'terrain'])
    expect(readingOrder({ ...both, order: ['regional', 'terrain'], priority: 'listed' }, cells)).toEqual([
      'regional',
      'terrain',
    ])
    // An unknown cell size reads last; a tie keeps the listed order.
    expect(readingOrder(both, { regional: 22 })).toEqual(['regional', 'terrain'])
    expect(readingOrder({ ...both, order: ['regional', 'terrain'] }, { terrain: 5, regional: 5 })).toEqual([
      'regional',
      'terrain',
    ])
    expect(readingOrder({ ...both, read: ['regional'] }, cells)).toEqual(['regional'])
  })

  it('cannot read the regional DEM beside a synthetic, regional or unplaced terrain', () => {
    expect(effectiveGround(both, { kind: 'demo', epsg: 3157 })).toBe(TERRAIN_ONLY)
    expect(effectiveGround(both, { kind: 'regional', epsg: 3857 })).toBe(TERRAIN_ONLY)
    expect(effectiveGround(both, { kind: 'geotiff', epsg: 3157 })).toBe(both)
  })

  it('finds the stretches each layer gives, from the terrain alone', () => {
    // Stations every 100 m from -122.7 eastward; the terrain ends at -122.5.
    const stations = [-122.7, -122.6, -122.55, -122.45, -122.4, -122.3].map((lon, i) => ({
      chainage: i * 100,
      coordinate: [lon, 54] as [number, number],
      groundElevation: i === 5 ? null : 1,
    }))
    const stretches = groundStretches(stations, ['terrain', 'regional'], terrain)
    expect(stretches).toEqual([
      { layer: 'terrain', start: 0, end: 250 },
      { layer: 'regional', start: 250, end: 400 },
    ])
    expect(groundShares(stretches, 500)).toEqual({ terrain: 50, regional: 30 })
    // Read alone, the terrain has nothing to say; the regional DEM read first gives every known station.
    expect(groundStretches(stations, ['terrain'], terrain)).toEqual([])
    expect(groundStretches(stations, ['regional', 'terrain'], terrain)).toEqual([
      { layer: 'regional', start: 0, end: 400 },
    ])
  })

  it('measures the step at each join, at the last terrain station, moving neither surface', () => {
    const stations = [-122.7, -122.6, -122.55, -122.45, -122.4].map((lon, i) => ({
      chainage: i * 100,
      coordinate: [lon, 54] as [number, number],
      groundElevation: 1,
    }))
    const stretches = groundStretches(stations, ['terrain', 'regional'], terrain)
    // At -122.55 the terrain reads 800 - 122.55 and the regional DEM 700 - 122.55: 100 m lower.
    expect(groundJoins(stretches, stations, terrain, regional)).toEqual([{ chainage: 250, stepM: -100 }])
    expect(groundJoins(stretches, stations, terrain, { elevationAt: () => Number.NaN })).toEqual([])
    expect(groundJoins([], stations, terrain, regional)).toEqual([])
  })

  it('parses a stored choice and refuses one that reads nothing', () => {
    expect(parseGroundChoice({ order: ['regional'], read: ['regional', 'terrain'], priority: 'listed' })).toEqual({
      order: ['regional', 'terrain'],
      read: ['regional', 'terrain'],
      priority: 'listed',
    })
    expect(() => parseGroundChoice({ order: ['terrain'], read: [], priority: 'finer' })).toThrow(/at least one/)
    expect(() => parseGroundChoice({ order: ['terrain', 'terrain'], read: ['terrain'], priority: 'finer' })).toThrow()
    expect(() => parseGroundChoice({ order: [], read: ['lidar'], priority: 'finer' })).toThrow()
    expect(() => parseGroundChoice({ order: [], read: ['terrain'], priority: 'best' })).toThrow()
  })

  it('says the choice in a sentence, and boxes the roads with a margin', () => {
    expect(groundChoiceText(both, GROUND_LAYER_NAMES)).toBe(
      'Reads the terrain and the regional DEM, the finer cells first',
    )
    expect(groundChoiceText({ ...both, priority: 'listed', order: ['regional', 'terrain'] }, GROUND_LAYER_NAMES)).toBe(
      'Reads the regional DEM, then the terrain',
    )
    const box = regionalBox(
      [
        [-122.5, 54],
        [-122.4, 54.1],
      ],
      300,
    )!
    expect(box[1]).toBeCloseTo(54 - 300 / 111_320, 6)
    expect(box[2] - -122.4).toBeCloseTo(300 / (111_320 * Math.cos((54.05 * Math.PI) / 180)), 6)
    expect(regionalBox([], 300)).toBeNull()
  })
})
