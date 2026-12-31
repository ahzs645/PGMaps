import { describe, it, expect } from 'vitest'
import * as T from 'three'
import { createItem } from './items'
import { assignMaterial, createMaterial, editSurface, resolved, surfaceFor, usedMaterials, withPart } from './materials'
import { newProject, parseProject } from './model'
import { inUse } from './state/project'
import { animateObject, objectMesh, reposition } from './render/objects'
import { inspectModel, instance, mapUV } from './render/media'
import { cleanup } from './render/siteMesh'

const basic = newProject(true)
const box = createItem(basic, 'box', 'default', 'a')
const model = { ...createItem(basic, 'model', 'default', 'b'), asset: 'file' }
const file = 'data:model/gltf-binary;base64,e30='
const p = { ...basic, items: [box, model], assets: { file } }
const part = { id: 'part-1', name: 'Foundation', colour: '#11c415', opacity: 0.8 }
describe('scene materials and local layers', () => {
  it('shares a surface between a box and a model layer, and detaches a copy', () => {
    const first = createMaterial(p, ['a'], 'm')
    const linked = assignMaterial(first, ['b'], 'm', part)
    const blue = editSurface(linked, ['a'], { colour: '#1133aa', opacity: 0.4 })
    expect(resolved(blue, blue.items[0]).colour).toBe('#1133aa')
    expect(surfaceFor(blue, blue.items[1], part)).toMatchObject({ colour: '#1133aa', opacity: 0.4 })
    expect(surfaceFor(blue, blue.items[1]).opacity).toBe(1)
    expect(usedMaterials(blue)).toEqual(new Set(['m']))
    const local = assignMaterial(blue, ['b'], undefined, part)
    const red = editSurface(local, ['a'], { colour: '#cc4433' })
    expect(surfaceFor(red, red.items[1], part).colour).toBe('#1133aa')
    expect(parseProject(JSON.parse(JSON.stringify(red))).items[1].parts?.['part-1'].surface?.colour).toBe('#1133aa')
    expect(() => parseProject({ ...red, materials: [] })).toThrow(/material/)
  })
  it('keeps textures and masks used only in a layer or scene material', () => {
    const linked = createMaterial(p, ['a'], 'm')
    const source = editSurface(linked, ['a'], { texture: 'paint' })
    const layer = editSurface(source, ['b'], { mask: 'image', maskImage: 'mask' }, part)
    const clean = inUse({ ...layer, assets: { file, paint: 'a', mask: 'b', unused: 'c' } })
    expect(clean.assets).toEqual({ file, paint: 'a', mask: 'b' })
    expect(() => parseProject({ ...layer, assets: { file, paint: file, mask: file } })).toThrow(/material/)
  })
  it('uses independent model instances, keeping the original material and UV coordinates intact', () => {
    const original = new T.Group()
    const mesh = new T.Mesh(new T.BoxGeometry(), new T.MeshBasicMaterial({ color: part.colour }))
    original.add(mesh)
    const copy = instance(original, withPart(model, part, { hidden: true }), p, new Map())
    expect(copy.children[0].visible).toBe(false)
    expect(mesh.visible).toBe(true)
    const geometry = mesh.geometry.clone()
    geometry.deleteAttribute('uv')
    mapUV(geometry, 'fit')
    expect(geometry.attributes.uv.count).toBe(geometry.attributes.position.count)
    expect(Math.min(...geometry.attributes.uv.array)).toBe(0)
    expect(Math.max(...geometry.attributes.uv.array)).toBe(1)
    cleanup(original)
    cleanup(copy)
    geometry.dispose()
  })
  it('reuses geometry on drag and animates a clipping plane without distorting the model', () => {
    const source = { ...box, motion: 'wipe' as const }
    const root = objectMesh(source, p, () => 10, new Map())
    const [child] = root.children[0].children
    expect(reposition(root, { ...source, x: 18, y: 12 }, p, () => 10)).toBe(true)
    expect(root.children[0].children[0]).toBe(child)
    expect(root.position.toArray()).toEqual([18, 22, 0])
    animateObject(root, p, 800, true)
    expect(root.scale.toArray()).toEqual([1, 1, 1])
    expect((child as T.Mesh<T.BufferGeometry, T.Material>).material.clippingPlanes).toHaveLength(1)
    animateObject(root, p, 800, false)
    expect((child as T.Mesh<T.BufferGeometry, T.Material>).material.clippingPlanes).toBeNull()
    cleanup(root)
  })
})
describe('model file boundary', () => {
  const bytes = (record: unknown) => new TextEncoder().encode(JSON.stringify(record))
  const gltf = { asset: { version: '2.0' }, meshes: [{}] }
  it('requires a bounded glTF tree before building any scene nodes', () => {
    const check = (nodes: unknown[]) => () => inspectModel(bytes({ ...gltf, nodes }))
    expect(check([{ children: [1, 2] }, {}, {}])).not.toThrow()
    expect(check([{ children: [1] }, { children: [0] }])).toThrow(/hierarchy/)
    expect(check([{ children: [2] }, { children: [2] }, {}])).toThrow(/hierarchy/)
    expect(check([{ children: [12] }])).toThrow(/hierarchy/)
  })
  it('rejects linked files, broken containers and oversized buffers before decoding', () => {
    expect(() => inspectModel(bytes({ ...gltf, buffers: [{ uri: 'files/mesh.bin' }] }))).toThrow(/Embed/)
    expect(() => inspectModel(bytes({ ...gltf, images: [{ uri: 'https://example.org/texture.png' }] }))).toThrow(
      /Embed/,
    )
    expect(() => inspectModel(bytes({ ...gltf, buffers: [{ byteLength: 10_500_000 }] }))).toThrow(/detailed/)
    const broken = new Uint8Array(32)
    broken.set([103, 108, 84, 70, 2])
    expect(() => inspectModel(broken)).toThrow(/incomplete/)
  })
})
