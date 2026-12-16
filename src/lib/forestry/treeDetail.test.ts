import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { catalog } from './forestSimulation'
import type { TreeInstance } from './treeModel'
import { decodeTreeLibrary, detailLevel, inView, meshCoverage, projectionEye, treeForm } from './treeDetail'

describe('generated tree renderer', () => {
  it('loads three progressively simpler meshes per species and snag from the shipped asset', () => {
    const data = JSON.parse(gunzipSync(readFileSync(new URL('./trees.generated.json.gz', import.meta.url))).toString())
    const { models, needle, broad } = decodeTreeLibrary(data)
    for (const form of [...catalog.entries.map((e) => e.key), 'snag']) {
      const [near, mid, far] = models[form]
      expect(near.indices.length).toBeGreaterThan(mid.indices.length)
      expect(mid.indices.length).toBeGreaterThan(far.indices.length)
      for (const mesh of models[form]) {
        const flags = mesh.vertices.filter((_, i) => i % 16 === 14)
        expect(flags.includes(255)).toBe(form !== 'snag')
      }
    }
    expect(needle.some(Boolean)).toBe(true)
    expect(broad.some(Boolean)).toBe(true)
    data.models.pine[0].vertices = 'AAAA'
    expect(() => decodeTreeLibrary(data)).toThrow(/geometry/)
  })
  it('keeps inventory species separate from illustrative forms and dead trees', () => {
    const tree: TreeInstance = {
      lng: 0,
      lat: 0,
      elevationMeters: 0,
      heightMeters: 20,
      tone: 0.1,
      variant: 1,
      slenderness: 0.2,
      species: 'aspen',
    }
    expect(treeForm(tree, 'inventory')).toBe('aspen')
    expect(treeForm(tree, 'conifer')).toBe('spruce')
    expect(treeForm(tree, 'bare')).toBe('snag')
    expect(tree.species).toBe('aspen')
  })
  it('uses camera position independent of depth and retains crowns crossing a clip boundary', () => {
    const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, -2, -3, 0, 4]
    expect(projectionEye(m)).toEqual([2, 3, 4])
    m[10] = 7
    expect(projectionEye(m)).toEqual([2, 3, 4])
    expect(inView(m, 7, 3, 0, 1)).toBe(true)
    expect(inView(m, 8, 3, 0, 1)).toBe(false)
    expect(projectionEye(new Float32Array(16))).toBeNull()
  })
  it('fades only the last 20 m of the coarsest level to silhouettes', () => {
    expect([0, 54, 55, 119, 120, 189, 190, 1000].map(detailLevel)).toEqual([0, 0, 1, 1, 2, 2, -1, -1])
    expect([0, 170, 180, 190, 300].map(meshCoverage)).toEqual([1, 1, 0.5, 0, 0])
  })
})
