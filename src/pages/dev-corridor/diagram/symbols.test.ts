import { Box3, BufferGeometry, Float32BufferAttribute, Texture, Vector3 } from 'three'
import { describe, it, expect } from 'vitest'
import { createItem, isSymbol, symbolGroups } from './items'
import { newProject, parseProject } from './model'
import { objectMesh } from './render/objects'
import { cleanup } from './render/siteMesh'
import { symbolPaths } from './symbolPaths'
import { domePaths, windArrows } from './render/sky'
import { pictureUV } from './export/geometry'

const p = newProject(true)
const symbols = symbolGroups.flatMap((g) => g.kinds).filter(isSymbol)
describe('diagram symbols', () => {
  it('draws winds from the meteorological bearing and puts the dome on the elevated site', () => {
    const wind = windArrows(p, { bearing: 270, speed: 5, enabled: true })
    expect(wind.bands).toHaveLength(3)
    expect(wind.at(0)[0]).toBeCloseTo(-1.14 * p.radius)
    expect(wind.at(1)[0] - wind.at(0)[0]).toBeCloseTo(wind.length)
    expect(wind.at(1)[2]).toBeCloseTo(0)
    expect(wind.bands[1].marker(1)).toEqual(wind.at(1))
    const paths = domePaths({ ...p, style: { ...p.style, elevation: 40 } })
    expect(paths).toHaveLength(6)
    for (const path of paths) {
      expect(path[0][1]).toBe(40)
      expect(path.at(-1)![1]).toBeCloseTo(40)
      expect(Math.max(...path.map(([, y]) => y))).toBeCloseTo(40 + p.radius * p.style.sunScale * p.style.scale, 0)
    }
  })
  it('keeps the texture orientation and transforms of imported and instanced meshes', () => {
    const geo = new BufferGeometry()
    geo.setAttribute('uv', new Float32BufferAttribute([0, 0.25, 1, 1], 2))
    expect(Array.from(pictureUV(geo, 2)!)).toEqual([0, 0.75, 1, 0])
    const map = new Texture()
    map.flipY = false
    map.repeat.x = 0.5
    map.offset.x = 0.125
    const uv = [0.125, 0.25, 0.625, 1]
    expect(Array.from(pictureUV(geo, 4, map)!)).toEqual([...uv, ...uv])
    map.channel = 1
    expect(pictureUV(geo, 2, map)).toBeUndefined()
    map.dispose()
    geo.dispose()
  })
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
