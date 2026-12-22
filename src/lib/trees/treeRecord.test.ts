import { describe, expect, it } from 'vitest'
import { localFrame } from '@/lib/geo/sceneCamera'
import { treePlane, treeSet, treesWith, unknownTree } from './treeRecord'

const ORIGIN = { lng: -118.12, lat: 50.96 }
const heights = Float32Array.of(12, 30, 4)
const trees = treeSet(3, ORIGIN, (i, tree) => {
  tree.east = i * 10
  tree.height = heights[i]
  if (i === 0) tree.species = 'spruce'
})

describe('the tree record', () => {
  it('leaves what a source does not say unknown, whatever the record held before', () => {
    const into = unknownTree()
    expect(trees.at(0, into)).toBe(into)
    expect(into.species).toBe('spruce')
    trees.at(1, into)
    expect(into).toEqual({ ...unknownTree(), east: 10, height: 30 })
    expect(trees.at(1)).toEqual(into)
    expect(Object.values(unknownTree()).filter((value) => value !== null)).toEqual([0, 0, 0])
  })

  it('lays what is learnt later over a set, and never changes the source', () => {
    const after = treesWith(trees, (tree) => {
      if (tree.height < 20) return
      tree.state = 'dead'
      tree.stateFrom = 'rule'
    })
    expect([0, 1, 2].map((i) => after.at(i).state)).toEqual([null, 'dead', null])
    expect(after.at(1).height).toBe(30)
    expect(trees.at(1).state).toBeNull()
  })

  it('reads its plane as a map’s local frame does, both ways', () => {
    const plane = treePlane(ORIGIN)
    const frame = localFrame([ORIGIN.lng, ORIGIN.lat])
    for (const [east, north] of [
      [0, 0],
      [350.25, -1200.5],
      [-7000, 4000],
    ]) {
      const [lng, lat] = plane.lngLat(east, north)
      const point = frame.point(east, north)
      expect(lng).toBeCloseTo(point.lng, 10)
      expect(lat).toBeCloseTo(point.lat, 10)
      const back = plane.offset(lng, lat)
      expect(back[0]).toBeCloseTo(east, 5)
      expect(back[1]).toBeCloseTo(north, 5)
    }
  })
})
