// Offline A/B test of the real browser point lookup. Run from the repository root.
import { URL } from 'node:url'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import process from 'node:process'
import { build } from 'esbuild'
import { chromium } from '@playwright/test'

const root = 'src/pages/dev-lidar/'
const inventory = root + 'inventory/'
const data = JSON.parse(readFileSync(inventory + 'inventory.generated.json', 'utf8'))
for (const name of ['crowns', 'refined']) {
  const extra = JSON.parse(gunzipSync(readFileSync(root + 'regional/data/' + name + '.grid')))
  if (extra.run_id !== data.run_id || extra.source_sha256 !== data.source_sha256) throw Error('Inconsistent assets')
  data.crowns.features.push(...extra.features)
}
const bundle = await build({
  stdin: {
    contents:
      "export {readCore} from './pointCodec'; export {assignedPoints,bestOverlaps} from './pointIndex'; export {containsTree} from './geometry'",
    resolveDir: resolve(inventory),
  },
  alias: { '@': resolve('src') },
  bundle: true,
  format: 'iife',
  globalName: 'lookup',
  write: false,
})
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const times = [],
  digests = {}
try {
  const page = await browser.newPage()
  await page.route('**/*', (route) => {
    const key = new URL(route.request().url()).pathname.slice(1)
    if (!/^\d+-\d+$/.test(key)) return route.fulfill({ contentType: 'text/html', body: '<title>Point lookup</title>' })
    const base = inventory + 'points/' + key
    const binary = existsSync(base + '.grid')
    return route.fulfill({
      contentType: binary ? 'application/octet-stream' : 'application/json',
      body: readFileSync(base + (binary ? '.grid' : '.json')),
    })
  })
  await page.goto('http://localhost/')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  for (const {
    properties: { id },
  } of data.support.features) {
    const trees = data.crowns.features.filter((t) => t.properties.chunk === id)
    const result = await page.evaluate(
      async ({ trees, id, source }) => {
        const response = await globalThis.fetch('/' + id)
        const core = await globalThis.lookup.readCore(
          response,
          response.headers.get('content-type')?.includes('application/json'),
        )
        if (core.source_sha256 !== source || core.chunk !== id) throw Error('Source mismatch')
        const { assignedPoints, containsTree } = globalThis.lookup
        const columns = { sat: 5, forainet: 6, 'fora-fixed': 9, 'fora-variable': 10 }
        // Original polygon scan, and a direct label scan to verify the existing model indexes.
        function scan(core, tree) {
          const col = columns[tree.properties.method]
          if (col !== undefined) return core.points.filter((p) => p[col] === tree.properties.label)
          if (tree.geometry.type === 'Point') return []
          let west = Infinity,
            east = -Infinity,
            south = Infinity,
            north = -Infinity
          const parts = tree.geometry.type === 'Polygon' ? [tree.geometry.coordinates] : tree.geometry.coordinates
          for (const rings of parts)
            for (const [x, y] of rings[0]) {
              west = Math.min(west, x)
              east = Math.max(east, x)
              south = Math.min(south, y)
              north = Math.max(north, y)
            }
          return core.points.filter(
            ([x, y, , h]) => h >= 2 && x >= west && x <= east && y >= south && y <= north && containsTree(tree, x, y),
          )
        }
        const digests = {}
        let total = 0
        for (const tree of trees) {
          const old = scan(core, tree),
            rows = assignedPoints(core, tree)
          if (old.length !== rows.length || rows.some((p, i) => p !== old[i]))
            throw Error('Mismatch ' + tree.properties.id)
          total += rows.length
          const ids = new Uint32Array(rows.map((r) => r[4])).sort()
          const hash = await globalThis.crypto.subtle.digest('SHA-256', ids)
          digests[tree.properties.id] = Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, '0')).join(
            '',
          )
        }
        const polygons = trees.filter((t) => columns[t.properties.method] === undefined)
        function measure(fn) {
          // Fresh object for each pass includes the index build in elapsed time.
          const fresh = { ...core }
          let count = 0
          const start = globalThis.performance.now()
          for (const tree of polygons) count += fn(fresh, tree).length
          return { ms: globalThis.performance.now() - start, count }
        }
        const scan_ms = [],
          index_ms = []
        for (let k = 0; k < 5; k++) {
          const [a, b] =
            k % 2 ? [measure(assignedPoints), measure(scan)].reverse() : [measure(scan), measure(assignedPoints)]
          if (a.count !== b.count) throw Error('Count drift')
          scan_ms.push(a.ms)
          index_ms.push(b.ms)
        }
        const example = polygons.find((t) => t.properties.local_id === 'faib-watershed:7-25:52')
        const probe = {}
        if (example) {
          const measureOne = (fn, repetitions = 1) => {
            const start = globalThis.performance.now()
            for (let n = 0; n < repetitions; n++) if (!fn().length) throw Error('Empty probe')
            return (globalThis.performance.now() - start) / repetitions
          }
          for (const [name, fn] of Object.entries({
            scan: () => measureOne(() => scan(core, example), 10),
            cold: () => measureOne(() => assignedPoints({ ...core }, example)),
            warm: () => measureOne(() => assignedPoints(core, example), 10),
            compare: () => measureOne(() => globalThis.lookup.bestOverlaps(core, example, trees)),
          }))
            probe[name] = Array.from({ length: 7 }, fn)
        }
        return {
          digests,
          record: {
            id,
            points: core.points.length,
            candidates: trees.length,
            polygons: polygons.length,
            assignments: total,
            probe,
            scan_ms,
            index_ms,
          },
        }
      },
      { trees, id, source: data.source_sha256 },
    )
    times.push(result.record)
    Object.assign(digests, result.digests)
    process.stderr.write(JSON.stringify(result.record) + '\n')
  }
  const median = (key) => times[0][key].map((_, k) => times.reduce((s, t) => s + t[key][k], 0)).sort((a, b) => a - b)[2]
  const summary = {
    chromium: browser.version(),
    run: data.run_id,
    source: data.source_sha256,
    scan_ms: median('scan_ms'),
    index_ms: median('index_ms'),
    speedup: median('scan_ms') / median('index_ms'),
    times,
  }
  if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(digests))
  process.stdout.write(JSON.stringify(summary, null, 2) + '\n')
} finally {
  await browser.close()
}
