import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { treePlane, type TreeRecord } from '@/lib/trees/treeRecord'
import { mercatorX, mercatorY, readForest } from './forest'
import { mapTrees, rideTrees } from './treeSets'

const file = readFileSync(new URL('./data/hart-trees.bin', import.meta.url))
const forest = readForest(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer)

/** What the detector cannot tell. */
const notKnown = (tree: TreeRecord) => ({
  species: tree.species,
  state: tree.state,
  dbhCm: tree.dbhCm,
  crownBase: tree.crownBase,
  surveyed: tree.surveyed,
})
const NOTHING = { species: null, state: null, dbhCm: null, crownBase: null, surveyed: null }

describe('a hill’s trees as the shared record', () => {
  it('reads the map’s file where and as tall as the map draws it, its crowns a rule', () => {
    const trees = mapTrees(forest)
    expect(trees.length).toBe(forest.count)
    const plane = treePlane(trees.origin)
    for (let i = 0; i < trees.length; i += 997) {
      const tree = trees.at(i)
      const [lng, lat] = plane.lngLat(tree.east, tree.north)
      expect(mercatorX(lng) - forest.origin[0]).toBeCloseTo(forest.x[i], 11)
      expect(mercatorY(lat) - forest.origin[1]).toBeCloseTo(forest.y[i], 11)
      expect(tree).toMatchObject({
        foot: forest.foot[i],
        height: forest.height[i],
        crownWidth: forest.crown[i] * 2,
        crownFrom: 'rule',
        found: 'detected',
      })
      expect(notKnown(tree)).toEqual(NOTHING)
    }
  })

  it('reads the ride’s trees about a window’s centre', () => {
    const found = [{ x: 310, z: 250, heightM: 18, crownM: 2.5 }]
    const tree = rideTrees(found, { x: 300, z: 278 }, { lng: -122.8, lat: 54 }, (x, z) => x + z).at(0)
    expect(tree).toMatchObject({ east: 10, north: 28, foot: 560, height: 18, crownWidth: 5, crownFrom: 'rule' })
    expect(notKnown(tree)).toEqual(NOTHING)
  })
})
