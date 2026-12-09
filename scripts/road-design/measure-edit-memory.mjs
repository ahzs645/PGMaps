#!/usr/bin/env node
/* global process, console, document */
/**
 * Measures the memory one edit keeps in the road designer: adds `--culverts` culverts to the training
 * road, one at a time at stations `--spacing` metres apart, and after each one forces two garbage
 * collections and reads the page's JS heap through the DevTools protocol. Reports the heap after
 * each culvert and the least-squares slope in MB per culvert, which is what an edit keeps alive.
 *
 * Run it against a production build: the development builds of React 18 and 19 keep different
 * debugging records for each element, so a dev server compares those rather than the leak. The
 * designer's standalone build needs no data submodule and serves the designer at `/`:
 *
 *   npm run road-design:build && npm run road-design:preview -- --port 5199 &
 *   node scripts/road-design/measure-edit-memory.mjs --base http://localhost:5199 --path / --culverts 24
 *
 * `--chromium <path>` launches that browser, for a machine whose browsers are another Playwright's.
 *
 * Results: `docs/forestry-road-design/known-issues.md`, **Memory per edit**.
 */
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 ? args[index + 1] : fallback
}
const BASE = option('base', 'http://localhost:5199')
const PATH = option('path', '/dev/forestry/road-design')
const CULVERTS = Number(option('culverts', '24'))
const SPACING_M = Number(option('spacing', '20'))
const FIRST_M = Number(option('first', '20'))
const SETTLE_MS = Number(option('settle', '1500'))
const CHROMIUM = option('chromium', undefined)

const browser = await chromium.launch({
  ...(CHROMIUM ? { executablePath: CHROMIUM } : {}),
  args: ['--js-flags=--expose-gc'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1512, height: 982 }, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  // No basemap: its tiles are not what is measured.
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('HeapProfiler.enable')
  const heapMb = async () => {
    await cdp.send('HeapProfiler.collectGarbage')
    await cdp.send('HeapProfiler.collectGarbage')
    const { usedSize } = await cdp.send('Runtime.getHeapUsage')
    return Math.round((usedSize / 1024 / 1024) * 10) / 10
  }

  await page.goto(`${BASE}${PATH}?example=training&interface=workbench`)
  await page.waitForFunction(
    () => document.querySelector('[data-testid="road-map-ready"]')?.getAttribute('data-ready') === 'true',
    null,
    { timeout: 120_000 },
  )
  await page
    .getByRole('tablist', { name: 'Road workflow', exact: true })
    .getByRole('tab', { name: 'Engineering', exact: true })
    .click()
  await page
    .getByRole('tablist', { name: 'Engineering inputs', exact: true })
    .getByRole('tab', { name: 'Drainage', exact: true })
    .click()
  await page.waitForTimeout(SETTLE_MS)

  const station = page.getByLabel('Selected station metres', { exact: true })
  const add = page.getByRole('button', { name: 'Add culvert at station', exact: true })
  const heap = [await heapMb()]
  for (let culvert = 1; culvert <= CULVERTS; culvert++) {
    await station.fill(String(FIRST_M + (culvert - 1) * SPACING_M))
    await station.press('Enter')
    await add.click()
    // The inventory's header counts them; its rows are a virtual list, so only those in view exist.
    await page.waitForFunction(
      ([count]) => {
        const text = document.querySelector('[data-testid="road-culvert-inventory"]')?.textContent ?? ''
        return Number(/(\d+) culverts?/.exec(text)?.[1] ?? 0) >= count
      },
      [culvert],
      { timeout: 60_000 },
    )
    await page.waitForTimeout(SETTLE_MS)
    heap.push(await heapMb())
    console.error(`culvert ${culvert}: ${heap.at(-1)} MB`)
  }
  const counted = Number(
    /(\d+) culverts?/.exec((await page.getByTestId('road-culvert-inventory').textContent()) ?? '')?.[1] ?? 0,
  )

  // Least squares over the culverts, the opening's heap left out of the fit's first point.
  const xs = heap.map((_, i) => i).slice(1)
  const ys = heap.slice(1)
  const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length
  const mx = mean(xs)
  const my = mean(ys)
  const slope =
    xs.reduce((sum, x, i) => sum + (x - mx) * (ys[i] - my), 0) / xs.reduce((sum, x) => sum + (x - mx) ** 2, 0)
  console.log(
    JSON.stringify(
      {
        culverts: counted,
        heapMbAtOpen: heap[0],
        heapMbAtEnd: heap.at(-1),
        mbPerCulvert: Math.round(slope * 100) / 100,
        heapMb: heap,
        pageErrors: errors,
      },
      null,
      2,
    ),
  )
} finally {
  await browser.close()
}
