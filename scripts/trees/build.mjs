// Compile the dated TreeGen catalogue and the regional subset used in the map.
// Usage: TREEGEN_DIR=/path/to/ProcThreeTree npm run build --prefix scripts/trees
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Buffer } from 'node:buffer'
import process from 'node:process'
import console from 'node:console'
import { URL, pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { Vector3, Quaternion, Color, Box3 } from 'three'
import { drawLeafImage } from 'threejs-trees'

const root = resolve(process.env.TREEGEN_DIR || '.cache/ProcThreeTree')
const revision = 'ffd1b960b3c9f81afe7bac006042e3b5f5ddf658'
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
if (git('rev-parse', 'HEAD') !== revision || git('status', '--porcelain', '--untracked-files=no'))
  throw Error('Expected clean TreeGen ' + revision)
const { assetCatalog, nativeCountries, createForestModel, getLeafTransforms, rules } = await import(
  pathToFileURL(resolve(root, 'src/index.js'))
)
const out = new URL('../../src/lib/forestry/', import.meta.url)
const notices = new URL('../../public/licenses/treegen/', import.meta.url)
await mkdir(notices, { recursive: true })
for (const [file, name] of [
  ['LICENSE', 'LICENSE-TreeGen.txt'],
  ['src/studies/NOTICE.md', 'Field-references.md'],
  ['node_modules/three/LICENSE', 'LICENSE-Three.txt'],
])
  await copyFile(resolve(root, file), new URL(name, notices))
await copyFile(
  new URL('./node_modules/threejs-trees/LICENSE', import.meta.url),
  new URL('LICENSE-threejs-trees.txt', notices),
)

// The spruce presets are parents of interior spruce. There is no direct
// cottonwood match. The last field selects the distant native silhouette.
const region = {
  pine: ['Lodgepole Pine', 'pine'],
  spruce: ['White Spruce', 'spruce'],
  engelmannSpruce: ['Engelmann Spruce', 'spruce'],
  fir: ['Subalpine Fir', 'fir'],
  douglasFir: ['Douglas Fir', 'fir'],
  aspen: ['Quaking Aspen', 'aspen'],
  birch: ['Paper Birch', 'birch'],
  hemlock: ['Western Hemlock', 'fir'],
  blackSpruce: ['Black Spruce', 'spruce'],
  westernRedcedar: ['Western Redcedar', 'fir'],
  westernLarch: ['Western Larch', 'pine'],
  ponderosaPine: ['Ponderosa Pine', 'pine'],
  sitkaSpruce: ['Sitka Spruce', 'spruce'],
  yellowCedar: ['Alaska Yellow Cedar', 'fir'],
  redAlder: ['Red Alder', 'birch'],
  bigleafMaple: ['Bigleaf Maple', 'aspen'],
  garryOak: ['Garry Oak', 'aspen'],
}
const catalog = assetCatalog.map(({ id, name, botanicalName, type, kind, isTree }) => ({
  id,
  name,
  botanicalName,
  type,
  kind,
  isTree,
  canada: nativeCountries(botanicalName).includes('canada'),
}))
const entries = Object.entries(region).map(([key, [name, silhouette]]) => {
  const item = catalog.find((a) => a.name === name && a.isTree)
  if (!item) throw Error('Missing TreeGen preset ' + name)
  return { key, id: item.id, name, botanicalName: item.botanicalName, silhouette }
})
const index = {
  revision,
  version: '2.24.0',
  total: catalog.length,
  trees: catalog.filter((a) => a.isTree).length,
  canada: catalog.filter((a) => a.canada).length,
  entries,
}
const clamp = (n, limit) => Math.round(Math.max(-limit, Math.min(limit, n * limit)))
// Convert each attachment into a foliage card. The PGMaps shader supplies
// coverage and lighting. Bark and leaves share a single indexed vertex buffer.
function bake(species, detail, snag = false) {
  const recipe = { species, seed: 734, ...(species === 'Quaking Aspen' ? { leaf: '#62883a', autumn: 0 } : {}) }
  const params = rules(recipe)
  const tree = createForestModel(recipe, { detail, resolution: 128, meshlets: false })
  try {
    const trunk = tree.children.find((child) => child.name === 'bark').geometry
    const foliage = snag ? [] : getLeafTransforms(tree)
    if (!snag && !foliage.length) throw Error('Missing leaf frames for ' + species)
    const count = trunk.attributes.position.count + 4 * foliage.length
    if (count > 65535) throw Error('Too many vertices for ' + species)
    const vertices = Buffer.alloc(count * 16)
    const indices = Buffer.alloc(2 * (trunk.index.count + foliage.length * 6))
    const wood = new Color(snag ? '#887c6e' : params.bark)
    const green = new Color(params.leaf)
    const point = new Vector3(),
      normal = new Vector3(),
      base = new Vector3(),
      q = new Quaternion(),
      bounds = new Box3()
    const xyz = new Float32Array(count * 3)
    let cursor = 0,
      index = 0
    function vertex(color, u = 0, v = 0) {
      const p = 16 * cursor
      bounds.expandByPoint(point)
      point.toArray(xyz, 3 * cursor++)
      for (let axis = 0; axis < 3; axis++) {
        vertices.writeInt8(clamp(normal.getComponent(axis), 127), p + axis + 6)
        vertices[p + axis + 9] = clamp(Math.sqrt([color.r, color.g, color.b][axis]), 255)
      }
      vertices[p + 12] = u * 255
      vertices[p + 13] = v * 255
      vertices[p + 14] = color === green ? 255 : 0
    }
    for (let i = 0; i < trunk.attributes.position.count; i++) {
      point.fromBufferAttribute(trunk.attributes.position, i)
      normal.fromBufferAttribute(trunk.attributes.normal, i)
      vertex(wood)
    }
    for (const i of trunk.index.array) indices.writeUInt16LE(i, 2 * index++)
    for (const frame of foliage) {
      const first = cursor
      const [width, length] = frame.size
      q.fromArray(frame.quaternion)
      base.fromArray(frame.position)
      normal.set(0, 0, 1).applyQuaternion(q)
      for (const [u, v] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]) {
        point
          .set((u - 0.5) * width * 1.45, v * length * 1.2, 0)
          .applyQuaternion(q)
          .add(base)
        vertex(green, u, v)
      }
      for (const i of [0, 1, 2, 0, 2, 3]) indices.writeUInt16LE(first + i, 2 * index++)
    }
    const size = bounds.getSize(new Vector3())
    const width = Math.max(size.x, size.z)
    for (let i = 0; i < xyz.length; i++) {
      const value = i % 3 === 1 ? (xyz[i] - bounds.min.y) / size.y : xyz[i] / width
      if (!Number.isFinite(value) || Math.abs(value) > 1.001) throw Error('Invalid bounds for ' + species)
      vertices.writeInt16LE(clamp(value, 32767), 16 * Math.floor(i / 3) + 2 * (i % 3))
    }
    return { vertices: vertices.toString('base64'), indices: indices.toString('base64') }
  } finally {
    tree.dispose()
  }
}
const models = {}
for (const { key, name } of [...entries, { key: 'snag', name: 'Lodgepole Pine' }]) {
  const levels = key === 'snag' ? [0.18, 0.045, 0.003] : [0.012, 0.003, 0.001]
  models[key] = levels.map((detail) => bake(name, detail, key === 'snag'))
  console.log(
    key,
    models[key].map((l) => Buffer.byteLength(l.indices, 'base64') / 6),
  )
}
function texture(shape) {
  const { data } = drawLeafImage(shape, 128)
  return Buffer.from(data.filter((_, i) => i % 4 === 3)).toString('base64')
}
const write = (name, data) => writeFile(new URL(name, out), gzipSync(JSON.stringify(data), { level: 9 }))
await write('trees.generated.json.gz', {
  version: 2,
  revision,
  models,
  needle: texture('needle'),
  broad: texture('broad'),
})
await write('treegen.catalog.json.gz', { revision, catalog })
await writeFile(new URL('treegen.json', out), JSON.stringify(index, null, 2) + '\n')
