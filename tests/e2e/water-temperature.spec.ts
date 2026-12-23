import { readFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { choose } from './styled-select'
import { graphs, openFigure } from './figure-menu'

test.use({ serviceWorkers: 'block' })
const stations = ['A', 'B', 'C', 'D', 'E'].map((id, index) => ({
  station_id: id,
  station_code: id,
  station_description: `Stream ${id}`,
  waterbody_name: `River ${id}`,
  latitude: 54 + index * 0.1,
  longitude: -125 + index * 0.3,
  filename: `${id}.json`,
  start: '2023-01-01',
  end: '2023-03-31',
  n: 90,
  provider_name: 'UNBC',
  url: '',
}))
const observations = Array.from({ length: 90 }, (_, index) => ({
  date: new Date(Date.UTC(2023, 0, index + 1)).toISOString().slice(0, 10),
  temp_c: index % 20,
  airtemp_c: index % 25,
}))

const boundary = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { boundaryCode: '8886' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-126, 53],
            [-124.9, 53],
            [-124.9, 54.5],
            [-126, 54.5],
            [-126, 53],
          ],
        ],
      },
    },
  ],
}

async function prepare(page: Page, catalog = stations) {
  await page.route('**/data/boundaries/BCFWA/named_watersheds_stream_order_8_50m.geojson.gz', (route) =>
    route.fulfill({ json: boundary }),
  )
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.route('https://nhgwatertemp.unbc.ca/data/stations.json', (route) => route.fulfill({ json: catalog }))
  await page.route('https://nhgwatertemp.unbc.ca/data/config.json', (route) =>
    route.fulfill({ json: { last_updated: '2025-07-16', daymet_last_year: 2023 } }),
  )
  await page.route('https://nhgwatertemp.unbc.ca/data/data/*.json', (route) => route.fulfill({ json: observations }))
  await page.goto('/dev/water-temperature')
  await expect(page.getByRole('heading', { name: 'Nechako water temperature' })).toBeVisible()
}

async function selectStation(page: Page, code: string) {
  await page.getByRole('button', { name: 'Browse stations', exact: true }).click()
  await page.getByRole('button', { name: `Select station ${code}`, exact: true }).click()
  await page.getByRole('button', { name: 'Close station browser', exact: true }).click()
  await expect(page.locator('body')).not.toHaveCSS('pointer-events', 'none')
}

async function expectYAxisClear(region: Locator, title: string) {
  const area = region.locator('.water-chart-area')
  const label = area.getByText(title, { exact: true })
  const ticks = area.locator('[data-axis-tick="left"]')
  await expect(label).toBeVisible()
  await expect(ticks.first()).toBeVisible()
  const bounds = (await area.boundingBox())!
  const box = (await label.boundingBox())!
  const tickLeft = await ticks.evaluateAll((nodes) =>
    Math.min(...nodes.map((node) => node.getBoundingClientRect().left)),
  )
  expect(box.y).toBeGreaterThanOrEqual(bounds.y - 1)
  expect(box.y + box.height).toBeLessThanOrEqual(bounds.y + bounds.height + 1)
  expect(box.x).toBeGreaterThanOrEqual(bounds.x - 1)
  expect(box.x + box.width).toBeLessThanOrEqual(tickLeft - 2)
}

async function dragZoom(page: Page, region: Locator) {
  const plot = region.getByTestId('xy-plot')
  await plot.scrollIntoViewIfNeeded()
  const box = await plot.boundingBox()
  expect(box).not.toBeNull()
  await page.mouse.move(box!.x + 70, box!.y + 25)
  await page.mouse.down()
  await page.mouse.move(box!.x + box!.width * 0.7, box!.y + box!.height * 0.65, { steps: 6 })
  await page.mouse.up()
}

async function inspectCurve(page: Page, curve: Locator, fraction: number) {
  await curve.scrollIntoViewIfNeeded()
  const point = await curve.evaluate((element, fraction) => {
    const path = element as SVGPathElement
    const at = path.getPointAtLength(path.getTotalLength() * fraction)
    const matrix = path.getScreenCTM()!
    return { x: matrix.a * at.x + matrix.c * at.y + matrix.e, y: matrix.b * at.x + matrix.d * at.y + matrix.f }
  }, fraction)
  await page.mouse.move(point.x, point.y)
}

test('map and station list share selection, with a four-station limit and stable colours', async ({ page }) => {
  const errors: string[] = []
  const requestedStyles = new Set<string>()
  page.on('request', (request) => {
    if (request.url().startsWith('https://basemaps.cartocdn.com/gl/')) requestedStyles.add(request.url())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    const browserGpuDiagnostic =
      message.text().startsWith('[.WebGL-') && message.text().includes('GPU stall due to ReadPixels')
    if (!browserGpuDiagnostic && (message.type() === 'error' || message.type() === 'warning'))
      errors.push(message.text())
  })
  await prepare(page)
  await expect(page.getByRole('region', { name: 'Station browser', exact: true })).toHaveCSS('overflow-y', 'visible')
  await expect(page.getByRole('button', { name: 'Map station A', exact: true }).locator('circle')).toHaveAttribute(
    'stroke',
    '#1b9e77',
  )
  await page.getByRole('button', { name: 'Map station A', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Map station A', exact: true }).locator('circle')).toHaveAttribute(
    'stroke',
    '#e41a1c',
  )
  await expect(page.getByRole('button', { name: 'Map station B', exact: true }).locator('circle')).toHaveAttribute(
    'stroke',
    '#1b9e77',
  )
  await expect(page.getByTestId('range-summary')).toContainText('90 water observations')
  await expect(page.getByRole('button', { name: 'Map station A', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await selectStation(page, 'B')
  await expect(page.getByTestId('range-summary')).toContainText('180 water observations')
  const stationToggle = page
    .getByTestId('selected-stations')
    .getByRole('button', { name: 'Show series A', exact: true })
  const markerAndText = await stationToggle.locator('span').evaluateAll((elements) =>
    elements.map((element) => {
      const box = element.getBoundingClientRect()
      return box.y + box.height / 2
    }),
  )
  expect(Math.max(...markerAndText) - Math.min(...markerAndText)).toBeLessThan(2)
  await expect(
    page.getByTestId('range-toolbar').getByRole('button', { name: 'Show series A', exact: true }),
  ).toHaveCount(0)
  const colour = await page.getByRole('button', { name: 'Map station B', exact: true }).getAttribute('style')
  await expect(page.getByRole('combobox', { name: 'Station basemap', exact: true })).toHaveCount(0)
  for (let themeChange = 0; themeChange < 2; themeChange++) {
    await page.getByRole('button', { name: 'Toggle theme', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Fit all stations', exact: true })).toBeEnabled()
    await expect(page.getByTestId('range-summary')).toContainText('180 water observations')
    await expect(page.getByRole('button', { name: 'Map station B', exact: true }).locator('circle')).toHaveAttribute(
      'stroke',
      '#377eb8',
    )
  }
  await expect
    .poll(() => [...requestedStyles].sort())
    .toEqual(
      [
        'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
        'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
      ].sort(),
    )
  await selectStation(page, 'C')
  await selectStation(page, 'D')
  await selectStation(page, 'E')
  await expect(page.getByText('Compare up to four stations.')).toBeVisible()
  await page.getByRole('button', { name: 'Remove A', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Map station B', exact: true })).toHaveAttribute('style', colour!)
  await selectStation(page, 'E')
  await expect(page.getByRole('button', { name: 'Map station E', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Clear', exact: true }).click()
  await expect(page.getByTestId('range-summary')).toContainText('0 water observations')
  expect(errors).toEqual([])
})

test('date range links charts and CSV, and aggregation and seasonality controls work', async ({ page }) => {
  await prepare(page)
  await selectStation(page, 'A')
  await selectStation(page, 'B')
  await expect(page.getByTestId('range-summary')).toContainText('180 water observations')
  await page.getByLabel('Plot range starts', { exact: true }).fill('2023-02-01')
  await page.getByLabel('Plot range ends', { exact: true }).fill('2023-02-28')
  await expect(page.getByTestId('range-summary')).toContainText('56 water observations')
  await expect(page.getByTestId('paired-count')).toContainText('56 paired days')
  await page.getByLabel('Minimum air temperature (°C)', { exact: true }).fill('100')
  await expect(page.getByTestId('paired-count')).toContainText('0 paired days')
  await expect(page.getByText('No paired air/water observations')).toBeVisible()
  await page.getByLabel('Minimum air temperature (°C)', { exact: true }).fill('-10')
  await page.getByRole('button', { name: 'Years', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Years', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download daily CSV', exact: true }).click()
  const result = await download
  expect(result.suggestedFilename()).toBe('unbc-water-temperature.csv')
  const stream = await result.createReadStream()
  const chunks: Buffer[] = []
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk))
  const csv = Buffer.concat(chunks).toString()
  expect(csv).toContain('2023-02-01')
  expect(csv).not.toContain('2023-01-01')
  expect(csv.split('\r\n')).toHaveLength(57)
  await page.getByRole('button', { name: 'Monthly', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Monthly', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Seasonal', exact: true }).click()
  await choose(page.getByRole('combobox', { name: 'Season starts', exact: true }), '11')
  await choose(page.getByRole('combobox', { name: 'Season ends', exact: true }), '2')
  await page.getByRole('button', { name: 'Daily', exact: true }).click()
  await page.getByRole('button', { name: 'Browse stations', exact: true }).click()
  await page.getByLabel('Search stations', { exact: true }).fill('River B')
  await expect(page.getByRole('button', { name: /^Select station / })).toHaveCount(1)
  await page.getByRole('button', { name: 'Reset filters', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Select station / })).toHaveCount(5)
  await page.getByRole('button', { name: 'Close station browser', exact: true }).click()
})

test('edge tooltips stay inside charts and years hover emphasizes one original year', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await prepare(page)
  const years = [2022, 2023].flatMap((year) =>
    Array.from({ length: 365 }, (_, day) => ({
      date: new Date(Date.UTC(year, 0, day + 1)).toISOString().slice(0, 10),
      temp_c: year === 2022 ? 5 : 14,
      airtemp_c: year === 2022 ? 10 : 20,
    })),
  )
  await page.route('https://nhgwatertemp.unbc.ca/data/data/A.json', (route) => route.fulfill({ json: years }))
  await selectStation(page, 'A')
  await expect(page.getByTestId('range-summary')).toContainText('730 water observations')
  const timeline = page.getByRole('region', { name: 'Water temperature over time', exact: true })
  await expect(timeline.locator('[data-axis-tick="left"]')).toHaveText(['0', '5', '10', '15'])
  await expectYAxisClear(timeline, 'Water °C')
  for (const fraction of [0.01, 0.99]) {
    await inspectCurve(page, timeline.locator('svg[role="img"] [data-graphkit="line"]').first(), fraction)
    const tooltip = timeline.locator('[role="tooltip"]')
    await expect(tooltip).toBeVisible()
    await expect(tooltip).toContainText('A')
    const card = await tooltip.boundingBox()
    const chart = await timeline.locator('[data-graphkit="timeline"]').first().boundingBox()
    expect(card!.x).toBeGreaterThanOrEqual(chart!.x - 1)
    expect(card!.x + card!.width).toBeLessThanOrEqual(chart!.x + chart!.width + 1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  }
  const season = page.getByRole('region', { name: 'Seasonality', exact: true })
  await expect(season.getByRole('button', { name: 'Mean & range', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await season.getByRole('button', { name: 'Years', exact: true }).click()
  const curves = season.locator('[data-graphkit="line"]')
  await expect(curves).toHaveCount(2)
  for (const index of [0, 1]) {
    await inspectCurve(page, curves.nth(index), index === 0 ? 0.02 : 0.98)
    await expect(season.getByRole('tooltip')).toContainText(`A · ${2022 + index}`)
    await expect(curves.nth(index)).toHaveAttribute('stroke-opacity', '1')
    await expect(curves.nth(index)).toHaveAttribute('stroke-width', '2.5')
    await expect(curves.nth(1 - index)).toHaveAttribute('stroke-opacity', '0.15')
    const card = await season.getByRole('tooltip').boundingBox()
    const chart = await season.getByTestId('xy-plot').boundingBox()
    expect(card!.x).toBeGreaterThanOrEqual(chart!.x - 1)
    expect(card!.x + card!.width).toBeLessThanOrEqual(chart!.x + chart!.width + 1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  }
  await page.mouse.move(0, 0)
  await expect(curves.first()).toHaveAttribute('stroke-opacity', '0.8')
  await expect(curves.last()).toHaveAttribute('stroke-opacity', '0.8')
  await expect(season.getByRole('tooltip')).toHaveCount(0)
})

test('failed observations retry, mobile controls fit, and selection survives resizing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await prepare(page)
  let attempts = 0
  await page.route('https://nhgwatertemp.unbc.ca/data/data/A.json', (route) => {
    attempts += 1
    return attempts === 1 ? route.fulfill({ status: 503 }) : route.fulfill({ json: observations })
  })
  await selectStation(page, 'A')
  await expect(page.getByRole('button', { name: 'Retry observations', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Retry observations', exact: true }).click()
  await expect(page.getByTestId('range-summary')).toContainText('90 water observations')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Fullscreen dashboard', exact: true }).click()
  await page.getByRole('button', { name: 'Fullscreen Air vs. water', exact: true }).click()
  const mobilePlot = await page.getByRole('region', { name: 'Air vs. water', exact: true }).boundingBox()
  expect(mobilePlot!.width).toBe(390)
  expect(mobilePlot!.height).toBe(844)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Exit fullscreen dashboard', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await expect(page.getByRole('button', { name: 'Map station A', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('range-summary')).toContainText('90 water observations')
})

test('dragging the navigator filters downstream plots and scatter zoom resets', async ({ page }) => {
  await prepare(page)
  await selectStation(page, 'A')
  await expect(page.getByTestId('range-summary')).toContainText('90 water observations')
  const handle = page.locator('[data-graphkit="navigator"] [role="slider"]').first()
  await handle.scrollIntoViewIfNeeded()
  const box = await handle.boundingBox()
  expect(box).not.toBeNull()
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await page.mouse.down()
  await page.mouse.move(box!.x + 120, box!.y + box!.height / 2, { steps: 8 })
  await page.mouse.up()
  await expect(page.getByTestId('range-summary')).not.toContainText('90 water observations')
  const count = Number((await page.getByTestId('range-summary').innerText()).split(' ')[0])
  expect(count).toBeGreaterThan(0)
  expect(count).toBeLessThan(90)
  await expect(page.getByTestId('paired-count')).toContainText(`${count} paired days`)
  const scatter = page.getByRole('region', { name: 'Air vs. water', exact: true })
  await dragZoom(page, scatter)
  await expect(scatter.getByRole('button', { name: 'Reset zoom', exact: true })).toBeEnabled()
  await scatter.getByRole('button', { name: 'Reset zoom', exact: true }).click()
  await expect(scatter.getByRole('button', { name: 'Reset zoom', exact: true })).toHaveCount(0)
})

test('reference dashboard shows simultaneous graphs, collapses stations, and keeps state through every fullscreen view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await prepare(page)
  await selectStation(page, 'A')
  await selectStation(page, 'B')
  await expect(page.getByTestId('range-summary')).toContainText('180 water observations')
  for (const title of ['Water temperature over time', 'Seasonality', 'Air vs. water']) {
    const region = page.getByRole('region', { name: title, exact: true })
    const box = await region.boundingBox()
    expect(box!.y).toBeGreaterThanOrEqual(0)
    expect(box!.y + box!.height).toBeLessThanOrEqual(721)
    await expect(region.locator('[data-graphkit="timeline"], [data-graphkit="xy"]')).toBeVisible()
    await expectYAxisClear(region, title === 'Seasonality' ? '°C' : 'Water °C')
    if (title !== 'Water temperature over time') {
      const plot = await region.getByTestId('xy-plot').boundingBox()
      expect(plot!.height).toBeGreaterThan(150)
      expect(plot!.height / box!.height).toBeGreaterThan(0.7)
      await expect(region.getByRole('button', { name: 'Zoom in', exact: true })).toHaveCount(0)
      await expect(region.getByRole('button', { name: 'Reset zoom', exact: true })).toHaveCount(0)
    }
    await region.getByRole('button', { name: `Fullscreen ${title}`, exact: true }).click()
    await expect(region).toHaveAttribute('data-fullscreen', 'true')
    const full = await region.boundingBox()
    expect(full!.width).toBeGreaterThanOrEqual(1279)
    expect(full!.height).toBeGreaterThanOrEqual(719)
    if (title === 'Seasonality') {
      await region.getByRole('button', { name: 'Years', exact: true }).click()
      await dragZoom(page, region)
      await expect(region.getByRole('button', { name: 'Reset zoom', exact: true })).toBeEnabled()
      await region.getByRole('button', { name: 'Reset zoom', exact: true }).click()
    }
    if (title === 'Air vs. water') await dragZoom(page, region)
    await region.getByRole('button', { name: `Exit fullscreen ${title}`, exact: true }).click()
    await expect(region).not.toHaveAttribute('data-fullscreen', 'true')
  }
  await expect(page.getByRole('button', { name: 'Years', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(
    page.getByRole('region', { name: 'Air vs. water', exact: true }).getByRole('button', { name: 'Reset zoom' }),
  ).toBeEnabled()
  await page.getByRole('button', { name: 'Show series A', exact: true }).click()
  await expect(page.getByTestId('range-summary')).toContainText('90 water observations')
  await expect(page.getByRole('button', { name: 'Map station A', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Show series A', exact: true }).click()
  await expect(page.getByTestId('range-summary')).toContainText('180 water observations')
  await page.getByRole('button', { name: 'Hide stations', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Station browser', exact: true })).toBeHidden()
  await page.getByRole('button', { name: 'Fullscreen dashboard', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Exit fullscreen dashboard', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Fullscreen Seasonality', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Fullscreen Seasonality', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Exit fullscreen dashboard', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Exit fullscreen dashboard', exact: true }).click()
  await page.getByRole('button', { name: 'Show stations', exact: true }).click()
  await page.getByRole('button', { name: '1m', exact: true }).click()
  await expect(page.getByLabel('Plot range starts', { exact: true })).toHaveValue('2023-02-28')
  await page.getByRole('button', { name: 'All dates', exact: true }).click()
  const stationPane = page.getByRole('region', { name: 'Station browser', exact: true })
  const paneSize = await stationPane.evaluate((element) => ({
    client: element.clientHeight,
    scroll: element.scrollHeight,
  }))
  expect(paneSize.scroll).toBeLessThanOrEqual(paneSize.client + 1)
  await page.getByRole('button', { name: 'Fullscreen dashboard', exact: true }).click()
  await page.getByRole('button', { name: 'Browse stations', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Find stations', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Find stations', exact: true })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Exit fullscreen dashboard', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Browse stations', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Fullscreen Station map', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Station map', exact: true })).toHaveAttribute(
    'data-fullscreen',
    'true',
  )
  const mapBox = await page.getByRole('region', { name: 'Station map', exact: true }).boundingBox()
  expect(mapBox!.height).toBeGreaterThanOrEqual(719)
  expect(mapBox!.width).toBeGreaterThanOrEqual(1279)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('region', { name: 'Station map', exact: true })).not.toHaveAttribute(
    'data-fullscreen',
    'true',
  )
  await expect(page.getByTestId('range-summary')).toContainText('180 water observations')
  await page.setViewportSize({ width: 1024, height: 720 })
  await selectStation(page, 'C')
  await selectStation(page, 'D')
  const controlCenters = await page
    .getByRole('group', { name: 'Page controls', exact: true })
    .locator('input,button,a[aria-label="Dev library"]')
    .evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect()
        return box.y + box.height / 2
      }),
    )
  expect(Math.max(...controlCenters) - Math.min(...controlCenters)).toBeLessThan(2)
  await expect(page.getByLabel('Plot range starts', { exact: true })).toHaveCSS('width', '134px')
  await expect(page.getByLabel('Plot range ends', { exact: true })).toHaveCSS('width', '134px')
  await page.getByRole('button', { name: 'Hide stations', exact: true }).click()
  const collapsedCenters = await page
    .getByRole('group', { name: 'Page controls', exact: true })
    .locator('input,button,a[aria-label="Dev library"]')
    .evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect()
        return box.y + box.height / 2
      }),
    )
  expect(Math.max(...collapsedCenters) - Math.min(...collapsedCenters)).toBeLessThan(2)
  await page.getByRole('button', { name: 'Show stations', exact: true }).click()
  for (const title of ['Water temperature over time', 'Seasonality', 'Air vs. water']) {
    const region = page.getByRole('region', { name: title, exact: true })
    const heading = await region.getByRole('heading', { name: title, exact: true }).boundingBox()
    const action = await region.getByRole('button', { name: `Fullscreen ${title}`, exact: true }).boundingBox()
    expect(Math.abs(heading!.y + heading!.height / 2 - action!.y - action!.height / 2)).toBeLessThan(2)
  }
  const finalPane = await stationPane.evaluate((element) => ({
    client: element.clientHeight,
    scroll: element.scrollHeight,
  }))
  expect(finalPane.scroll).toBeLessThanOrEqual(finalPane.client + 1)
  const scatter = page.getByRole('region', { name: 'Air vs. water', exact: true })
  await expect(scatter.getByText('Air temperature (°C)', { exact: true })).toHaveCSS('font-size', '11px')
  await expect(scatter.getByText('Water °C', { exact: true })).toHaveCSS('font-size', '11px')
})

test('scatter renders raw observations on canvas with precise point tooltips and keyboard zoom', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await prepare(page)
  await selectStation(page, 'A')
  const scatter = page.getByRole('region', { name: 'Air vs. water', exact: true })
  const canvas = scatter.getByTestId('scatter-points')
  await expect(canvas).toBeVisible()
  await expect(scatter.locator('[data-graphkit="scatter-canvas"]')).toHaveCount(1)
  await expect
    .poll(() =>
      canvas.evaluate((element: HTMLCanvasElement) => {
        const pixels = element.getContext('2d')!.getImageData(0, 0, element.width, element.height).data
        let colored = 0
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) colored++
        return colored
      }),
    )
    .toBeGreaterThan(100)
  const bounds = await canvas.boundingBox()
  // Jan 11: air=10, water=10; independent axes span [0,24] and [0,19].
  await page.mouse.move(bounds!.x + (bounds!.width * 10) / 24, bounds!.y + (bounds!.height * 9) / 19)
  await expect(scatter.getByRole('tooltip')).toContainText('A · 2023-01-11')
  await expect(scatter.getByRole('tooltip')).toContainText('Air 10.0 °C · Water 10.0 °C')
  await scatter.getByTestId('xy-plot').press('+')
  await expect(scatter.getByRole('button', { name: 'Reset zoom', exact: true })).toBeVisible()
  await scatter.getByTestId('xy-plot').press('Home')
  await expect(scatter.getByRole('button', { name: 'Reset zoom', exact: true })).toHaveCount(0)
  await page.getByLabel('Minimum air temperature (°C)', { exact: true }).fill('12')
  await expect(scatter.getByRole('tooltip')).toHaveCount(0)
  await expect(page.getByTestId('paired-count')).toContainText('42 paired days')

  const season = page.getByRole('region', { name: 'Seasonality', exact: true })
  const seasonPlot = await season.getByTestId('xy-plot').boundingBox()
  const x = seasonPlot!.x + 45 + ((seasonPlot!.width - 57) * 10) / 365
  const y = seasonPlot!.y + 8 + ((seasonPlot!.height - 42) * 9) / 19
  await page.mouse.move(x, y)
  await expect(season.getByRole('tooltip')).toContainText('A mean')
  await expect(season.getByRole('tooltip')).toContainText('Range 10.0–10.0 °C')
  await page.getByRole('button', { name: 'Years', exact: true }).click()
  await page.mouse.move(x + 30, y)
  await page.mouse.move(x, y)
  await expect(season.getByRole('tooltip')).toContainText('A · 2023')
  await expect(season.getByRole('tooltip')).toContainText('2023-01-11')
})

test('aggregate markers, period tooltips and all chart download formats retain the rendered observations', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await prepare(page)
  await selectStation(page, 'A')
  const timeline = page.getByRole('region', { name: 'Water temperature over time', exact: true })
  await page.getByRole('button', { name: 'Monthly', exact: true }).click()
  const markers = timeline.locator('svg[role="img"] [data-graphkit="sample"]')
  await expect(markers).toHaveCount(3)
  await expect(markers.first()).toHaveAttribute('fill', '#e41a1c')
  // The first marker is centred on the clipping boundary. Hover the visible half.
  const radius = Number(await markers.first().getAttribute('r'))
  await markers.first().hover({ position: { x: radius + 1, y: radius } })
  await expect(timeline.locator('[role="tooltip"]')).toContainText('January 2023')
  await expect(timeline.locator('[role="tooltip"]')).toContainText('A')
  await expectYAxisClear(timeline, 'Monthly mean °C')
  await page.getByRole('button', { name: 'Seasonal', exact: true }).click()
  await choose(page.getByRole('combobox', { name: 'Season starts', exact: true }), '1')
  await choose(page.getByRole('combobox', { name: 'Season ends', exact: true }), '3')
  await expect(markers).toHaveCount(1) // A single seasonal mean must remain visible.
  await markers.first().hover()
  await expect(timeline.locator('[role="tooltip"]')).toContainText('Jan 2023 – Mar 2023')
  await page.getByRole('button', { name: 'Daily', exact: true }).click()
  await expect(markers).toHaveCount(0)

  for (const title of ['Water temperature over time', 'Seasonality', 'Air vs. water']) {
    const region = page.getByRole('region', { name: title, exact: true })
    if (title === 'Seasonality') {
      await region.getByRole('button', { name: `Fullscreen ${title}`, exact: true }).click()
      await dragZoom(page, region)
    }
    // The three dots open a popover beside the button, not a modal over the page.
    const options = region.getByRole('button', { name: `${title} options`, exact: true })
    await options.click()
    const dialog = page.getByRole('dialog', { name: `${title} options`, exact: true })
    await expect(dialog).toBeVisible()
    await expect(dialog).not.toHaveAttribute('aria-modal', 'true')
    const [button, menu] = [(await options.boundingBox())!, (await dialog.boundingBox())!]
    expect(menu.width).toBeLessThan(320)
    expect(Math.abs(menu.x + menu.width - (button.x + button.width))).toBeLessThan(12)
    await expect(dialog).toContainText(title === 'Air vs. water' ? 'has no per-reading air source label' : 'Drag')
    for (const format of title === 'Air vs. water' ? ['SVG', 'PNG', 'PDF', 'JPEG'] : ['SVG', 'PNG', 'PDF']) {
      const download = page.waitForEvent('download')
      await dialog.getByRole('button', { name: `Download ${format}`, exact: true }).click()
      const file = await download
      expect(file.suggestedFilename()).toMatch(new RegExp(`\\.${format.toLowerCase()}$`))
      const stream = await file.createReadStream()
      const chunks: Buffer[] = []
      for await (const chunk of stream!) chunks.push(Buffer.from(chunk))
      const bytes = Buffer.concat(chunks)
      expect(bytes.length).toBeGreaterThan(1000)
      if (format === 'SVG') {
        const svg = bytes.toString()
        expect(svg).toContain(title)
        expect(svg).toContain('A: River A')
        expect(svg).toContain(title === 'Seasonality' ? '>°C<' : '>Water °C<')
        expect(svg).not.toContain('Reset zoom')
        if (title === 'Air vs. water') expect(svg).toContain('data:image/png;base64,')
      } else if (format === 'PDF') {
        expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
        // Drawn as vectors with real text; only the scatter's canvas stays a picture.
        expect(bytes.toString()).toContain('/BaseFont /Helvetica')
        if (title === 'Air vs. water') expect(bytes.toString()).toContain('/Subtype /Image')
        else expect(bytes.toString()).not.toContain('/Subtype /Image')
      } else if (format === 'PNG') {
        expect(bytes.subarray(1, 4).toString()).toBe('PNG')
        const redPixels = await page.evaluate(async (data) => {
          const image = new Image()
          image.src = `data:image/png;base64,${data}`
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = image.width
          canvas.height = image.height
          const context = canvas.getContext('2d')!
          context.drawImage(image, 0, 0)
          const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
          let red = 0
          // Ignore the export heading/legend: verify the actual lines/canvas points were captured.
          for (let index = canvas.width * 130 * 4; index < pixels.length; index += 4)
            if (pixels[index] > 150 && pixels[index + 1] < 110 && pixels[index + 2] < 110) red++
          return red
        }, bytes.toString('base64'))
        expect(redPixels, `${title} PNG must contain visible station observations`).toBeGreaterThan(20)
      } else expect(bytes.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]))
      // A finished action closes the menu.
      await expect(dialog).toHaveCount(0)
      await options.click()
    }
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    if (title === 'Seasonality') {
      await expect(region).toHaveAttribute('data-fullscreen', 'true')
      await expect(region.getByRole('button', { name: 'Reset zoom' })).toBeVisible()
      await page.keyboard.press('Escape')
    }
  }
})

test('chart loading remains visible when the station pane is collapsed', async ({ page }) => {
  await prepare(page)
  let finish!: () => void
  const pending = new Promise<void>((resolve) => {
    finish = resolve
  })
  await page.route('https://nhgwatertemp.unbc.ca/data/data/A.json', async (route) => {
    await pending
    await route.fulfill({ json: observations })
  })
  await selectStation(page, 'A')
  await page.getByRole('button', { name: 'Hide stations', exact: true }).click()
  for (const name of ['Water temperature over time', 'Seasonality', 'Air vs. water'])
    await expect(page.getByRole('region', { name, exact: true })).toHaveAttribute('aria-busy', 'true')
  finish()
  await expect(page.getByTestId('range-summary')).toContainText('90 water observations')
  for (const name of ['Water temperature over time', 'Seasonality', 'Air vs. water'])
    await expect(page.getByRole('region', { name, exact: true })).not.toHaveAttribute('aria-busy', 'true')
})

test('weather tab keeps source flags, requests only selected months, and exports the selection', async ({ page }) => {
  const sample =
    'TIMESTAMP,UTC Offset,AirT_C_Avg,AirT_C_Avg_Flag,Data_ID\n' +
    'TS,UTC,Deg C,nan,nan\n' +
    '2025-05-01 00:00:00,-07:00,0,P,source-a\n' +
    '2025-05-01 00:15:00,-07:00,1.5,"C, DC",source-a\n' +
    '2025-05-01 00:30:00,-07:00,NAN,M,source-a\n'
  const path = '/data/weather/02FW005/2025-05.csv.gz'
  await page.route('https://nhgwatertemp.unbc.ca/data/weather/stations.json', (route) =>
    route.fulfill({
      json: [
        {
          id: '02FW005',
          name: 'Cheslatta Lake',
          latitude: 54,
          longitude: -125,
          records: 3,
          start: '2025-05-01',
          end: '2025-05-01',
          offsets: ['-07:00'],
          months: [
            { month: '2025-04', url: '/data/weather/02FW005/2025-04.csv.gz' },
            { month: '2025-05', url: path },
          ],
          fields: ['TIMESTAMP', 'UTC Offset', 'AirT_C_Avg', 'AirT_C_Avg_Flag', 'Data_ID'],
          units: { AirT_C_Avg: 'Deg C' },
          files: [{ name: 'original.csv', url: '/data/weather/original.csv' }],
          metadataUrl: '/data/weather/02FW005/MetadataLog.xlsx',
        },
        {
          id: '02FW007',
          name: 'François Lake',
          latitude: 54,
          longitude: -124.5,
          metadataUrl: '/data/weather/02FW007/MetadataLog.xlsx',
        },
      ],
    }),
  )
  const months: string[] = []
  await page.route('https://nhgwatertemp.unbc.ca/data/weather/**/*.csv.gz', (route) => {
    months.push(new URL(route.request().url()).pathname)
    return route.fulfill({ contentType: 'application/gzip', body: gzipSync(sample) })
  })
  await prepare(page)
  expect(months).toEqual([])
  await page.getByRole('tab', { name: 'Weather stations' }).click()
  await expect(page).toHaveURL(/view=weather/)
  await expect(page.getByRole('table', { name: 'Weather observations' })).toContainText('2025-05-01 00:00:00 -07:00')
  expect([...new Set(months)]).toEqual([path])
  await choose(page.getByRole('combobox', { name: 'Quality codes' }), 'flagged')
  const table = page.getByRole('table', { name: 'Weather observations' })
  await expect(table).toContainText('C, DC')
  await expect(table).toContainText('Missing')
  await expect(table).not.toContainText('00:00:00')
  // Beside the chart only the station's name shows; the rest is one hover away.
  const about = page.getByRole('button', { name: 'About Cheslatta Lake', exact: true })
  const tip = page.getByRole('tooltip')
  await expect(page.getByText('Dependency caution', { exact: true })).toHaveCount(0)
  await about.hover()
  for (const text of ['02FW005', '2025-05-01 to 2025-05-01', '2 of 3 readings', 'Dependency caution'])
    await expect(tip).toContainText(text)
  await page.mouse.move(0, 0)
  await expect(tip).toHaveCount(0)
  // Downloads live in the pane's three-dots menu, not beside the chart.
  await expect(page.getByRole('button', { name: 'Download selection' })).toHaveCount(0)
  const options = page.getByRole('button', { name: 'Weather observations options', exact: true })
  const menu = page.getByRole('dialog', { name: 'Weather observations options', exact: true })
  await options.click()
  await expect(menu.getByRole('button', { name: 'Original CSV', exact: true })).toBeVisible()
  const download = page.waitForEvent('download')
  await menu.getByRole('button', { name: 'Download selection' }).click()
  const csv = await (await download).createReadStream()
  const content: Buffer[] = []
  for await (const chunk of csv!) content.push(Buffer.from(chunk))
  expect(Buffer.concat(content).toString()).toContain('TS,UTC,Deg C,nan,nan')
  expect(Buffer.concat(content).toString()).not.toContain('00:00:00')
  await expect(menu).toBeHidden()
  await openFigure(graphs(page).first(), 'Time series figure')
  await page.getByRole('button', { name: 'Edit report figure' }).click()
  const editor = page.locator('.gk-editor').first()
  await expect(editor.getByLabel('Horizontal axis')).toHaveValue('Date (UTC-07:00)')
  const file = page.waitForEvent('download')
  await editor.getByRole('button', { name: 'Chart JSON' }).click()
  const copy = JSON.parse(await readFile(await (await file).path(), 'utf8')).source
  expect(copy.panels[0].series[0].points.map((p: { y: number | null }) => p.y)).toEqual([null, 1.5, null])
  expect(copy.ticks[0].label).toBe('2025-05-01 00:00')
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)
  await page.getByText('François Lake', { exact: true }).click()
  const detail = page.getByRole('region', { name: 'Weather observations' })
  await expect(detail.getByText('Awaiting processed data')).toBeVisible()
  await options.click()
  await expect(menu.getByRole('button', { name: 'Download selection' })).toHaveCount(0)
  await page.evaluate(() => {
    window.open = (url) => {
      document.body.dataset.opened = String(url)
      return null
    }
  })
  await menu.getByRole('button', { name: 'Station metadata', exact: true }).click()
  await expect(page.locator('body')).toHaveAttribute('data-opened', /02FW007/)
  expect([...new Set(months)]).toEqual([path])
})

test('water and weather stations share one map: its view, marker style and legend stay across tabs', async ({
  page,
}) => {
  await page.route('https://nhgwatertemp.unbc.ca/data/weather/stations.json', (route) =>
    route.fulfill({
      json: [
        {
          id: '02FW007',
          name: 'François Lake',
          latitude: 54.1,
          longitude: -124.5,
          metadataUrl: '/data/weather/02FW007/MetadataLog.xlsx',
        },
        {
          id: '02FW008',
          name: 'Isle Pierre',
          latitude: 54.2,
          longitude: -124.2,
          metadataUrl: '/data/weather/02FW008/MetadataLog.xlsx',
        },
      ],
    }),
  )
  await prepare(page)
  const map = page.getByRole('region', { name: 'Station map', exact: true })
  const canvas = map.locator('canvas.maplibregl-canvas')
  const marker = (name: string) => page.getByRole('button', { name, exact: true })
  const ring = (name: string) => marker(name).locator('circle')
  const legend = map.getByRole('group', { name: 'Map legend', exact: true })

  await marker('Map station A').click()
  await expect(ring('Map station A')).toHaveAttribute('stroke', '#e41a1c')
  // A view of the user's own, and a mark only this map instance carries.
  await map.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await canvas.evaluate((element) => element.setAttribute('data-kept', 'yes'))
  const box = await map.boundingBox()
  await expect(legend).toBeVisible()

  await page.getByRole('tab', { name: 'Weather stations' }).click()
  await expect(ring('Map weather station François Lake')).toHaveAttribute('stroke', '#e41a1c')
  await expect(ring('Map weather station Isle Pierre')).toHaveAttribute('stroke', '#64748b')
  await expect(ring('Map weather station Isle Pierre')).toHaveAttribute('fill-opacity', '0.25')
  await expect(marker('Map station A')).toHaveCount(0)
  await expect(page.locator('canvas.maplibregl-canvas')).toHaveCount(1)
  await expect(canvas).toHaveAttribute('data-kept', 'yes')
  await expect(legend).toBeVisible()
  expect(await map.boundingBox()).toEqual(box)

  await page.getByRole('tab', { name: 'Streamflow' }).click()
  await expect(map).toBeHidden()
  await page.getByRole('tab', { name: 'Water stations' }).click()
  await expect(canvas).toHaveAttribute('data-kept', 'yes')
  await expect(marker('Map station A')).toHaveAttribute('aria-pressed', 'true')
  await expect(marker('Map weather station Isle Pierre')).toHaveCount(0)
})

test('streamflow compares date-aligned historical readings and switches gauges', async ({ page }) => {
  const gaugeRequests: string[] = []
  await page.route('https://api.weather.gc.ca/collections/hydrometric-daily-mean/items?*', (route) => {
    const params = new URL(route.request().url()).searchParams
    const gauge = params.get('STATION_NUMBER') ?? ''
    gaugeRequests.push(gauge)
    expect(params.get('datetime')).toBe('2024-06-01/2024-09-30')
    return route.fulfill({
      json: {
        features: [
          {
            properties: {
              STATION_NUMBER: gauge,
              DATE: '2024-06-01',
              DISCHARGE: 52,
              DISCHARGE_SYMBOL_EN: 'Ice Conditions',
            },
          },
          {
            properties: {
              STATION_NUMBER: gauge,
              DATE: '2024-06-02',
              DISCHARGE: 54,
              DISCHARGE_SYMBOL_EN: null,
            },
          },
        ],
      },
    })
  })
  await prepare(page, [
    ...stations,
    {
      ...stations[0],
      station_id: '01FW013',
      station_code: '01FW013',
      filename: '01FW013.json',
      waterbody_name: 'Nechako River off Dellwood Road',
      station_description: 'Nechako River off Dellwood Road',
    },
  ])
  await page.route('https://nhgwatertemp.unbc.ca/data/data/01FW013.json', (route) =>
    route.fulfill({ json: [{ date: '2024-06-02', temp_c: 12.5 }] }),
  )
  await page.getByRole('tab', { name: 'Streamflow' }).click()
  await expect(page.getByRole('img', { name: 'Daily discharge at Vanderhoof' })).toBeVisible()
  await expect(
    page.getByRole('img', { name: 'Daily water temperature at Nechako River off Dellwood Road' }),
  ).toBeVisible()
  await expect(page.getByText('1 paired date in the applied range.')).toBeVisible()
  await choose(page.getByRole('combobox', { name: 'Streamflow gauge' }), '08JC002')
  await expect(page.getByRole('img', { name: 'Daily discharge at Isle Pierre' })).toBeVisible()
  expect([...new Set(gaugeRequests)]).toEqual(['08JC001', '08JC002'])
})
