import { describe, expect, it } from 'vitest'
import { clusterPhotoTrees } from './sceneClusters'
import { SCENE_TREE_FIELDS } from '@/lib/engines/sceneComponents'
import type { ScenePackage } from '@/lib/engines/scenePackage'

const origin = { lng: -122, lat: 54, elevationMeters: 610 }
const stride = SCENE_TREE_FIELDS.length
const standAt = (lng: number) => (lng < origin.lng ? 0 : 1)

function sample(reverse = false) {
  const rows = Array.from({ length: 400 }, (_, i) => {
    const x = ((i % 40) - 19.5) * 3
    const y = Math.floor(i / 40) * 3
    const species = (i + Math.floor(i / 40)) % 2
    return {
      id: 'g:anchor:1:' + x + ':' + y,
      row: [x, y, 610 + i / 10, species, 9 + i / 20, 4 + i / 300, 0.4, 0.25, 0, 1, 0, 1],
    }
  })
  if (reverse) rows.reverse()
  const trees: ScenePackage['trees'] = {
    fields: SCENE_TREE_FIELDS,
    count: rows.length,
    species: ['aspen', 'spruce'],
    data: rows.flatMap((r) => r.row),
    ids: rows.map((r) => r.id),
  }
  return { origin, trees }
}

function rows(table: ScenePackage['trees']) {
  return Array.from({ length: table.count }, (_, i) => table.data.slice(i * stride, (i + 1) * stride))
}

describe('fixed photo inventory clustering', () => {
  it('forms patches without changing sites or moving tree descriptions across stands', () => {
    const scene = sample()
    const before = rows(scene.trees)
    const grouped = clusterPhotoTrees(scene, standAt)
    const after = rows(grouped)
    expect(rows(scene.trees)).toEqual(before)
    expect(grouped.ids).toEqual(scene.trees.ids)
    expect(after.map((r) => r.slice(0, 3))).toEqual(before.map((r) => r.slice(0, 3)))
    for (const east of [true, false]) {
      const trees = (rr: number[][]) =>
        rr
          .filter((r) => r[0] > 0 === east)
          .map((r) => r.slice(3).join())
          .sort()
      expect(trees(after)).toEqual(trees(before))
    }
    const adjacent = after.filter((r, i) => i % 40 !== 0 && r[3] === after[i - 1][3])
    expect(adjacent.length).toBeGreaterThan(260)
    expect(rows(clusterPhotoTrees(sample(true), standAt)).reverse()).toEqual(after)
    expect(clusterPhotoTrees({ origin, trees: grouped }, standAt)).toEqual(grouped)
  })
  it('can place deciduous groups by an optional photo cue within each stand', () => {
    const scene = sample()
    const result = clusterPhotoTrees(scene, standAt, (_, y) => (y >= 15 ? 1 : -1))
    // The cue dominates in this fixture. In each half, 100 aspens fill the 100 northern sites.
    expect(rows(result).every((row) => row[3] === (row[1] >= 15 ? 0 : 1))).toBe(true)
    expect(clusterPhotoTrees(scene, standAt, () => 0)).toEqual(clusterPhotoTrees(scene, standAt))
  })
  it('protects measured, imported, regional, unlocated and non-generated stems', () => {
    const scene = sample()
    for (let i = 0; i < scene.trees.count; i++) {
      const row = i * stride
      switch (i % 5) {
        case 0:
          scene.trees.data[row + 8] = 22
          break
        case 1:
          scene.trees.data[row + 11] = 2
          break
        case 2:
          scene.trees.data[row + 11] = 0
          break
        case 3:
          scene.trees.ids![i] = 'p:fixed'
          break
        case 4:
          scene.trees.data[row + 1] = -5
          break
      }
    }
    expect(clusterPhotoTrees(scene, (_, lat) => (lat < origin.lat ? -1 : 0))).toEqual(scene.trees)
    delete scene.trees.ids
    expect(clusterPhotoTrees(scene, standAt)).toBe(scene.trees)
  })
  it('never exchanges trees with a different sampling band, expansion or form', () => {
    for (const field of ['band', 'expansion', 'form']) {
      const scene = sample()
      for (let i = 0; i < scene.trees.count; i++) {
        if (scene.trees.data[i * stride + 3] === 1) {
          if (field === 'band') scene.trees.ids![i] = 'g:anchor:2:' + i + ':0'
          else scene.trees.data[i * stride + scene.trees.fields.indexOf(field)] = field === 'form' ? 1 : 3
        }
      }
      expect(clusterPhotoTrees(scene, standAt)).toEqual(scene.trees)
    }
  })
})
