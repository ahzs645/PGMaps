import { expect, test, type Page } from '@playwright/test'
import { gzipSync } from 'node:zlib'
import { readFile } from 'node:fs/promises'

test.use({ serviceWorkers: 'block' })

const hub = { hub_name: 'Lakeview', type: 'less', market: 'US', latitude: 30, longitude: 5, value: null }
const hubs = [
  hub,
  { ...hub, type: 'greater2026', value: 920 },
  { ...hub, hub_name: 'Coast', type: 'greater', value: 550, longitude: 10, market: 'Australia' },
]
const network = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'MultiLineString',
        coordinates: [
          [
            [1, 23],
            [5, 30],
            [11, 36],
          ],
        ],
      },
    },
  ],
}

async function setup(page: Page) {
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({
      json: { version: 8, glyphs: 'https://glyphs.test/{fontstack}/{range}.pbf', sources: {}, layers: [] },
    }),
  )
  await page.route('https://openinframap.org/**', (route) =>
    route.fulfill({
      contentType: 'application/vnd.mapbox-vector-tile',
      body: Buffer.alloc(0),
    }),
  )
  await page.route('**/data/projects/iea-data-centres/*.gz', (route) =>
    route.fulfill({
      contentType: 'application/gzip',
      body: gzipSync(JSON.stringify(route.request().url().endsWith('hubs.json.gz') ? { hubs } : network)),
    }),
  )
}

// Read MapLibre's loaded style and rendered features from the same React map ref as the research explorer tests.
async function mapState(page: Page) {
  return page.locator('.maplibregl-map').evaluate((container) => {
    const key = Object.keys(container).find((name) => name.startsWith('__reactFiber$'))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let node = key ? (container as any)[key] : null
    for (let depth = 0; node && depth < 100; depth++, node = node.return) {
      for (let hook = node.memoizedState, index = 0; hook && index < 50; index++, hook = hook.next) {
        const map = hook.memoizedState?.current ?? hook.memoizedState
        if (typeof map?.getStyle !== 'function') continue
        const layers = map.getStyle()?.layers ?? []
        const sources: string[] = []
        const counts: Record<string, number> = {}
        for (const layer of layers) {
          if (!layer.source?.includes('explorer') || layer.id.includes('-sel-')) continue
          sources.push(layer.source)
          counts[layer.source] = map.queryRenderedFeatures({ layers: [layer.id] }).length
        }
        return {
          sources,
          counts,
          zoom: map.getZoom(),
          filter: map.getLayer('explorer-lines-grid') && map.getFilter('explorer-lines-grid'),
        }
      }
    }
    return null
  })
}

const overlays = [
  ['High-voltage power lines', 'explorer-lines-grid'],
  ['Terrestrial fibre', 'line-shared-explorer-terrestrial'],
  ['Submarine fibre', 'line-shared-explorer-submarine'],
]
const points = 'circle-shared-explorer-points'
const sources = [...overlays.map(([, source]) => source), points]

for (const width of [1440, 390]) {
  test(`IEA project displays and controls all three networks and filtered hub records at ${width}px`, async ({
    page,
  }) => {
    test.setTimeout(75000)
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    await setup(page)
    await page.goto('/projects')
    await page.getByRole('textbox', { name: 'Search projects' }).fill('IEA Data Centre Map')
    await page.getByRole('button', { name: width === 390 ? 'Enter Project' : 'Enter', exact: true }).click()
    await expect(page).toHaveURL(/\/projects\/iea-data-centres$/)
    const handle = page.locator('[data-map-mobile-sheet-handle]')
    if (width === 390) await handle.press('End')
    const sidebar = page.locator('[data-explorer-sidebar-scroll]')
    await expect.poll(async () => (await mapState(page))?.sources).toEqual(sources)
    await expect.poll(async () => (await mapState(page))?.counts[points]).toBe(3)
    expect((await mapState(page))?.filter).toEqual(['>=', ['to-number', ['get', 'voltage'], 0], 110])
    for (const [label, source] of overlays) {
      if (source.startsWith('line-shared'))
        await expect.poll(async () => (await mapState(page))?.counts[source]).toBeGreaterThan(0)
      const toggle = sidebar.getByRole('button', { name: new RegExp(label) })
      await expect(toggle).toHaveAttribute('aria-pressed', 'true')
      await toggle.click()
      await expect.poll(async () => (await mapState(page))?.sources).toEqual(sources.filter((item) => item !== source))
      await expect(toggle).toHaveAttribute('aria-pressed', 'false')
      if (width === 1440) await page.getByRole('button', { name: new RegExp(label + '.*Off') }).click()
      else await toggle.click()
      await expect.poll(async () => (await mapState(page))?.sources).toEqual(sources)
    }

    const search = sidebar.getByPlaceholder('Search hubs or markets…')
    await search.fill('us')
    await expect(sidebar.locator('tbody tr')).toHaveCount(2)
    await expect.poll(async () => (await mapState(page))?.counts[points]).toBe(2)
    const download = page.waitForEvent('download')
    await sidebar.getByRole('button', { name: 'Export 2 records as GeoJSON' }).click()
    const rows = JSON.parse(await readFile(await (await download).path(), 'utf8')).features
    expect(rows.map((row: { properties: { value: number | null } }) => row.properties.value)).toEqual([920, null])
    await sidebar
      .getByRole('button', { name: /^Lakeview/ })
      .first()
      .click()
    const popup = page.locator('.maplibregl-popup')
    await expect(popup).toContainText('920 MW')
    await expect(popup).toContainText('Unreported')
    await expect.poll(async () => (await mapState(page))?.zoom).toBeGreaterThan(7.9)
    if (width === 390) await handle.press('End')
    await sidebar.getByRole('button', { name: /^Planned > 500 MW/ }).click()
    await expect(popup).toHaveCount(0)
    await expect(sidebar.locator('tbody tr')).toHaveCount(1)
    await search.fill('missing')
    await expect(sidebar.getByText('No matching locations')).toBeVisible()
    await expect(sidebar.getByRole('button', { name: /Export 0 records as CSV/ })).toBeDisabled()
    await page.getByRole('button', { name: 'Clear all filters' }).click()
    await expect(sidebar.locator('tbody tr')).toHaveCount(3)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.getByRole('button', { name: 'All projects' }).click()
    await expect(page.getByRole('textbox', { name: 'Search projects' })).toBeVisible()
    expect(errors).toEqual([])
  })
}

test('opens all three local files without posting data or fetching fibre files', async ({ page }) => {
  await setup(page)
  await page.route('**/iea-data-centres/hubs.json.gz', (route) => route.fulfill({ json: {} }))
  await page.goto('/projects/iea-data-centres')
  const picker = page.getByLabel('IEA snapshot files')
  const files = ['hubs.json.gz', 'terrestrial.geojson.gz', 'submarine.geojson.gz'].map((name, index) => ({
    name,
    mimeType: 'application/gzip',
    buffer: gzipSync(JSON.stringify(index === 0 ? { hubs } : network)),
  }))
  await picker.setInputFiles(files.slice(0, 1))
  await expect(page.getByRole('alert').filter({ hasText: 'Missing terrestrial.geojson.gz' })).toBeVisible()
  const unexpected: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' || request.url().endsWith('.gz')) unexpected.push(request.url())
  })
  await picker.setInputFiles(files.reverse())
  await expect.poll(async () => (await mapState(page))?.sources).toEqual(sources)
  await expect.poll(async () => (await mapState(page))?.counts[points]).toBe(3)
  expect(unexpected).toEqual([])
})

test('a bad snapshot can be retried and a failing fibre file leaves the other layers visible', async ({ page }) => {
  await setup(page)
  let fail = true
  await page.route('**/iea-data-centres/{hubs.json,terrestrial.geojson}.gz', (route) =>
    fail ? route.fulfill({ json: {} }) : route.fallback(),
  )
  await page.goto('/projects/iea-data-centres')
  await expect(page.getByText(/IEA data unavailable/)).toBeVisible()
  await page.unroute('**/iea-data-centres/{hubs.json,terrestrial.geojson}.gz')
  await page.route('**/iea-data-centres/terrestrial.geojson.gz', (route) =>
    fail ? route.fulfill({ json: {} }) : route.fallback(),
  )
  await page.getByRole('button', { name: 'Try again' }).click()
  const retry = page.getByRole('button', { name: /Terrestrial fibre.*Unavailable/ })
  await expect(retry).toBeVisible()
  await expect.poll(async () => (await mapState(page))?.sources).toEqual([sources[0], sources[2], points])
  fail = false
  await retry.click()
  await page
    .locator('[data-explorer-sidebar-scroll]')
    .getByRole('button', { name: /Terrestrial fibre/ })
    .click()
  await expect.poll(async () => (await mapState(page))?.sources).toEqual(sources)
})
