import { Box3, Vector3 } from 'three'
import { describe, it, expect } from 'vitest'
import { createItem, isSymbol, symbolGroups } from './items'
import { newProject, parseProject } from './model'
import { objectMesh } from './render/objects'
import { cleanup } from './render/siteMesh'
import { symbolPaths } from './symbolPaths'

const p = newProject(true)
const symbols = symbolGroups.flatMap((g) => g.kinds).filter(isSymbol)
describe('diagram symbols', () => {
  it('has unique and serializable entries in all five symbol groups', () => {
    expect(new Set(symbols).size).toBe(20)
    expect(symbols.length).toBe(20)
    const items = symbols.map((kind) => createItem(p, kind, 'default', kind))
    expect(parseProject({ ...p, items }).items).toEqual(items)
  })
  it.each(symbols.filter((k) => k !== 'text'))('draws %s at the specified size without a GPU', (kind) => {
    const item = createItem(p, kind, 'default', kind)
    const obj = objectMesh(item, p, () => 0, new Map())
    const box = new Box3().setFromObject(obj)
    const size = box.getSize(new Vector3())
    expect(size.x).toBeCloseTo(item.w)
    expect(size.y).toBeCloseTo(item.h)
    expect(size.z).toBeCloseTo(item.d)
    expect(box.min.y).toBeCloseTo(item.y)
    expect(obj.userData.layer).toBe('symbols')
    for (const face of symbolPaths(kind) ?? []) {
      for (const ring of face) {
        expect(ring.length).toBeGreaterThanOrEqual(3)
        expect(ring.flat().every((v) => Math.abs(v) <= 0.50001)).toBe(true)
      }
    }
    cleanup(obj)
  })
})
