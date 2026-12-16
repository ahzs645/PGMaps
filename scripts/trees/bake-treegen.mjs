// Reuse the worker's verified ground cover, wood and spray sheet. Replace only
// mature regional drawings with the same packed meshes used by the native map.
import { readFile, writeFile, copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Buffer } from 'node:buffer'
import process from 'node:process'
import console from 'node:console'
import { URL, pathToFileURL } from 'node:url'
import { brotliDecompressSync, brotliCompressSync, gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const [adapter, assets, stage] = process.argv.slice(2)
const { bakePack } = await import(pathToFileURL(join(adapter, 'bake.mjs')))
const source = new URL('../../src/lib/forestry/', import.meta.url)
const catalog = JSON.parse(await readFile(new URL('treegen.json', source)))
const packed = await readFile(new URL('trees.generated.json.gz', source))
const library = JSON.parse(gunzipSync(packed))
assert.equal(library.revision, catalog.revision)
const manifest = JSON.parse(await readFile(join(assets, 'manifest.json')))
const load = async (name) => brotliDecompressSync(await readFile(join(assets, name + '.bin.br')))
const original = await load('plants')
const sheet = await load('spray')
assert.equal(sheet.readUInt32LE(8), 384)
assert.equal(sheet.readUInt32LE(12), 192)
const spray = { width: 384, height: 192, data: sheet.subarray(16) }
const replacements = []
const slots = []
for (const entry of catalog.entries) {
  const { key } = entry
  let slot = manifest.variants.findIndex((v) => v.id === key)
  if (slot < 0) {
    assert.equal(key, 'engelmannSpruce')
    slot = manifest.variants.push({ ...manifest.variants[1], id: key }) - 1
  }
  slots.push(slot)
  const { vertices, indices } = library.models[key][1]
  const bytes = Buffer.from(vertices, 'base64'),
    triangles = Buffer.from(indices, 'base64')
  const positions = [],
    normals = [],
    bark = [],
    uvs = []
  const palette = {}
  const cell =
    {
      pine: 1,
      ponderosaPine: 1,
      hemlock: 2,
      westernRedcedar: 2,
      yellowCedar: 2,
      aspen: 3,
      birch: 3,
      redAlder: 3,
      bigleafMaple: 4,
      garryOak: 4,
    }[key] ?? 0
  for (let i = 0; i < bytes.length; i += 16) {
    const leaf = bytes[i + 14] === 255
    bark.push(Number(!leaf))
    palette[leaf ? 'foliage' : 'bark'] ??= Array.from(bytes.subarray(i + 9, i + 12), (x) => x / 255)
    positions.push(bytes.readInt16LE(i) / 32767, -bytes.readInt16LE(i + 4) / 32767, bytes.readInt16LE(i + 2) / 32767)
    normals.push(bytes.readInt8(i + 6) / 127, -bytes.readInt8(i + 8) / 127, bytes.readInt8(i + 7) / 127)
    const u = bytes[i + 13] / 255,
      v = bytes[i + 12] / 255
    if (leaf) uvs.push(((cell % 4) * 96 + 0.5 + 95 * u) / 384, (Math.floor(cell / 4) * 96 + 0.5 + 95 * v) / 192)
    else uvs.push(-1, -1)
  }
  replacements.push({
    ...manifest.variants[slot],
    positions,
    normals,
    bark,
    uvs,
    palette,
    indices: Array.from({ length: triangles.length / 2 }, (_, i) => triangles.readUInt16LE(i * 2)),
  })
}
const version = createHash('sha256').update(manifest.version).update(packed).digest('hex').slice(0, 12)
await bakePack({ models: replacements, spray }, stage, version)
const incoming = JSON.parse(await readFile(join(stage, 'manifest.json')))
// SIPL v1 stores one 256-byte record per atlas. The rest of the file is unchanged.
const records = brotliDecompressSync(await readFile(join(stage, 'plants.bin.br')))
const count = manifest.variants.length
assert(count <= 64)
for (const b of [records, original]) {
  assert.equal(b.toString('ascii', 0, 4), 'SIPL')
  assert.equal(b.readUInt32LE(4), 1)
  assert.equal(b.readUInt32LE(12), 256)
  assert.equal(b.length, 16 + b.readUInt32LE(8) * 256)
}
const result = Buffer.alloc(16 + 256 * count)
original.copy(result)
result.writeUInt32LE(count, 8)
for (const [i, slot] of slots.entries()) {
  records.copy(result, 16 + 256 * slot, 16 + 256 * i, 16 + 256 * (i + 1))
  manifest.variants[slot] = incoming.variants[i]
  for (const prefix of ['near', 'atlas']) {
    const file = (n) => prefix + '_' + String(n).padStart(2, '0') + '.bin'
    await copyFile(join(stage, file(i) + '.br'), join(assets, file(slot) + '.br'))
    manifest.files[file(slot)] = incoming.files[file(i)]
  }
}
await writeFile(join(assets, 'plants.bin.br'), brotliCompressSync(result))
manifest.files['plants.bin'] = result.length
manifest.version = version
manifest.treegen = { revision: catalog.revision, slots: replacements.map((m) => m.id) }
await writeFile(join(assets, 'manifest.json'), JSON.stringify(manifest) + '\n')
console.log('TreeGen', catalog.revision, slots.length, 'regional meshes,', count, 'worker slots')
