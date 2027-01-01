// Run from the repository root. Capture the public regional inputs and reference outputs of each web Lab.
// No private data, URL state, project models or user settings are read.
import { createServer } from 'vite'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright'
import { readFileSync, writeFileSync } from 'node:fs'
// A capture is a fresh page without a saved model. Keep only numeric public
// source columns and coverage counts, never polygons, points or source records.
function pack(inputs) {
  const { settings, weights, rows } = inputs.index
  const byId = rows.map(({ region, metrics, counts }) => ({ region, metrics: { ...metrics }, counts: { ...counts } }))
  for (const source of [inputs.density, inputs.correlate]) {
    const lookup = new Map(source.rows.map((row) => [row.region.id, row]))
    for (const row of byId) {
      const next = lookup.get(row.region.id)
      if (!next) throw Error('Incompatible Lab boundaries.')
      for (const key of ['metrics', 'counts']) {
        for (const [field, n] of Object.entries(next[key])) {
          if (Number.isFinite(n) && n && !row[key][field]) row[key][field] = n
        }
      }
    }
  }
  const keys = Object.keys(rows[0].metrics).filter(
    (k) => weights[k] || byId.some((r) => Number.isFinite(r.metrics[k]) && r.metrics[k]),
  )
  console.log('Editable metrics:', keys.join(', '))
  const slim = byId.map(({ region, counts, metrics }) => ({
    region,
    counts,
    metrics: Object.fromEntries(keys.map((k) => [k, metrics[k]])),
  }))
  return gzipSync(JSON.stringify({ settings, weights, rows: slim })).toString('base64')
}
const server = await createServer({
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 5254, strictPort: true, hmr: false },
  plugins: [
    {
      name: 'capture-opening-labs',
      enforce: 'pre',
      transform(code, id) {
        if (!id.endsWith('/scorebuilder/ScoreBuilderSection.tsx')) return
        const marker = '  const bcEnviroScreenMapActive ='
        if (!code.includes(marker)) throw Error('Review the web lab pipeline before capture.')
        return code.replace(
          marker,
          `
      useEffect(()=>{
        if(datasets.loading||datasets.loadingRegions||!regionMetricRows.length||!results.scoredRegions.length)return
        const timer=setTimeout(()=>{
          window.snapshot={errors:datasets.dataErrors, level:sb.selectedRegionLevel,
            inputs:{weights:state.weights,settings:state.methodSettings,rows:regionMetricRows.map(({region:{id,name,source,level},metrics,counts})=>({region:{id,name,source,level},metrics,counts}))},
            recipe:state.activeExampleKey, density:state.densityMetric, x:state.correlateMetricX,y:state.correlateMetricY,
            rows:results.scoredRegions.map(({region,metrics,score,scoreColor})=>[
            region.id.split(':').at(-1),
            ...(lab==='index'?[score]:lab==='density'?[metrics[state.densityMetric]]:[metrics[state.correlateMetricX],metrics[state.correlateMetricY]]),
            mapRegionFillColors?.[region.id]??scoreColor])
          }
        },1200)
        return ()=>clearTimeout(timer)
      })
    ` + marker,
        )
      },
    },
  ],
})
await server.listen()
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})
try {
  const {
    openingViews: { labs },
  } = await server.ssrLoadModule('/src/lib/mapApps/defaults.ts')
  const output = 'apps/mobile/src/maps/labInputs.generated.js'
  const expected = process.argv.includes('--check')
    ? JSON.parse(readFileSync(output, 'utf8').split('export default ')[1]).data
    : undefined
  const data = {}
  for (const level of ['communityPolygon', 'ct', 'da']) {
    const area = (data[level] = {})
    const inputs = {}
    for (const [id, slug] of Object.entries({
      index: 'score-builder',
      density: 'density-lab',
      correlate: 'correlation-lab',
    })) {
      const page = await browser.newPage()
      page.on('pageerror', (err) => console.error(err.message.slice(0, 160)))
      const query = new URLSearchParams(level === 'communityPolygon' ? {} : { src: 'census', level })
      // Crime is in none of the opening pairs, and Field offers its metrics from the same capture.
      if (id === 'correlate') query.set('ds', 'parks,census,crime')
      await page.goto(server.resolvedUrls.local[0] + slug + '?' + query, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => !!window.snapshot, undefined, { timeout: 45000 })
      const {
        errors,
        level: actual,
        recipe,
        density,
        x,
        y,
        rows,
        inputs: source,
      } = await page.evaluate(() => window.snapshot)
      console.log(level, id, actual, recipe, density, x, y, rows.length, rows[0], errors)
      if (
        errors.length ||
        actual !== level ||
        new Set(rows.map((r) => r[0])).size !== rows.length ||
        rows.some((r) => !r.at(-1) || r.slice(1, -1).some((n) => !Number.isFinite(n)))
      )
        throw Error('Invalid lab output for ' + id + ' ' + level)
      if (recipe !== labs.recipe || density !== labs.density || x !== labs.x || y !== labs.y)
        throw Error('Web lab defaults changed. Review units and labels.')
      if (expected) {
        const byId = new Map(expected[level][id].map((row) => [row[0], row]))
        if (
          byId.size !== rows.length ||
          rows.some((row) =>
            row.some((value, i) => {
              const old = byId.get(row[0])?.[i]
              return typeof value === 'number' ? typeof old !== 'number' || Math.abs(value - old) > 1e-8 : value !== old
            }),
          )
        )
          throw Error('Review changed web results for ' + level + ' ' + id + ' and regenerate the snapshot.')
      }
      inputs[id] = source
      area[id] = rows
      await page.close()
    }
    area.inputs = pack(inputs)
    if (expected && expected[level].inputs !== area.inputs) throw Error('Review changed web inputs for ' + level)
  }
  if (!expected)
    writeFileSync(
      output,
      '// Generated by apps/mobile/scripts/lab-inputs.mjs from public web aggregates.\n// prettier-ignore\nexport default ' +
        JSON.stringify({ date: new Date().toLocaleDateString('en-CA', { timeZone: 'America/Vancouver' }), data }) +
        '\n',
    )
} finally {
  await browser.close()
  await server.close()
}
