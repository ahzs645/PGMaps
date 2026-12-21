import process from 'node:process'
import console from 'node:console'
import { URL } from 'node:url'
// From the repository root, run node scripts/graphkit/benchmark.mjs after installing Playwright Chromium.
// Two warmups, then five alternating pairs per workload. No production API or user data.
import { chromium } from '@playwright/test'
import { build } from 'vite'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../../', import.meta.url))
const entry = resolve(root, 'scripts/graphkit/fixture.jsx')
const result = await build({
  root,
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  resolve: { alias: { '@': resolve(root, 'src') }, dedupe: ['react', 'react-dom', 'd3'] },
  define: { 'process.env.NODE_ENV': '"production"' },
  build: { write: false, lib: { entry, formats: ['es'], name: 'bench' } },
})
const code = (Array.isArray(result) ? result[0] : result).output
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const page = await browser.newPage({ viewport: { width: 1120, height: 940 } })
  const failures = []
  page.on('pageerror', (e) => {
    console.error(e.message.slice(0, 140))
    failures.push(e.message.slice(0, 80))
  })
  await page.route(/^https?:/, (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset="utf-8"><body><div id="report" style="width:900px"></div></body>',
      })
    const part = code.find((c) => '/' + c.fileName === path)
    if (!part) return route.abort()
    return route.fulfill({ contentType: 'application/javascript', body: part.code || part.source })
  })
  await page.goto('http://localhost/')
  await page.evaluate(
    async (x) => {
      globalThis.bench = await import('/' + x)
    },
    code.find((c) => c.isEntry).fileName,
  )
  console.log('ready', browser.version())

  const median = (vs) => vs.sort((a, b) => a - b)[Math.floor(vs.length / 2)]
  for (const [chart, num] of [
    ['bars', 8],
    ['stacked', 8],
    ['lines', 8],
    ['matrix', 8],
    ['box', 8],
    ['matrix', 32],
    ['box', 24],
  ]) {
    const trials = await page.evaluate((x) => globalThis.bench.paired(x), [chart, num, 5])
    for (const mode of ['native', 'graphkit']) {
      const runs = trials.filter((r) => r.mode === mode)
      const summary = Object.fromEntries(
        ['svg', 'png', 'pdf', 'export', 'bytes', 'tiles'].map((k) => [k, median(runs.map((r) => r[k]))]),
      )
      console.log(JSON.stringify({ chart, num, mode, ...summary }))
      if (
        mode === 'graphkit' &&
        process.env.GRAPHKIT_MAX_EXPORT_MS &&
        summary.export > Number(process.env.GRAPHKIT_MAX_EXPORT_MS)
      )
        failures.push(chart + ' exceeded export budget')
    }
  }
  if (failures.length) throw Error(failures.join('\n'))
} finally {
  await browser.close()
}
