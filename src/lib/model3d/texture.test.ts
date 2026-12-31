import { describe, expect, it } from 'vitest'
import { writeGlb } from './glb'
import type { MeshPart, Model3d } from './model'
import { writeModel } from './writeModel'

/** The smallest PNG there is: one grey pixel. */
const png = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNoAAAAggCBd81ytgAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
)
const pad: MeshPart = {
  name: 'Ground',
  positions: [0, 0, 5, 10, 0, 5, 10, 10, 5, 0, 10, 5],
  indices: [0, 1, 2, 0, 2, 3],
  color: [0.5, 0.5, 0.5],
}
const draped: MeshPart = { ...pad, texture: { uvs: [0, 1, 1, 1, 1, 0, 0, 0], image: png, mime: 'image/png' } }
const wall: MeshPart = { ...pad, name: 'Walls' }
const model = (parts: MeshPart[]): Model3d => ({
  name: 'Block',
  parts,
  origin: { kind: 'lonlat', longitude: -1.8575, latitude: 51.4157, elevation: 150 },
  notes: [],
})
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

function read(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer)
  const length = view.getUint32(12, true)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the file is read as any reader would, untyped
  const gltf = JSON.parse(text(bytes.subarray(20, 20 + length))) as any
  const bin = bytes.slice(28 + length)
  const slice = (i: number) => {
    const { byteOffset, byteLength } = gltf.bufferViews[i]
    expect(byteOffset % 4).toBe(0)
    return bin.slice(byteOffset, byteOffset + byteLength)
  }
  return { gltf, slice }
}

describe('a part with a picture', () => {
  it('retains optional alpha and colour while sharing the original picture', () => {
    const marker = {
      ...draped,
      color: [1, 0, 0] as const,
      opacity: 0.6,
      texture: { ...draped.texture!, tint: true, useAlpha: true },
    }
    const { gltf } = read(writeGlb(model([draped, marker, { ...marker, opacity: 1 }])))
    expect(gltf.images).toHaveLength(1)
    expect(gltf.materials[0]).not.toHaveProperty('alphaMode')
    expect(gltf.materials[1]).toMatchObject({
      alphaMode: 'BLEND',
      pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 0.6], baseColorTexture: { index: 0 } },
    })
    expect(gltf.materials[2].alphaMode).toBe('BLEND')
  })
  it('keeps equal colours with different opacities separate in GLB and MTL', () => {
    const m = model([wall, { ...wall, name: 'Window', opacity: 0.35 }])
    const { gltf } = read(writeGlb(m))
    expect(gltf.materials).toHaveLength(2)
    expect(gltf.materials[0]).not.toHaveProperty('alphaMode')
    expect(gltf.materials[1].alphaMode).toBe('BLEND')
    expect(gltf.materials[1].pbrMetallicRoughness.baseColorFactor[3]).toBe(0.35)
    const mtl = text(writeModel(m, 'obj').files[1].bytes)
    expect(mtl.match(/^d .+$/gm)).toEqual(['d 1', 'd 0.35'])
    for (const opacity of [-1, 1.01, NaN]) expect(() => writeGlb(model([{ ...wall, opacity }]))).toThrow(/opacity/)
  })
  it('goes into a glb whole: coordinates, image, sampler and material', () => {
    const { gltf, slice } = read(writeGlb(model([wall, draped])))
    const [plain, ground] = gltf.meshes.map((m: { primitives: unknown[] }) => m.primitives[0])
    expect(plain.attributes.TEXCOORD_0).toBeUndefined()
    const uv = gltf.accessors[ground.attributes.TEXCOORD_0]
    expect(uv).toMatchObject({ componentType: 5126, count: 4, type: 'VEC2' })
    expect([...new Float32Array(slice(uv.bufferView).buffer)]).toEqual([0, 1, 1, 1, 1, 0, 0, 0])
    const material = gltf.materials[ground.material]
    // No colour factor: it would tint the picture.
    expect(material.pbrMetallicRoughness).toEqual({
      baseColorTexture: { index: 0 },
      metallicFactor: 0,
      roughnessFactor: 0.9,
    })
    expect(gltf.textures).toEqual([{ source: 0, sampler: 0 }])
    expect(gltf.samplers).toHaveLength(1)
    expect(gltf.images).toEqual([{ bufferView: expect.any(Number), mimeType: 'image/png' }])
    // An image's view has no vertex or index target.
    expect(gltf.bufferViews[gltf.images[0].bufferView].target).toBeUndefined()
    expect(slice(gltf.images[0].bufferView)).toEqual(png)
    expect(gltf.extensionsUsed).toBeUndefined()
    expect(gltf.materials[plain.material].pbrMetallicRoughness.baseColorFactor).toHaveLength(4)
  })

  it('writes a shared picture once, and says when it is to be shown unlit', () => {
    const again = { ...draped, name: 'Again', doubleSided: true, texture: { ...draped.texture!, unlit: true } }
    const { gltf } = read(writeGlb(model([draped, again])))
    expect(gltf.images).toHaveLength(1)
    expect(gltf.materials).toHaveLength(2)
    expect(gltf.materials[1]).toMatchObject({ doubleSided: true, extensions: { KHR_materials_unlit: {} } })
    expect(gltf.extensionsUsed).toEqual(['KHR_materials_unlit'])
  })

  it('adds nothing to a file without one', () => {
    const { gltf } = read(writeGlb(model([pad])))
    for (const key of ['images', 'textures', 'samplers', 'extensionsUsed']) expect(gltf).not.toHaveProperty(key)
  })

  it('is left out of OBJ and STL, which say so', () => {
    for (const format of ['obj', 'stl'] as const) {
      const file = writeModel(model([wall, draped]), format)
      expect(file.notes.join(' ')).toMatch(/no pictures: the one on Ground\./)
      expect(file.files[0].bytes).not.toHaveLength(0)
      expect(writeModel(model([wall]), format).notes.join(' ')).not.toMatch(/pictures/)
    }
    expect(text(writeModel(model([draped]), 'obj').files[0].bytes)).toMatch(/^# Left out.*the one on Ground\.$/m)
    expect(writeModel(model([draped]), 'glb').notes.join(' ')).not.toMatch(/pictures/)
  })

  it('is refused when it would break the file', () => {
    const bad = (texture: Partial<NonNullable<MeshPart['texture']>>) => () =>
      writeGlb(model([{ ...draped, texture: { ...draped.texture!, ...texture } }]))
    expect(bad({ uvs: [0, 1] })).toThrow(/do not match/)
    expect(bad({ uvs: [0, 1, 1, 1, 1, 0, 0, NaN] })).toThrow(/not a number/)
    expect(bad({ mime: 'image/jpeg' })).toThrow(/not image\/jpeg/)
  })
})

describe('an STL for printing', () => {
  it('is in millimetres of the print, and says so', () => {
    const { files, notes } = writeModel(model([pad]), 'stl', 'block', { printScale: 2500 })
    const view = new DataView(files[0].bytes.buffer)
    // The first triangle's second corner: 10 m east, 5 m up, at 1:2,500.
    expect(view.getFloat32(84 + 24, true)).toBeCloseTo(4, 6)
    expect(view.getFloat32(84 + 32, true)).toBeCloseTo(2, 6)
    expect(text(files[0].bytes.subarray(0, 80))).toMatch(/^PGMaps Block; mm at 1:2500, Z up/)
    expect(notes.join(' ')).toMatch(/millimetres of a print at 1:2,500/)
    expect(() => writeModel(model([pad]), 'stl', 'block', { printScale: 0 })).toThrow(/print scale/)
  })
})
