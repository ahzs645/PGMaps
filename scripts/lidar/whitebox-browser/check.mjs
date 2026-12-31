/**
 * Run from PGMaps after npm run toolkit:build.
 * node scripts/lidar/whitebox-browser/check.mjs dem.tif NEW_DIRECTORY [outlet_easting outlet_northing]
 * Set CHROMIUM to a system Chromium executable or use Playwright's default.
 * Playwright intercepts all requests. Neither the DEM nor results leave this computer.
 */
import { Buffer } from 'node:buffer'
import process from 'node:process'
import console from 'node:console'
import { unzipSync } from 'fflate'
import { chromium } from '@playwright/test'
import { build } from 'esbuild'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { createHash } from 'node:crypto'

const [source, directory, ...xy] = process.argv.slice(2)
if (!directory || (xy.length && (xy.length !== 2 || !xy.every((v) => Number.isFinite(Number(v))))))
  throw Error('Expected DEM, new output directory, and optionally both projected outlet coordinates.')
const bytes = await readFile(source)
const wasm = await readFile('node_modules/whitebox-wasm/whitebox-cli.wasm')
const { version } = JSON.parse(await readFile('node_modules/whitebox-wasm/package.json', 'utf8'))
const digest = (b) => createHash('sha256').update(b).digest('hex')
const bundle = await build({
  entryPoints: ['scripts/lidar/whitebox-browser/worker.mjs'],
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
})
const origin = 'http://localhost/'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
try {
  const page = await browser.newPage()
  const assets = new Map([
    ['', ['text/html', '<title>PGMaps terrain checks</title>']],
    ['worker.mjs', ['text/javascript', bundle.outputFiles[0].contents]],
    ['engine.wasm', ['application/wasm', wasm]],
    ['dem.tif', ['image/tiff', bytes]],
  ])
  await page.route('**/*', (route) => {
    const url = route.request().url()
    const asset = url.startsWith(origin) && assets.get(url.slice(origin.length))
    return asset ? route.fulfill({ contentType: asset[0], body: Buffer.from(asset[1]) }) : route.abort()
  })
  page.on('console', (msg) => console.log(msg.text()))
  await page.goto(origin)
  const result = await page.evaluate(
    (outlet) =>
      new Promise((resolve, reject) => {
        const { Worker, URL, Blob } = globalThis
        const worker = new Worker('./worker.mjs', { type: 'module' })
        worker.onerror = (e) => reject(Error(e.message))
        worker.onmessage = ({ data }) => {
          if (data.error) return reject(Error(data.error))
          globalThis.resultsArchive = URL.createObjectURL(new Blob([data.archive]))
          resolve({ files: data.files, stats: data.stats })
        }
        worker.postMessage(outlet)
      }),
    xy.map(Number),
  )
  await mkdir(directory)
  const saved = page.waitForEvent('download', { timeout: 120000 })
  await page.evaluate(() => {
    const link = globalThis.document.createElement('a')
    link.href = globalThis.resultsArchive
    link.download = 'results.zip'
    link.click()
  })
  const artifacts = unzipSync(await readFile(await (await saved).path()))
  for (const name of result.files) await writeFile(join(directory, basename(name)), artifacts[name])
  const record = {
    input: basename(source),
    sha256: digest(bytes),
    chromium: browser.version(),
    whiteboxWasm: version,
    engineSha256: digest(wasm),
    ...result.stats,
    outputs: result.files,
  }
  await writeFile(join(directory, 'run.json'), JSON.stringify(record, null, 2) + '\n')
  console.log(JSON.stringify(record, null, 2))
  if (record.wbCells < 10000 || record.basin.cells < 10000)
    console.warn('The outlet misses the 1 ha stream network in at least one model. Check the channel position.')
  if (record.truncated || record.basin.truncated)
    console.warn('The upstream area reaches a grid edge or missing terrain. Check coverage before using the result.')
} finally {
  await browser.close()
}
