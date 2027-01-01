// Runs the road designer's width estimate (src/pages/dev-forestry-roads/modelledWidthService.ts) in a
// headless browser page served from localhost, as the designer would: one FWA API request per point,
// straight from the page. Scores it against crew widths and reports the cost of each read.
//
//   SCLASS_WORK=/scratch node scripts/forestry/stream-class-bench/browser_check.mjs [points per source] [parallel]
//
// Needs the bench's data/ and snap/ files (README). Sample sites are asked by point; PSCIS crossings
// by point and the blue line the province indexed them to, as the designer knows a crossing's stream.
import { build } from 'esbuild'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const work = process.env.SCLASS_WORK
if (!work) throw Error('Set SCLASS_WORK to the bench folder.')
const perSource = Number(process.argv[2] ?? 300)
const parallel = Number(process.argv[3] ?? 4)
const read = (...p) => JSON.parse(readFileSync(path.join(work, ...p), 'utf8'))

// A fixed sample: every k-th record, so reruns ask the same points.
const sample = (items) =>
  items.filter((_, i) => i % Math.max(1, Math.floor(items.length / perSource)) === 0).slice(0, perSource)
const fiss = sample(read('data', 'fiss_sites.json').features.filter((f) => f.properties.CHANNEL_WIDTH > 0)).map(
  (f) => ({ source: 'FISS', point: f.geometry.coordinates, crewM: f.properties.CHANNEL_WIDTH, blueLineKey: null }),
)
const xing = read('model', 'pscis_segment.json')
const segs = read('snap', 'pscis_seg.json')
const pscis = sample(
  read('data', 'pscis.json').features.filter(
    (f) =>
      f.properties.DOWNSTREAM_CHANNEL_WIDTH > 0 &&
      f.properties.LOCATION_CONFIDENCE_IND === 'Y' &&
      segs[xing[f.properties.STREAM_CROSSING_ID]],
  ),
).map((f) => ({
  source: 'PSCIS',
  point: f.geometry.coordinates,
  crewM: f.properties.DOWNSTREAM_CHANNEL_WIDTH,
  blueLineKey: segs[xing[f.properties.STREAM_CROSSING_ID]].blue_line_key,
}))

const bundle = await build({
  entryPoints: [path.join(root, 'src/pages/dev-forestry-roads/modelledWidthService.ts')],
  bundle: true,
  format: 'iife',
  globalName: 'Width',
  write: false,
  minify: true,
  alias: { '@': path.join(root, 'src') },
  target: 'es2022',
})
const js = bundle.outputFiles[0].contents
const page = `<!doctype html><meta charset="utf-8"><title>width check</title><script>${Buffer.from(js)}</script>`
const server = createServer((_, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(page))
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const origin = `http://127.0.0.1:${server.address().port}/`

// PLAYWRIGHT_CHROMIUM: a browser binary when the repository's Playwright has none of its own.
const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {},
)
const tab = await browser.newPage()
await tab.goto(origin)
const started = Date.now()
const results = await tab.evaluate(
  async ({ points, parallel }) => {
    const out = new Array(points.length)
    let next = 0
    async function worker() {
      while (next < points.length) {
        const i = next++
        const p = points[i]
        const t0 = performance.now()
        try {
          const est = await Width.fetchWidthEstimate(p.point, { blueLineKey: p.blueLineKey })
          out[i] = {
            ...p,
            ms: performance.now() - t0,
            est: est && {
              widthM: est.widthM,
              formulaM: est.formulaM,
              source: est.source,
              near: est.nearEdgesM,
              d: est.distanceM,
              id: est.segment.linearFeatureId,
            },
          }
        } catch (e) {
          out[i] = { ...p, ms: performance.now() - t0, error: String(e) }
        }
      }
    }
    await Promise.all(Array.from({ length: parallel }, worker))
    const transfers = performance.getEntriesByType('resource').map((r) => r.transferSize || r.encodedBodySize)
    return { out, transfers }
  },
  { points: [...fiss, ...pscis], parallel },
)
const wallS = (Date.now() - started) / 1000
const heap = await tab.evaluate(() => performance.memory?.usedJSHeapSize ?? null)
await browser.close()
server.close()

const band = (w) => [1.5, 5, 20].filter((e) => w >= e).length
const q = (xs, f) => (xs.length ? xs.slice().sort((a, b) => a - b)[Math.floor(f * (xs.length - 1))] : NaN)
const lines = []
const say = (s) => (lines.push(s), console.log(s))
say(`browser read ${results.out.length} points in ${wallS.toFixed(1)} s (${parallel} at a time) from ${origin}`)
say(
  `  module bundle ${js.length} bytes, ${gzipSync(js).length} gzipped; page heap ${heap ? (heap / 1e6).toFixed(1) + ' MB' : 'n/a'}`,
)
const ms = results.out.map((r) => r.ms)
say(
  `  per request: median ${q(ms, 0.5).toFixed(0)} ms, 95th ${q(ms, 0.95).toFixed(0)} ms; transfer median ${q(results.transfers, 0.5)} B, 95th ${q(results.transfers, 0.95)} B`,
)
const summary = {}
for (const src of ['FISS', 'PSCIS']) {
  const rs = results.out.filter((r) => r.source === src)
  const errors = rs.filter((r) => r.error)
  const got = rs.filter((r) => r.est)
  say(
    `\n${src}: ${rs.length} points, ${got.length} with an estimate, ${rs.length - got.length - errors.length} with no stream within 60 m, ${errors.length} failed`,
  )
  if (errors.length) say(`  first error: ${errors[0].error}`)
  const bySource = {}
  for (const r of got) (bySource[r.est.source] ??= []).push(r)
  for (const [s, group] of [['all', got], ...Object.entries(bySource)]) {
    const e = group.map((r) => Math.log(r.est.widthM / r.crewM))
    const right = group.filter((r) => band(r.est.widthM) === band(r.crewM)).length
    const clear = group.filter((r) => !r.est.near.length)
    const clearRight = clear.filter((r) => band(r.est.widthM) === band(r.crewM)).length
    say(
      `  ${s.padEnd(17)} n ${String(group.length).padStart(4)}  bias x${Math.exp(q(e, 0.5)).toFixed(2)}  median error x${Math.exp(q(e.map(Math.abs), 0.5)).toFixed(2)}` +
        `  S1-S4 class ${((100 * right) / group.length).toFixed(0)} %  away from an edge ${clear.length} (${((100 * clearRight) / Math.max(1, clear.length)).toFixed(0)} % right)`,
    )
    summary[`${src} ${s}`] = { n: group.length, classRight: right, awayFromEdge: clear.length, awayRight: clearRight }
  }
  // The model alone, on every point with an estimate: what a stream with no crew width gets.
  const model = got.filter((r) => r.est.formulaM)
  const e = model.map((r) => Math.log(r.est.formulaM / r.crewM))
  const right = model.filter((r) => band(r.est.formulaM) === band(r.crewM)).length
  const near = (w) => [1.5, 3, 5, 20].some((edge) => Math.abs(Math.log(w / edge)) <= Math.log(1.5))
  const clear = model.filter((r) => !near(r.est.formulaM))
  const clearRight = clear.filter((r) => band(r.est.formulaM) === band(r.crewM)).length
  say(
    `  model alone       n ${String(model.length).padStart(4)}  bias x${Math.exp(q(e, 0.5)).toFixed(2)}  median error x${Math.exp(q(e.map(Math.abs), 0.5)).toFixed(2)}` +
      `  S1-S4 class ${((100 * right) / model.length).toFixed(0)} %  away from an edge ${clear.length} (${((100 * clearRight) / Math.max(1, clear.length)).toFixed(0)} % right)`,
  )
  summary[`${src} model alone`] = {
    n: model.length,
    classRight: right,
    awayFromEdge: clear.length,
    awayRight: clearRight,
  }
}
mkdirSync(path.join(work, 'results'), { recursive: true })
writeFileSync(
  path.join(work, 'results', 'browser.json'),
  JSON.stringify({ wallS, parallel, summary, results: results.out }, null, 1),
)
writeFileSync(path.join(work, 'results', 'browser.txt'), lines.join('\n') + '\n')
