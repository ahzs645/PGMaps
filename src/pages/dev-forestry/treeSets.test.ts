import { describe, expect, it } from 'vitest'
import { drawnTrees } from '@/lib/engines/drawnTrees'
import { buildLiveScene } from '@/lib/engines/liveScene'
import { treePlane } from '@/lib/trees/treeRecord'
import { burntStands, withBurntStands } from './burntStands'
import { placeTrees, type TreeInstance } from './forest'
import { convertTreeList, readTreeList } from './stand/treeListImport'
import { listedTrees, placedTrees } from './treeSets'

const ORIGIN = { lng: -122.7, lat: 53.9 }
const box = (west: number, south: number, east: number, north: number): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ],
})
const placed = placeTrees({
  stands: [],
  clearings: [],
  centre: ORIGIN,
  radiusMeters: 100,
  spacingMeters: 8,
  seed: 1,
  maxTrees: 2000,
})

describe('the road view’s trees as the shared record', () => {
  it('says a placed stem is the rule’s, and nothing of whether it is alive', () => {
    expect(placed.length).toBeGreaterThan(50)
    const trees = placedTrees(placed, ORIGIN)
    const plane = treePlane(ORIGIN)
    placed.forEach((stem, i) => {
      const tree = trees.at(i)
      const [lng, lat] = plane.lngLat(tree.east, tree.north)
      expect(lng).toBeCloseTo(stem.lng, 9)
      expect(lat).toBeCloseTo(stem.lat, 9)
      expect(tree).toMatchObject({
        height: stem.heightMeters,
        crownWidth: stem.heightMeters * stem.slenderness,
        crownFrom: 'rule',
        species: stem.species,
        growth: 'tree',
        found: 'regional',
        state: null,
      })
    })
  })

  it('names no species for a shrub, which only the older drawings give one', () => {
    const shrub: TreeInstance = { ...placed[0], species: 'aspen', form: 'shrub', source: 'inventory' }
    expect(placedTrees([shrub], ORIGIN).at(0)).toMatchObject({ species: null, growth: 'shrub', found: 'inventory' })
  })

  it('carries a burnt stand’s dead to an engine as snags, the rest alive', () => {
    const fires = [{ geometry: box(-122.7, 53.89, -122.69, 53.91), year: 2024 }]
    const burnt = burntStands(fires, [-122.71, 53.89, -122.69, 53.91], 2026)
    const drawn = withBurntStands(placed, burnt)
    const trees = placedTrees(drawn, ORIGIN)
    const dead = drawn.filter((stem) => stem.lng > -122.7 && stem.heightMeters > 1.5).length
    expect(dead).toBeGreaterThan(0)
    expect(dead).toBeLessThan(placed.length)
    const scene = buildLiveScene({
      origin: ORIGIN,
      shape: { near: { spacing: 10, half: 200 } },
      groundAt: () => 700,
      trees: drawnTrees(trees, (tree) => ({ species: tree.species! })),
      treeSource: 'generated',
      camera: { position: [0, 0, 702], bearingDegrees: 0, pitchDegrees: 0, verticalFovDegrees: 40 },
    })
    expect(scene.treated!.count).toBe(dead)
    expect(scene.trees.count).toBe(placed.length - dead)
    const i = drawn.findIndex((stem) => stem.state === 'dead')
    expect(trees.at(i)).toMatchObject({ state: 'dead', stateFrom: 'rule' })
  })

  it('gives of an imported list only what the file says', () => {
    const read = readTreeList({
      name: 'trees.csv',
      text: 'longitude,latitude,height_m,crown_diameter_m,dbh_cm,species\n-122.7,53.9,21,4.5,30,SX\n-122.701,53.9,12,,,\n',
    })
    const { trees } = convertTreeList(read, read.suggested, { epsg: 4326, units: { height: 'm', diameter: 'cm' } })
    const set = listedTrees(trees, ORIGIN, ['2025-08-14'])
    expect(set.at(0)).toMatchObject({
      height: 21,
      crownWidth: 4.5,
      crownFrom: 'measured',
      dbhCm: 30,
      species: 'spruce',
      state: null,
      found: 'listed',
      surveyed: ['2025-08-14'],
    })
    expect(set.at(1)).toMatchObject({ height: 12, crownWidth: null, crownFrom: null, dbhCm: null, species: null })
  })
})
