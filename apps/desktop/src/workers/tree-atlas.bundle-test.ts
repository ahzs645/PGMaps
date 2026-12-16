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
    for (const sheet of [manifest.trees, manifest.clumps]) {
      const species = Object.keys(sheet.speciesRow)
      assert.deepEqual(Object.keys(sheet.speciesBlock).sort(), [...species].sort())
      assert.ok(sheet.blocks >= 1 && sheet.columns % sheet.blocks === 0)
      // Every species has its own cell inside the sheet, and the cells fill it: no block is left empty.
      const cells = new Set(species.map((id) => sheet.speciesBlock[id] * sheet.rows + sheet.speciesRow[id]))
      assert.equal(cells.size, species.length)
      for (const id of species) {
        assert.ok(sheet.speciesRow[id] >= 0 && sheet.speciesRow[id] < sheet.rows)
        assert.ok(sheet.speciesBlock[id] >= 0 && sheet.speciesBlock[id] < sheet.blocks)
      }
      assert.ok(species.length > (sheet.blocks - 1) * sheet.rows && species.length <= sheet.blocks * sheet.rows)
    }
    assert.equal(manifest.trees.columns, manifest.trees.azimuths * manifest.trees.variants * manifest.trees.blocks)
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
