/** See README.md. No dev server or network access required. */
import { chromium } from '@playwright/test'
import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import process from 'node:process'
import console from 'node:console'
import { Buffer } from 'node:buffer'

const [modulePath, ...files] = process.argv.slice(2)
if (!files.length) throw Error('Expected the compiled walk.wasm and one or more clipped LAS/LAZ paths.')
const bundle = await build({
  entryPoints: ['scripts/lidar/height-bench/run.mjs'],
  bundle: true,
  write: false,
  platform: 'browser',
  target: 'es2022',
  format: 'esm',
})
const assets = new Map([
  ['', ['text/html', '<title>PGMaps height benchmark</title><input type="file">']],
  ['run.mjs', ['text/javascript', bundle.outputFiles[0].contents]],
  ['walk.wasm', ['application/wasm', await readFile(modulePath)]],
  ['laz.wasm', ['application/wasm', await readFile('node_modules/laz-perf/lib/web/laz-perf.wasm')]],
])
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
try {
  const results = []
  for (const file of files) {
    const page = await browser.newPage()
    page.on('pageerror', (err) => console.error(err))
    page.on('console', (msg) => console.error(msg.text()))
    const origin = 'http://localhost/'
    await page.route('**/*', (route) => {
      const url = route.request().url()
      const asset = url.startsWith(origin) && assets.get(url.slice(origin.length))
      return asset ? route.fulfill({ contentType: asset[0], body: Buffer.from(asset[1]) }) : route.abort()
    })
    await page.goto(origin)
    await page.locator('input').setInputFiles(file)
    const stats = await page.locator('input').evaluate(async (el) => {
      const { measure } = await import('/run.mjs')
      return measure(el.files[0])
    })
    results.push({ file: basename(file), ...stats })
    if (stats.mismatches) process.exitCode = 1
    await page.close()
  }
  console.log(JSON.stringify({ browser: browser.version(), results }, null, 2))
} finally {
  await browser.close()
}
