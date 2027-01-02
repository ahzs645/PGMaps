import { describe, expect, it } from 'vitest'
import { fileBaseName, hexColor, originDescription, type Model3d } from './model'
import { MODEL_FORMATS, writeModel } from './writeModel'

const model: Model3d = {
  name: 'Spur 7: design surfaces',
  parts: [
    { name: 'Pad', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], color: hexColor('#a07845') },
    { name: 'Empty', positions: [], indices: [], color: [0, 0, 0] },
  ],
  origin: { kind: 'lonlat', longitude: -122.8, latitude: 53.9, elevation: 701.5 },
  notes: ['Display only.'],
}

describe('writeModel', () => {
  it('changes the up axis of positions, normals and notes together for OBJ and printed STL', () => {
    const mesh: Model3d = { ...model, parts: [{ ...model.parts[0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1] }] }
    const obj = writeModel(mesh, 'obj', 'pad', { upAxis: 'Z' })
    const text = new TextDecoder().decode(obj.files[0].bytes)
    expect(text).toContain('Z up (x east, y north, z up)')
    expect(text).toContain('v 0.000 1.000 0.000')
    expect(text).toContain('vn 0.0000 0.0000 1.0000')
    expect(obj.notes.join(' ')).toContain('Z up')
    const stl = writeModel(mesh, 'stl', 'pad', { upAxis: 'Y', printScale: 500 })
    expect(stl.notes.join(' ')).toContain('Y up')
    const bytes = stl.files[0].bytes
    expect(new TextDecoder().decode(bytes.slice(0, 80))).toContain('mm at 1:500, Y up')
    const facet = new DataView(bytes.buffer, bytes.byteOffset + 84, 48)
    expect(Array.from({ length: 12 }, (_, i) => facet.getFloat32(i * 4, true))).toEqual([
      0, 1, 0, 0, 0, 0, 2, 0, 0, 0, 0, -2,
    ])
    expect(writeModel(mesh, 'glb', 'pad', { upAxis: 'Z' }).notes.join(' ')).toContain('Y up')
  })
  it('returns one file for glb and stl and the obj with its mtl', () => {
    const glb = writeModel(model, 'glb')
    expect(glb.files.map((f) => [f.name, f.mime])).toEqual([['Spur-7-design-surfaces.glb', 'model/gltf-binary']])
    expect(glb.extension).toBe('.glb')
    expect(glb.mime).toBe(MODEL_FORMATS.glb.mime)
    const stl = writeModel(model, 'stl', 'road')
    expect(stl.files.map((f) => f.name)).toEqual(['road.stl'])
    expect(stl.files[0].bytes.byteLength).toBe(84 + 50)
    const obj = writeModel(model, 'obj', 'road')
    expect(obj.files.map((f) => [f.name, f.mime])).toEqual([
      ['road.obj', 'model/obj'],
      ['road.mtl', 'model/mtl'],
    ])
    expect(new TextDecoder().decode(obj.files[0].bytes)).toMatch(/^mtllib road\.mtl$/m)
  })

  it("carries the model's notes, the origin, what the format leaves out and empty parts", () => {
    const { notes } = writeModel(model, 'stl')
    expect(notes[0]).toBe('Display only.')
    expect(notes).toContain(originDescription(model.origin))
    expect(notes.join(' ')).toMatch(/no colours, names or attributes/)
    expect(notes).toContain('Left out with no triangles: Empty.')
  })

  it('reads colours and names', () => {
    expect(hexColor('#ff0000')).toEqual([1, 0, 0])
    expect(hexColor('0f0')).toEqual([0, 1, 0])
    expect(() => hexColor('red')).toThrow()
    expect(fileBaseName(' a/b: c ')).toBe('a-b-c')
    expect(originDescription(model.origin)).toMatch(/longitude -122.8000000, latitude 53.9000000, elevation 701.500 m/)
  })
})
