// PGMaps consumes only the normalized tree bank and reads the worker provenance.
// The viewer's specimen adapters would replace a whole mixed stand with one tree.
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import {
  drawingSpecies,
  PACKAGE_SPECIES_IDS,
  TREE_DRAWING_IDS,
  type TreeDrawingId,
} from '../../src/pages/dev-forestry/forest'
import { drawingCrownRatio, TREE_DRAWINGS } from '../../src/pages/dev-forestry/impostor'

export const version = 'v0.1.0'
const checksum = '1309fe4bce12dfddc9a6ef52f306f28c926b2860dac783fc37d5da0910bd49f8'
const archive = 'Forest-Tree-Lab-viewer.zip'
const url = `https://github.com/ahzs645/forest-tree-lab/releases/download/${version}/${archive}`
const directory = `tmp/forest-tree-lab/${version}`
const cache = `${directory}/${archive}`
const sources = { worldgen: 'threejs-worldgen', nanite: 'threejs-nanites', smartimposter: 'smartimposter-webgpu' }
const digest = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex')

export function readRelease(bytes: Uint8Array) {
  assert.equal(digest(bytes), checksum, `Forest Tree Lab ${version} checksum mismatch`)
  const files = unzipSync(bytes, {
    filter: ({ name }) => name.startsWith('shared/bank/') || /^engines\/[^/]+\/engine\.json$/.test(name),
  })
  for (const [engine, source] of Object.entries(sources)) {
    const stamp = JSON.parse(Buffer.from(files[`engines/${engine}/engine.json`]).toString())
    const pin = execFileSync('git', ['rev-parse', `:vendor/${source}`], { encoding: 'utf8' }).trim()
    assert.equal(stamp.id, engine)
    // Compare base revisions only. In particular the viewer has a local Worldgen LOD trial.
    assert.equal(stamp.commit, pin, `Forest Tree Lab and PGMaps disagree on the ${engine} base revision`)
  }
  const file = (name: string) => Buffer.from(files['shared/bank/' + name])
  const index = JSON.parse(file('index.json').toString())
  assert.equal(index.version, 1)
  assert.equal(index.models.length, TREE_DRAWING_IDS.length * 2)
  const species = new Set<string>()
  const models = new Map<string, Buffer>()
  const slots = new Map<string, string>()
  for (const model of index.models) {
    const drawing: TreeDrawingId = model.drawing
    const key = `${drawing}-${model.variant}`
    assert(
      TREE_DRAWING_IDS.includes(drawing) && [0, 1].includes(model.variant) && !models.has(key),
      `Invalid drawing ${key}`,
    )
    assert.equal(model.id, 'pgmaps/' + drawing)
    assert.equal(model.species, drawingSpecies(drawing))
    assert.equal(model.crownRatio, drawingCrownRatio(drawing))
    assert.equal(model.crownBase, TREE_DRAWINGS[drawing].crownBase)
    species.add(model.species)
    const mesh = file(model.file)
    assert.equal(digest(mesh), model.sha256, key)
    models.set(key, mesh)
    if (model.smartId) slots.set(key, model.smartId)
  }
  assert.deepEqual(species, new Set(PACKAGE_SPECIES_IDS))
  const spray = file(index.spray.file)
  assert.equal(digest(spray), index.spray.sha256)
  return { models, slots, spray, width: index.spray.width, height: index.spray.height, modelHash: index.smartModelHash }
}

// GitHub's download gateway sometimes times out before the redirect. The
// public asset API addresses the same bytes by immutable numeric asset ID.
const assetUrl = 'https://api.github.com/repos/ahzs645/forest-tree-lab/releases/assets/875651485'
export async function downloadArchive(request = fetch) {
  const failures = []
  for (const endpoint of [url, assetUrl, url]) {
    try {
      const response = await request(endpoint, {
        headers: { Accept: 'application/octet-stream' },
        signal: AbortSignal.timeout(120000),
      })
      if (!response.ok) throw new Error(`${endpoint} returned HTTP ${response.status}`)
      return Buffer.from(await response.arrayBuffer())
    } catch (error) {
      failures.push(error)
    }
  }
  throw new AggregateError(failures, `Could not fetch Forest Tree Lab ${version}`)
}

export async function loadRelease(sync: boolean) {
  const path = process.env.PGMAPS_TREE_LAB_ARCHIVE || cache
  if (existsSync(path) || process.env.PGMAPS_TREE_LAB_ARCHIVE) return readRelease(readFileSync(path))
  if (!sync) return null
  const bytes = await downloadArchive()
  const release = readRelease(bytes)
  mkdirSync(directory, { recursive: true })
  const temporary = cache + '.' + randomUUID()
  writeFileSync(temporary, bytes)
  renameSync(temporary, cache)
  return release
}
