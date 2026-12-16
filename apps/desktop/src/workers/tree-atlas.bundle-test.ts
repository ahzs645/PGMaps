// Runs the bundled worker (npm run build first) as a plain Node script, as the utility process does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)
const worker = path.resolve(import.meta.dirname, '../../dist-electron/workers/tree-atlas.cjs')

test(
  'the bundled canonical atlas writes five checksummed PNGs and a depth-preserving manifest',
  { timeout: 600000 },
  async (t) => {
    const folder = await mkdtemp(path.join(tmpdir(), 'pgmaps-atlas-'))
    t.after(() => rm(folder, { recursive: true, force: true }))
    await run(process.execPath, [worker, '--pgmaps-output', folder], { timeout: 590000 })
    const manifest = JSON.parse(await readFile(path.join(folder, 'manifest.json'), 'utf8'))
    assert.equal(manifest.schema, 'pgmaps-procedural-tree-atlas-v1')
    assert.equal(manifest.files.length, 5)
    assert.equal(manifest.trees.columns, manifest.trees.azimuths * manifest.trees.variants)
    assert.equal(Object.keys(manifest.trees.speciesRow).length, manifest.trees.rows)
    for (const file of manifest.files) {
      const bytes = await readFile(path.join(folder, file.name))
      assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
      assert.equal(bytes.readUInt32BE(16), file.width)
      assert.equal(bytes.readUInt32BE(20), file.height)
      assert.equal(bytes.length, file.bytes)
      assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256)
      if (file.name.includes('surface')) assert.equal(bytes[25], 6, 'Depth must stay in PNG alpha')
    }
  },
)
