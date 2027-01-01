import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import type { ModelData } from '../analysisWorkflows'
import { buildRoofExport } from './roofExport'
import { roofRequest } from './roofRequest'

const models = JSON.parse(readFileSync(new URL('../models.generated.json', import.meta.url), 'utf8')) as ModelData
const bytes = Uint8Array.from(readFileSync(new URL('../buildings.generated.city.jsonl', import.meta.url))).buffer

/** Check the encoded geometry, including the float32 precision seen in Blender. */
function decode(binary: Uint8Array) {
  const data = new DataView(binary.buffer, binary.byteOffset, binary.byteLength)
  expect(data.getUint32(0, true)).toBe(0x46546c67)
  expect(data.getUint32(4, true)).toBe(2)
  expect(data.getUint32(8, true)).toBe(binary.byteLength)
  const length = data.getUint32(12, true)
  const json = JSON.parse(strFromU8(binary.subarray(20, 20 + length)))
  const start = 28 + length
  const ids = new Set<string>()
  let triangles = 0,
    wrong = 0,
    low = Infinity
  for (const node of json.nodes) {
    if (node.mesh === undefined) continue
    ids.add(node.extras.patch)
    const primitive = json.meshes[node.mesh].primitives[0]
    const points = json.accessors[primitive.attributes.POSITION],
      indices = json.accessors[primitive.indices]
    const offset = (i: number) => binary.byteOffset + start + json.bufferViews[i].byteOffset
    const vertices = new Float32Array(binary.buffer, offset(points.bufferView), points.count * 3)
    const indexStart = offset(indices.bufferView)
    const faces =
      indices.componentType === 5123
        ? new Uint16Array(binary.buffer, indexStart, indices.count)
        : new Uint32Array(binary.buffer, indexStart, indices.count)
    triangles += faces.length / 3
    for (let i = 1; i < vertices.length; i += 3) low = Math.min(low, vertices[i])
    if (node.extras.surface === 'WallSurface') continue
    for (let i = 0; i < faces.length; i += 3) {
      const a = faces[i] * 3,
        b = faces[i + 1] * 3,
        c = faces[i + 2] * 3
      // Y up. A flipped or collapsed triangle is unusable even in a schema-valid GLB.
      const up =
        (vertices[b + 2] - vertices[a + 2]) * (vertices[c] - vertices[a]) -
        (vertices[b] - vertices[a]) * (vertices[c + 2] - vertices[a + 2])
      if (node.extras.surface === 'RoofSurface' ? up <= 0 : up >= 0) wrong++
    }
  }
  return { json, ids, triangles, wrong, low }
}

describe('Blender and 3D Tiles downloads from the published CityJSON', () => {
  it('keeps selected and complete downloads in the same frame with absolute survey heights recoverable', () => {
    const all = buildRoofExport({ ...roofRequest(models, 'glb'), bytes })
    const selected = buildRoofExport({ ...roofRequest(models, 'glb', 'roof-234'), bytes })
    if (all.kind !== 'glb' || selected.kind !== 'glb') throw Error('Expected a GLB')
    const full = decode(all.bytes),
      one = decode(selected.bytes)
    expect(full.ids).toEqual(new Set(models.records.map((m) => m.id)))
    expect(one.ids).toEqual(new Set(['roof-234']))
    expect(full.json.asset.generator).toBe('PGMaps')
    expect(full.json.extras).toMatchObject({
      verified: false,
      source_sha256: models.source_sha256,
      cityjson_sha256: models.cityjson_sha256,
      origin: { epsg: 3157, easting: 512300, northing: 5971700, elevation: 750 },
    })
    expect(full.json.extras.origin).toEqual(one.json.extras.origin)
    expect(full.low + 750).toBeCloseTo(602.669, 3)
    expect(full.triangles).toBe(19120)
    expect(full.wrong).toBe(0)
    expect(one.json.nodes[0].extras).toMatchObject({ patch: 'roof-234', verified: false, ground_m: 761.03, lod: '2.2' })
  })
  it('archives exactly the GLBs used on the map with each patch in just one tile, grounded for display', () => {
    const output = buildRoofExport({ ...roofRequest(models, 'tiles'), bytes })
    if (output.kind !== 'tiles') throw Error('Expected 3D Tiles')
    const zip = unzipSync(output.archive)
    expect(JSON.parse(strFromU8(zip['tileset.json']))).toEqual(output.tileset)
    const { root } = output.tileset
    expect(root.children).toHaveLength(15)
    expect(Object.keys(zip)).toHaveLength(root.children.length + 1)
    const patches: string[] = []
    let count = 0
    for (const tile of root.children) {
      const name = tile.content.uri
      expect(Buffer.compare(zip[name], output.content[name])).toBe(0)
      const data = decode(zip[name])
      expect(Math.abs(data.low)).toBeLessThan(0.2)
      patches.push(...data.ids)
      count += data.triangles
    }
    expect(patches.sort()).toEqual(models.records.map((r) => r.id).sort())
    expect(count).toBe(19120)
  })
  it('fails closed for broken solids or stale selection ids', () => {
    const request = roofRequest(models, 'glb', 'roof-234')
    request.records[0].closed_edge_incidence = false
    expect(() => buildRoofExport({ ...request, bytes })).toThrow(/incomplete/)
    expect(() => buildRoofExport({ ...roofRequest(models, 'glb', 'unknown'), bytes })).toThrow(/incomplete/)
  })
})
