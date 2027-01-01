// Run at the repository root. Let the real web preview load and join public datasets.
// Save region aggregates only. Reference scores are for parity checks, never for drawing.
import { createDataSourceResolver } from '../../../scripts/lib/data-source-path.mjs'
import { bcDaManifest, daCode, overviewPaths } from '../../../src/lib/studyArea/bcDa.ts'
import { createServer } from 'vite'
import { chromium } from 'playwright'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { join } from 'node:path'
const dir = process.env.INDEX_CACHE
if (!dir) throw Error('Set INDEX_CACHE to an empty scratch directory.')
mkdirSync(dir, { recursive: true })
const read = (p) => JSON.parse(readFileSync('public/data/projects/' + p, 'utf8'))
const projects = read('index.json')
  .projects.map(({ file }) => read(file))
  .filter((p) => p.lab)
// Keep just the names of the overview chunks intersecting each region. No polygons in the app bundle.
let chunkIndex
function censusChunks(rows) {
  if (rows[0]?.region.level !== 'bcDaSimplified') return
  if (!chunkIndex) {
    const resolve = createDataSourceResolver(process.cwd())
    const source = (path) => JSON.parse(readFileSync(resolve(path.slice('/data/'.length)), 'utf8'))
    chunkIndex = new Map()
    for (const path of overviewPaths(source(bcDaManifest)))
      for (const feature of source(path).features) chunkIndex.set(daCode(feature.properties), path)
  }
  const needed = new Set(rows.map((row) => chunkIndex.get(row.region.id.split(':').at(-1))))
  if (needed.has(undefined)) throw Error('Census geometry does not match the web regions.')
  return [...needed].sort()
}
const server = await createServer({
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 5241, hmr: false },
  plugins: [
    {
      name: 'capture-project-aggregates',
      enforce: 'pre',
      transform(code, id) {
        if (!id.endsWith('/scorebuilder/ProjectScoreMapPreview.tsx')) return
        const end = code.indexOf('  const bcEnviroScreenMapActive =')
        if (end < 0) throw Error('Review the updated project preview before capturing scores.')
        return (
          code.slice(0, end) +
          `
   useEffect(()=>{
     if(datasets.loading || datasets.loadingRegions || !regionMetricRows.length||
       (control.weights.walkabilityMiSurface && !walkabilityMiByRegion.size))return
     const handle=setTimeout(()=>{
       window.snapshot={
         errors:datasets.dataErrors,
         rows:regionMetricRows.map(({region:{id,name,level,source},...row})=>({region:{id,name,source,level},...row})),
         settings:control.methodSettings,weights:control.weights,paletteProfile:results.scorePaletteProfile,
         reference:results.unfilteredScoredRegions.map(r=>[r.region.id,r.score])
       }
     },650)
     return ()=>clearTimeout(handle)
   })
   return null
 }
 import {createRoot} from 'react-dom/client'
 const root=createRoot(document.getElementById('root'))
 window.preview=p=>{window.snapshot=null;root.render(<ProjectScoreMapPreview key={p.slug} project={p} showScoreSurface showPoints={false}/>)}`
        )
      },
    },
  ],
})
await server.listen()
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
})
try {
  const page = await browser.newPage()
  page.on('pageerror', (err) => console.error(err.message.slice(0, 350)))
  page.on('response', (r) => {
    if (r.status() >= 400) console.error(r.status(), r.url().slice(0, 160))
  })
  await page.route('**/capture.html', async (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: await server.transformIndexHtml(
        '/capture.html',
        '<div id="root"></div><script type="module" src="/src/maps/scorebuilder/ProjectScoreMapPreview.tsx"></script>',
      ),
    }),
  )
  await page.goto(server.resolvedUrls.local[0] + 'capture.html')
  await page.waitForFunction(() => window.preview !== undefined)
  const records = {},
    pool = [],
    seen = new Map()
  const encode = (v) => gzipSync(JSON.stringify(v), { level: 9 }).toString('base64')
  // Many presets reuse the same study area and whole columns of metrics.
  function column(v) {
    const encoded = encode(v)
    if (!seen.has(encoded)) {
      seen.set(encoded, pool.length)
      pool.push(encoded)
    }
    return seen.get(encoded)
  }
  for (const p of projects) {
    const file = join(dir, p.slug + '.json')
    if (!existsSync(file)) {
      await page.evaluate((p) => window.preview(p), p)
      try {
        await page.waitForFunction(() => !!window.snapshot, undefined, { timeout: 45000 })
        const result = await page.evaluate(() => JSON.stringify(window.snapshot))
        const { errors, rows } = JSON.parse(result)
        if (errors.length) throw Error(errors.join(' / '))
        console.log(p.slug, rows.length)
        writeFileSync(file, result)
      } catch (e) {
        console.error(p.slug, e.message)
        continue
      }
    }
    const { rows, ...model } = JSON.parse(readFileSync(file, 'utf8'))
    // The optional dataset can be absent without a web load error. Never publish
    // a fixture of synthetic zero scores, even when resuming a cached run.
    if (
      model.settings.aggregation === 'climateHealthCategories' &&
      !rows.some((row) =>
        Object.keys(model.weights).some(
          (key) => key.startsWith('climateHealth.') && model.weights[key] && Number.isFinite(row.metrics[key]),
        ),
      )
    )
      throw Error('Missing climate-health inputs for ' + p.slug + '. Sync data and recapture this project.')
    const columns = (part) =>
      Object.fromEntries(
        [...new Set(rows.flatMap((r) => Object.keys(r[part])))].map((k) => [k, column(rows.map((r) => r[part][k]))]),
      )
    records[p.slug] = encode({
      ...model,
      recipe: p.lab,
      chunks: censusChunks(rows),
      regions: column(rows.map(({ counts, metrics, ...other }) => other)),
      counts: columns('counts'),
      metrics: columns('metrics'),
    })
  }
  if (Object.keys(records).length !== projects.length)
    throw Error('Some inputs unavailable, retry with the same cache.')
  const output = {
    date: new Date().toLocaleDateString('en-CA', { timeZone: 'America/Vancouver' }),
    pool,
    models: records,
  }
  writeFileSync(
    'apps/mobile/src/projects/inputs.generated.js',
    '// Generated by scripts/index-inputs.mjs\n// prettier-ignore\nexport default ' +
      JSON.stringify(output, null, 2) +
      '\n',
  )
} finally {
  await browser.close()
  await server.close()
}
