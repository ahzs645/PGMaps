// TREEGEN_DIR=/path/to/ProcThreeTree node --import tsx scripts/michael-simulator/dryland.mjs
// Original TreeGen models and their own cutout images, with compact mesh-only LODs.
// Source and licence in public/licenses/treegen/ and docs/michael-simulator.md.
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { Buffer } from 'node:buffer'
import { URL, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import process from 'node:process'
import console from 'node:console'
import { gzipSync, gunzipSync } from 'node:zlib'
import { Color, Vector3, Box3 } from 'three'
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js'
import { drylandNames, decodeDryland, variantCount } from '../../src/lib/trees/dryland.ts'

const fromRoot = (path) => new URL('../../' + path, import.meta.url)
const source = resolve(process.env.TREEGEN_DIR || '.cache/ProcThreeTree')
const git = (...args) => execFileSync('git', args, { cwd: source, encoding: 'utf8' }).trim()
const { revision } = JSON.parse(await readFile(fromRoot('src/lib/forestry/treegen.json')))
assert.equal(git('rev-parse', 'HEAD'), revision, 'Use the pinned TreeGen checkout')
assert.equal(git('status', '--porcelain', '--untracked-files=no'), '', 'Expected clean sources')
const catalog = JSON.parse(gunzipSync(await readFile(fromRoot('src/lib/forestry/treegen.catalog.json.gz'))))
assert.equal(catalog.revision, revision)
const license = await readFile(fromRoot('public/licenses/treegen/LICENSE-TreeGen.txt'))
assert(license.equals(await readFile(resolve(source, 'LICENSE'))))
const { createForestModel, rules, assetCatalog } = await import(pathToFileURL(resolve(source, 'src/index.js')))
await MeshoptSimplifier.ready
const pack = (arr) => Buffer.from(arr.buffer).toString('base64')
const unit = (x) => Math.max(0, Math.min(1, x))
const wrap = (x) => x - Math.floor(x)
const channel = (x, y, p) =>
  4 * (Math.floor((p.width - 1) * unit(x) + 0.5) + p.width * Math.floor((p.height - 1) * unit(y) + 0.5))
function materialColour(img, x, y) {
  const i = channel(x, y, img)
  return new Color().setRGB(img.data[i] / 255, img.data[i + 1] / 255, img.data[i + 2] / 255, 'srgb')
}
function shape() {
  return { p: [], n: [], c: [], i: [], uv: [], bark: 0 }
}

// Branch meshes use TreeGen's albedo at their original UVs. Split vertices
// retain their original normals, which also hold sky transmission on foliage.
function part(m, mesh, limit, cards, wood = false) {
  const { geometry: g, material } = mesh
  const { position, normal, color, uv } = g.attributes
  if (!position.count) return
  const texture = material.map.image
  const maximum = limit * 3
  const faces =
    g.index.count <= maximum || cards
      ? g.index.array
      : MeshoptSimplifier.simplify(g.index.array, position.array, 3, maximum, 0.08, ['Prune'])[0]
  const compact = new Map()
  const c = new Color()
  for (const i of faces) {
    if (!compact.has(i)) {
      compact.set(i, m.p.length / 3)
      const u = uv.getX(i),
        v = uv.getY(i)
      m.p.push(position.getX(i), position.getY(i), position.getZ(i))
      m.n.push(normal.getX(i), normal.getY(i), normal.getZ(i))
      c.fromBufferAttribute(color, i)
      if (cards) m.uv.push(u, v)
      else c.multiply(materialColour(texture, wood ? wrap(u) : u, wood ? wrap(v) : v))
      m.c.push(c.r, c.g, c.b)
    }
    m.i.push(compact.get(i))
  }
  if (wood) m.bark = m.p.length / 3
}

// Engines accepting scene-meshes-v1 draw opaque vertex colours. Trace each
// original transparent cell at TreeGen's alpha test, then reduce the outline.
// These vertices are all on the original two triangles. No new foliage recipe.
function cell(img, u0, v0, u1, v1, threshold, limit) {
  const points = []
  const shade = new Color(0, 0, 0)
  const n = img.width / 2
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const s = (x + 0.5) / n,
        t = (y + 0.5) / n
      const u = u0 + (u1 - u0) * s,
        v = v0 + (v1 - v0) * t
      const i = channel(u, v, img)
      if (img.data[i + 3] / 255 < threshold) continue
      points.push([s, t])
      shade.add(materialColour(img, u, v))
    }
  const area = ([x, y], [a, b], [c, d]) => (a - x) * (d - y) - (b - y) * (c - x)
  const chain = (arr) => {
    const half = []
    for (const p of arr) {
      while (half.length >= 2 && area(half.at(-2), half.at(-1), p) <= 0) half.pop()
      half.push(p)
    }
    return half.slice(0, -1)
  }
  if (points.length < 3) return null
  const hull = [...chain(points), ...chain(points.reverse())]
  while (hull.length > limit) {
    const areas = hull.map((v, i) => area(hull.at(i - 1), v, hull[(i + 1) % hull.length]))
    hull.splice(areas.indexOf(Math.min(...areas)), 1)
  }
  return { hull, shade: shade.multiplyScalar(1 / points.length) }
}
function clipped(m, mesh) {
  const img = mesh.material.map.image
  const { position, normal, color, uv } = mesh.geometry.attributes
  assert.equal(position.count % 4, 0)
  const cells = new Map()
  for (let i = 0; i < position.count; i += 4) {
    const bounds = [uv.getX(i), uv.getY(i), uv.getX(i + 3), uv.getY(i + 3)]
    const key = bounds.join(',')
    if (!cells.has(key)) {
      const c = [cell(img, ...bounds, mesh.material.alphaTest, 5)].filter(Boolean)
      cells.set(key, c)
    }
    for (const { hull, shade } of cells.get(key)) {
      const base = m.p.length / 3
      for (const [u, v] of hull) {
        const blend = (attr, target, rgb = false) => {
          const a = attr.array,
            k = i * 3
          const x = Math.max(0, u - v),
            y = Math.max(0, v - u)
          const z = Math.min(u, v),
            w = 1 - Math.max(u, v)
          for (let j = 0; j < 3; j++)
            target.push(
              (w * a[k + j] + x * a[k + 3 + j] + y * a[k + 6 + j] + z * a[k + 9 + j]) *
                (rgb ? [shade.r, shade.g, shade.b][j] : 1),
            )
        }
        blend(position, m.p)
        blend(normal, m.n)
        blend(color, m.c, true)
      }
      for (let j = 2; j < hull.length; j++) m.i.push(base, base + j - 1, base + j)
    }
  }
}
function compress(mesh, height, max) {
  const box = new Box3().setFromArray(mesh.p)
  const gain = height / (box.max.y - box.min.y)
  const positions = Int16Array.from(mesh.p, (v, i) => {
    const x = (v - (i % 3 === 1 ? box.min.y : 0)) * gain
    assert(Number.isFinite(x) && Math.abs(x) <= max * 1.001)
    return Math.round((x * 32767) / max)
  })
  const colors = Uint8Array.from(mesh.c, (v) => {
    assert(Number.isFinite(v))
    return Math.round(Math.min(255, 180 * Math.sqrt(Math.max(0, v))))
  })
  const normals = Int8Array.from(mesh.n, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 127))
  const uv = mesh.uv.length ? pack(Uint8Array.from(mesh.uv, (v) => Math.round(unit(v) * 255))) : undefined
  assert(mesh.p.length < 65536 * 3 && mesh.i.length > 0)
  return {
    p: pack(positions),
    n: pack(normals),
    c: pack(colors),
    i: pack(Uint16Array.from(mesh.i)),
    bark: mesh.bark,
    uv,
  }
}
function build(key, kind, r) {
  const tree = kind === 'tree',
    bush = kind === 'shrub',
    stone = kind === 'rock'
  const cards = (tree && key !== 'palm') || bush || kind === 'grass' || kind === 'flower'
  const detail = tree ? 0.009 : bush ? 0.0046 : stone ? 0.023 : 0.012
  const a = createForestModel(r, {
    detail,
    resolution: 128,
    levels: [tree ? 0.17 : 0.08],
    meshlets: false,
    prairieMesh: true,
  })
  try {
    const make = (child, far, solid) => {
      const [wood, leaf] = child
      const m = shape()
      const stones =
        key === 'pebbles'
          ? far
            ? 13
            : 29
          : key === 'scree'
            ? far
              ? 112
              : 593
            : key === 'cliff'
              ? far
                ? 180
                : 840
              : far
                ? 59
                : 309
      part(m, wood, stone ? stones : tree ? (far ? 154 : 552) : far ? 65 : 255, false, true)
      if (solid) clipped(m, leaf)
      else part(m, leaf, far ? 109 : 613, cards)
      return m
    }
    const far = a.reductions?.[0].children ?? a.children
    const detailShape = make(a.children, false, false)
    const reduced = make(far, true, false)
    // A few very small patches have fewer triangles before reduction.
    const simple = reduced.i.length < detailShape.i.length ? reduced : detailShape
    let solid
    if (kind === 'grass' || kind === 'flower') {
      // Use TreeGen's 3D patch for the opaque worker, with the same seed
      // as the crossed foliage card on the WebGL path.
      const grown = createForestModel(
        { ...r, detail: 'closeup', patchCards: 'off' },
        {
          resolution: 128,
          meshlets: false,
          prairieMesh: true,
        },
      )
      try {
        solid = shape()
        part(solid, grown.children[1], kind === 'flower' ? 262 : 142, false)
      } finally {
        grown.dispose()
      }
    } else if (cards) solid = make(far, true, true)
    const cutout = cards ? pack(a.children[1].material.map.image.data) : undefined
    return { seed: r.seed, detail: detailShape, simple, solid, cutout }
  } finally {
    a.dispose()
  }
}
function span(m, height) {
  const box = new Box3().setFromArray(m.p)
  const { x, y, z } = box.getSize(new Vector3())
  assert(y > 0)
  return (
    (Math.max(x, z, Math.abs(box.max.x), Math.abs(box.min.x), Math.abs(box.max.z), Math.abs(box.min.z)) * height) / y
  )
}
const models = {}
for (const [key, name] of Object.entries(drylandNames)) {
  const { id, kind, botanicalName } = catalog.catalog.find((a) => a.name === name)
  assert.equal(assetCatalog.find((a) => a.id === id).name, name)
  const seed = 1700 + id
  const { height } = rules({ species: name, seed })
  const grown = Array.from({ length: variantCount(key) }, (_, i) =>
    build(key, kind, { species: name, seed: seed + i * 337 }),
  )
  const width = Math.max(
    ...grown.flatMap((v) => [v.detail, v.simple, v.solid].filter(Boolean).map((m) => span(m, height))),
  )
  const encode = (m) => compress(m, height, Math.max(height, width))
  const variants = grown.map((v) => ({
    seed: v.seed,
    detail: encode(v.detail),
    simple: encode(v.simple),
    solid: v.solid && encode(v.solid),
    cutout: v.cutout,
  }))
  models[key] = { id, name, kind, botanicalName, width, height, variants }
  console.log(
    name,
    variants.length,
    Math.round(width * 100) / 100,
    grown[0].detail.i.length / 3,
    grown[0].simple.i.length / 3,
    grown[0].solid ? grown[0].solid.i.length / 3 : '-',
  )
}
const payload = { version: 2, revision, models }
decodeDryland(payload)
const bytes = gzipSync(JSON.stringify(payload), { level: 9 })
await writeFile(fromRoot('src/lib/trees/dryland.generated.json.gz'), bytes)
console.log(Object.keys(models).length, 'verified models,', bytes.length, 'bytes')
