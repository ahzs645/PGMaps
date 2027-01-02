import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, URL } from 'node:url'
import { gzipSync, gunzipSync } from 'node:zlib'
import { portablePlots, usedBlocks } from './viewer_assets.mjs'
import { viewerNotices } from './viewer_notices.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const pages = 'src/pages/dev-lidar'

test('the standalone PGI1 block carries the exact gzip bytes outside executable code', async () => {
  const blocks = new Map()
  const grid = path.join(root, pages, 'inventory/points/0-28.grid')
  const script = await portablePlots(root, blocks).load(grid + '?url')
  assert.match(script, /lidar-data-inventory-points-0-28\.grid/)
  assert.doesNotMatch(script, /base64/)
  const [, encoded] = usedBlocks(blocks, script)[0].match(/>data:application\/octet-stream;base64,([^<]+)</)
  const bytes = Buffer.from(encoded, 'base64')
  assert.deepEqual(bytes, await readFile(grid))
  assert.equal(gunzipSync(bytes).toString('ascii', 0, 4), 'PGI1')
})

test('the recorded fields of a core keep their bytes too, beside the core they belong to', async () => {
  const blocks = new Map()
  const file = path.join(root, pages, 'inventory/points/0-28.returns')
  const script = await portablePlots(root, blocks).load(file + '?url')
  const [, encoded] = usedBlocks(blocks, script)[0].match(/>data:application\/octet-stream;base64,([^<]+)</)
  assert.equal(gunzipSync(Buffer.from(encoded, 'base64')).toString('ascii', 0, 4), 'PGR1')
})

test('the inventory keeps its requested regional grids and drops the unused glob entries', async () => {
  const blocks = new Map()
  const plugin = portablePlots(root, blocks)
  const load = (name) => plugin.load(path.join(root, pages, 'regional/data', name + '.grid') + '?url&no-inline')
  const script = await load('structure')
  await load('TTavg')
  assert.equal(blocks.size, 2)
  const result = usedBlocks(blocks, script)
  assert.equal(result.length, 1)
  assert.ok(
    result[0].startsWith(
      '<script type="application/octet-stream" id="lidar-data-regional-data-structure.grid">data:application/octet-stream;base64,',
    ),
  )
})

test('legacy JSON stays inert and unrecognized or changed previews never enter the page', async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), 'lidar-standalone-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const json = path.join(folder, pages, 'inventory/points/1-19.json')
  const preview = path.join(folder, pages, 'explorer/nazko.preview')
  const contents = JSON.stringify({ data: '</script>#?' })
  await mkdir(path.dirname(json), { recursive: true })
  await mkdir(path.dirname(preview))
  await writeFile(json, contents)
  await writeFile(preview, gzipSync(contents))
  const blocks = new Map()
  const plugin = portablePlots(folder, blocks)
  const script = await plugin.load(json + '?url')
  const [, encoded] = usedBlocks(blocks, script)[0].match(/>data:application\/json,([^<]+)<\/script>$/)
  assert.equal(decodeURIComponent(encoded), contents)
  await assert.rejects(plugin.load(preview + '?url'), /did not match/)
  await assert.rejects(plugin.load(preview + '.other.preview?url'), /Unrecognized/)
  assert.equal(blocks.size, 1)
})

test('software notices include the installed MapLibre 6 bundles and toolkit credits', () => {
  const notices = viewerNotices(root)
  const moduleIds = [
    path.join(root, 'node_modules/maplibre-gl/dist/maplibre-gl.mjs'),
    path.join(root, 'node_modules/xz-decompress/dist/package/xz-decompress.js'),
  ]
  notices.plugin().generateBundle({}, { main: { type: 'chunk', moduleIds } })
  const html = notices.html()
  assert.match(html, /maplibre-gl 6\./)
  assert.match(html, /@maplibre\/mlt \(bundled in maplibre-gl\)/)
  assert.match(html, /@pgmaps\/geo-toolkit/)
  assert.match(html, /LiDAR Lens/)
  assert.match(html, /xz-decompress [\d.]* · MIT/)
  assert.match(html, /Tim Perry, Steven Sanderson/)
  assert.match(html, /2020 Igalia, S\.L\./)
  assert.match(html, /XZ Embedded authors and contributors/)
  assert.ok(!html.includes(root))
})
