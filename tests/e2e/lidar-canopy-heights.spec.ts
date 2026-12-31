import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { TileRecord } from '../../src/lib/lidar/tileChmFolder'

test.use({ serviceWorkers: 'block' })
const batchModule = /laz_batch(?:-[\w-]+)?\.wasm$/

async function run(page: Page, folder: string, rust: boolean, count: number) {
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.goto('/dev/lidar/tiles/', { waitUntil: 'domcontentloaded' })
  await page.locator('input[webkitdirectory]').first().setInputFiles(folder)
  const toggle = page.getByRole('button', { name: /^Use Rust for canopy heights/ })
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  if (rust) await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', String(rust))
  if (count > 1) {
    await page.getByRole('combobox', { name: 'Tiles at once' }).click()
    await page.getByRole('option', { name: String(count), exact: true }).click()
  }
  const start = page.getByRole('button', { name: count === 1 ? 'Make 1 tile' : `Make ${count} tiles`, exact: true })
  await expect(start).toBeEnabled()
  const t = performance.now()
  await start.click()
  await expect(page.locator('li[data-status="done"],li[data-status="failed"]')).toHaveCount(count, {
    timeout: count === 1 ? 60000 : 2400000,
  })
  const seconds = (performance.now() - t) / 1000
  await expect(page.locator('li[data-status="failed"]')).toHaveCount(0)
  const download = async (label: string) => {
    const pending = page.waitForEvent('download')
    await page.getByRole('button', { name: label, exact: true }).click()
    const file = await pending
    return readFile(await file.path())
  }
  const records: TileRecord[] = JSON.parse((await download('Download tile timings and details')).toString())
  expect(records).toHaveLength(count)
  const hashes: Record<string, string> = {}
  const labels = await page
    .getByRole('button', { name: /^Download .*\.tif$/ })
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')!))
  expect(labels).toHaveLength(count)
  if (count > 1) labels.push('Download', 'Download maximum VRT')
  for (const label of labels)
    hashes[label] = createHash('sha256')
      .update(await download(label))
      .digest('hex')
  return { seconds, records, hashes }
}

function processingResults(records: TileRecord[]) {
  return records.map(({ seconds, made, stats, ...tile }) => {
    const { timingsMs, normalization, decompression, reads, ...counts } = stats
    return { ...tile, counts, reads: reads && { ...reads, edgeMs: undefined } }
  })
}

async function fixture(info: TestInfo) {
  const folder = info.outputPath('tiles')
  await mkdir(folder, { recursive: true })
  await copyFile('tests/fixtures/restoration-synthetic.laz', join(folder, 'sample.laz'))
  return folder
}

test('canopy worker produces identical GeoTIFFs with Rust, JavaScript and a missing kernel', async ({ page }, info) => {
  test.setTimeout(180000)
  const folder = await fixture(info)
  const js = await run(page, folder, false, 1)
  expect(js.records[0].stats.normalization?.engine).toBe('javascript')
  expect(js.records[0].stats.decompression).toEqual({ batchCalls: 2, batchPoints: 160, pointCalls: 0 })
  const rust = await run(page, folder, true, 1)
  expect(rust.records[0].stats.normalization?.engine).toBe('rust-wasm')
  expect(processingResults(rust.records)).toEqual(processingResults(js.records))
  expect(rust.hashes).toEqual(js.hashes)
  await page.route(/canopy_height(?:-[\w-]+)?\.wasm$/, (route) => route.abort())
  const fallback = await run(page, folder, true, 1)
  expect(fallback.records[0].stats.normalization).toMatchObject({ engine: 'javascript', reason: 'unavailable' })
  await expect(page.locator('li[data-status="done"]')).toContainText('JS fallback')
  expect(processingResults(fallback.records)).toEqual(processingResults(js.records))
  expect(fallback.hashes).toEqual(js.hashes)
  await page.route(batchModule, (route) => route.abort())
  const original = await run(page, folder, false, 1)
  expect(original.records[0].stats.decompression).toEqual({ batchCalls: 0, batchPoints: 0, pointCalls: 160 })
  expect(processingResults(original.records)).toEqual(processingResults(js.records))
  expect(original.hashes).toEqual(js.hashes)
})

test('compare four neighbouring LAZ files in fresh browser contexts', async ({ browser }, info) => {
  const folder = process.env.PGMAPS_CHM_BENCH_DIR
  test.skip(!folder, 'Set PGMAPS_CHM_BENCH_DIR to a local folder of four adjoining tiles from one survey.')
  const compareLaz = process.env.PGMAPS_CHM_COMPARE_LAZ === '1'
  test.setTimeout(compareLaz ? 8100000 : 5400000)
  const runs = []
  for (const name of compareLaz ? ['original', 'rust', 'js'] : ['js', 'rust']) {
    const rust = name !== 'js'
    const page = await browser.newPage({ serviceWorkers: 'block', baseURL: info.project.use.baseURL })
    try {
      if (name === 'original') await page.route(batchModule, (route) => route.abort())
      const result = await run(page, folder!, rust, 4)
      await writeFile(info.outputPath(name + '.json'), JSON.stringify(result, null, 2))
      for (const record of result.records) {
        expect(record.stats.normalization?.engine).toBe(rust ? 'rust-wasm' : 'javascript')
        if (compareLaz) {
          const points = record.stats.points * record.stats.reads!.passes
          expect(record.stats.decompression).toMatchObject(
            name === 'original' ? { batchPoints: 0, pointCalls: points } : { batchPoints: points, pointCalls: 0 },
          )
        }
      }
      runs.push(result)
    } finally {
      await page.close()
    }
  }
  for (const result of runs.slice(1)) {
    expect(result.hashes).toEqual(runs[0].hashes)
    expect(processingResults(result.records)).toEqual(processingResults(runs[0].records))
  }
})
