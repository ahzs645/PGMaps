// Offline check against a local treegen-native build. See docs/michael-native.md.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { fromBase64 } from '../../src/lib/bytes.ts'
import { decodeDryland } from '../../src/lib/trees/dryland.ts'

const [, , source, library] = process.argv
assert(source && library, 'Pass the treegen-native checkout and its built shared library')
const nativeRevision = '6c5558c16d0b433b8cc844e9d5cb91a649b3ac57'
const git = (...args) => execFileSync('git', args, { cwd: source, encoding: 'utf8' }).trim()
assert.equal(git('rev-parse', 'HEAD'), nativeRevision, 'Use the pinned treegen-native revision')
assert.equal(git('status', '--porcelain', '--untracked-files=no'), '', 'Expected clean native sources')

const read = (path) => JSON.parse(gunzipSync(readFileSync(new URL('../../src/lib/' + path, import.meta.url))))
const { catalog, revision } = read('forestry/treegen.catalog.json.gz')
const pack = read('trees/dryland.generated.json.gz')
assert.equal(pack.revision, revision)
const bank = decodeDryland(pack)
const cases = Object.values(bank).flatMap(({ id, name, kind, height, width, variants }) => {
  const entry = catalog.find((row) => row.name === name)
  assert.equal(entry?.id, id, name)
  assert.equal(entry.kind, kind, name)
  return variants.map((model, v) => {
    assert.equal(model.seed, 1700 + id + v * 337, name)
    return { id, name, height, width, model, seed: model.seed }
  })
})

const probe = fileURLToPath(new URL('./native-probe.py', import.meta.url))
const input = JSON.stringify(cases.map(({ name, seed }) => ({ name, seed })))
const raw = execFileSync('python3', ['-I', '-B', probe, resolve(source), resolve(library)], {
  input,
  maxBuffer: 8 * 1024 * 1024,
})
const { names, kinds, results } = JSON.parse(raw)
const nativeIds = new Map(names.map((name, i) => [name, i]))
assert.equal(names.length, catalog.length)
assert.equal(nativeIds.size, names.length)
// The C API groups finer distinctions such as cactus and debris under "nature".
const categories = new Set(['tree', 'shrub', 'flower', 'fern', 'crop', 'grass', 'rock'])
for (const { name, kind } of catalog) {
  assert(nativeIds.has(name), 'Missing native preset ' + name)
  assert.equal(kinds[nativeIds.get(name)], categories.has(kind) ? kind : 'nature', name)
}
assert.equal(results.length, cases.length)

const models = cases.map(({ id, name, seed, height, width, model }, i) => {
  // Never exchange numeric IDs between the catalogues.
  const nativeId = nativeIds.get(name)
  const preset = results[i]
  assert.equal(preset.height, height, name + ' recipe height in metres')
  for (const shape of [model.detail, model.simple, model.solid]) {
    const y = shape.positions.filter((_, j) => j % 3 === 1)
    const step = Math.max(width, height) / 32767
    assert(Math.abs(Math.min(...y)) <= step && Math.abs(Math.max(...y) - height) <= step, name + ' packed height')
  }
  let differentPixels
  if (model.cutout) {
    assert(preset.alpha, name + ' is missing native foliage')
    const alpha = fromBase64(preset.alpha)
    assert.equal(alpha.length * 4, model.cutout.length)
    // Apply the native reference test's texture tolerance to the alpha channel.
    differentPixels = alpha.reduce((n, a, j) => n + Number(Math.abs(a - model.cutout[4 * j + 3]) > 2), 0)
    assert(differentPixels <= alpha.length / 1000, name + ' seed ' + seed + ' foliage differs from native')
  }
  return {
    name,
    seed,
    id,
    nativeId,
    height,
    nativeSpan: +preset.span.toFixed(5),
    nativeTriangles: preset.triangles,
    packedTriangles: model.detail.indices.length / 3,
    differentPixels,
  }
})
const summary = {
  revision,
  nativeRevision,
  matchedNames: names.length,
  differentIds: catalog.filter(({ id, name }) => nativeIds.get(name) !== id).length,
  presets: Object.keys(bank).length,
  variants: models.length,
  cutouts: models.filter((row) => row.differentPixels !== undefined).length,
  differentPixels: models.reduce((n, row) => n + (row.differentPixels ?? 0), 0),
}
process.stdout.write(JSON.stringify({ summary, models }, null, 2) + '\n')
