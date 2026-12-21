import { expect, test, type Page } from '@playwright/test'
import { choose } from './styled-select'

test.use({ serviceWorkers: 'block' })

// The CSV parser's answer as it really comes: PHP notices before the JSON rows.
const notices = '<br />\n<b>Deprecated</b>:  str_getcsv(): the $escape parameter must be provided<br />\n'
const station = (id: string, name: string, lon: number, values: Record<string, string>) => ({
  SERIAL_CODE: '1',
  EMS_ID: id,
  STATION_NAME: name,
  CITY: name.split(' ')[0],
  STATION_OWNER: 'ENV',
  LATITUDE: '53.9',
  LONGITUDE: String(lon),
  STATUS: 'ON',
  PM25_UNIT: 'ug/m3',
  NO2_UNIT: 'ppb',
  DATE: 'Friday 18 December 2026 1PM (PCT)',
  DATE_PST: '2026-12-18 12:00',
  URL: 'https://envistaweb.env.gov.bc.ca/StationReportFast.aspx?ST_ID=1',
  PM25: '',
  PM25_24: '',
  NO2: '',
  ...values,
})
const stations = [
  station('E100001', 'Smoky Ridge', -122.8, { PM25: '62', PM25_24: '31' }),
  station('E100002', 'Clear Lake', -123.4, { PM25: '3', PM25_24: '4', NO2: '0' }),
  station('E100003', 'Gas Works', -124, { NO2: '12' }),
]
const area = (name: string, value: string, chars: string[]) => ({
  AQHI_AREA: name,
  LATITUDE: '53.9',
  LONGITUDE: '-122.7',
  VALUE: value,
  VALUE_CHAR: String(Math.round(Number(value))),
  DATE_PST: '2026-12-18 12:00',
  DATE: 'Friday 18 December 2026 1PM (PCT)',
  URL: `https://www.env.gov.bc.ca/epd/bcairquality/data/aqhi.html?id=AQHI-${name.toUpperCase().replace(/ /g, '_')}`,
  AQHICURRENT_Text1: 'Moderate Risk',
  AQHICURRENT_Text2: 'Consider reducing strenuous activities.',
  AQHICURRENT_Text3: 'No need to modify your usual outdoor activities.',
  AQHIPLUS_Text: '',
  ...Object.fromEntries(
    ['FIRST', 'SECOND', 'THIRD', 'FOURTH'].flatMap((key, i) => [
      [`${key}_FORECAST`, chars[i] === '10+' ? '11' : chars[i]],
      [`${key}_FORECAST_CHAR`, chars[i]],
      [`${key}_FORECAST_LABEL`, ['Today', 'Tonight', 'Tomorrow', 'Tomorrow Night'][i]],
    ]),
  ),
})
const areas = [area('Prince George', '4.4', ['5', '4', '10+', '3']), area('Smithers', '1.8', ['2', '2', '2', '2'])]
const history = Array.from({ length: 48 }, (_, i) => {
  const time = new Date(Date.UTC(2026, 11, 18, 20) - i * 3_600_000 - 8 * 3_600_000)
  return {
    DATE_PST: time.toISOString().slice(0, 16).replace('T', ' '),
    STATION: 'Smoky Ridge',
    EMS_ID: 'E100001',
    PM25: i === 5 ? '' : String(10 + i),
    PM25_24: String(20 + i / 2),
    TEMP: String(-10 - i / 2),
    HUMIDITY: String(50 + i),
  }
})

const areaHistory = Array.from({ length: 30 * 24 }, (_, i) => ({
  DATE_PST: new Date(Date.UTC(2026, 11, 18, 12) - i * 3_600_000).toISOString().slice(0, 16).replace('T', ' '),
  AQHI_AREA: 'Smithers',
  AQHI: i === 5 ? '' : String(1 + (i % 3)),
}))

async function stubFeeds(page: Page) {
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.route('https://csv-parser.api.gov.bc.ca/**', (route) => {
    const source = new URL(route.request().url()).searchParams.get('source') ?? ''
    const rows = source.endsWith('bc_air_monitoring_stations.csv')
      ? stations
      : source.endsWith('AQHIWebMap.csv')
        ? areas
        : source.endsWith('/E100001.csv')
          ? history
          : source.endsWith('/E100003.csv')
            ? history.map(({ DATE_PST, TEMP }) => ({ DATE_PST, TEMP, EMS_ID: 'E100003', STATION: 'Gas Works' }))
            : source.endsWith('/AQHI-SMITHERS.csv')
              ? areaHistory
              : []
    return route.fulfill({ contentType: 'text/html', body: notices + JSON.stringify(rows) })
  })
  await page.route('**/data/bc/*caaqs*', (route) =>
    route.fulfill({ json: { type: 'FeatureCollection', features: [] } }),
  )
}

async function open(page: Page, path = '/dev/gov/air') {
  await stubFeeds(page)
  await page.goto(path)
  await expect(page.getByRole('button', { name: 'Refresh readings' })).toBeEnabled()
}

test('the catalog keeps all views and their sources accessible on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 })
  await page.goto('/dev/gov/')
  const catalog = page.getByRole('main')
  await expect(catalog.getByRole('link', { name: 'Air-quality dashboard' })).toBeInViewport()
  await expect(catalog.locator('li a[href^="/dev/gov/air"]')).toHaveCount(18)
  await expect(catalog.getByRole('button', { name: /^Sources for / })).toHaveCount(18)
  expect(await catalog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  const source = catalog.getByRole('button', { name: 'Sources for PM2.5 (24 h)' })
  await source.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('link', { name: /Original view/ })).toHaveAttribute('href', /map_pm25-24hr.html$/)
  await expect(dialog.getByText('PM25_24', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Copy proposed stream config' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(source).toBeFocused()
  await expect(catalog.getByRole('link', { name: 'PM2.5 (24 h)' })).toHaveAttribute(
    'href',
    '/dev/gov/air?view=pm25-24hr',
  )
})

test('the catalog opens the AQHI table and the table follows a change of feed', async ({ page }) => {
  await stubFeeds(page)
  await page.goto('/dev/gov/')
  await page.getByRole('link', { name: 'AQHI summary table' }).click()
  const table = page.locator('[data-panel="data-table-panel"]')
  await expect(table).toContainText('Prince George')
  await table.getByText('Prince George', { exact: true }).click()
  await expect(page).toHaveURL(/row=AQHI-PRINCE_GEORGE/)
  await expect(page.getByRole('heading', { name: 'Prince George' })).toBeVisible()
  await choose(page.locator('[aria-label="Map"][data-select-trigger]').first(), { label: 'PM2.5' })
  await expect(table).toContainText('Smoky Ridge')
  await expect(page).toHaveURL(/table=stations/)
  await expect(page).not.toHaveURL(/row=|id=AQHI-/)
  await table.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(table).toBeHidden()
  await expect(page).not.toHaveURL(/table=/)
})

test('a phone opens a history link at the graph with readable forecast periods', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 })
  await stubFeeds(page)
  await page.goto('/dev/gov/')
  await page.getByRole('link', { name: 'AQHI history graph' }).click()
  await expect(page.getByRole('img', { name: 'Hourly AQHI' })).toBeInViewport({ ratio: 0.95 })
  const strip = page.getByRole('radiogroup', { name: /Smithers/ })
  for (const period of ['Tomorrow', 'Tomorrow Night']) {
    const label = strip.getByText(period, { exact: true })
    await expect(label).toBeInViewport()
    expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
})

test('the hourly AQHI plot scales during a pane drag and lays out once released', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, '/dev/gov/air?id=AQHI-SMITHERS')
  const chart = page.getByRole('img', { name: 'Hourly AQHI' })
  await expect(page.getByText('1 hour missing (hatched)')).toBeVisible()
  const plot = chart
  await expect(plot.locator('[data-graphkit="missing"]')).toHaveCount(1)
  await expect(plot.locator('[data-graphkit="bar"]').first()).toBeVisible()
  await expect(plot).toBeVisible()
  const original = Number(await plot.getAttribute('width'))
  const grip = page.getByRole('separator', { name: 'Resize map and details' })
  const box = (await grip.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 140, y, { steps: 6 })
  // The visible chart follows the grip, while the measured SVG keeps its layout width.
  await expect.poll(async () => (await plot.boundingBox())!.width).toBeGreaterThan(original + 125)
  await expect(plot).toHaveAttribute('width', String(original))
  await page.mouse.up()
  const finalWidth = await chart.evaluate((el) => Math.floor(el.getBoundingClientRect().width))
  await expect(plot).toHaveAttribute('width', String(finalWidth))
  await grip.press('ArrowRight')
  await expect(plot).toHaveAttribute('width', String(finalWidth - 16))
})

test('the toolbar keeps its square buttons and wraps every forecast period on phones', async ({ page }) => {
  await open(page)
  const fullscreen = page.getByRole('button', { name: 'Fullscreen dashboard' })
  const periods = page.getByRole('group', { name: 'AQHI period' })
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(fullscreen).toHaveCSS('width', '32px')
    await expect(fullscreen).toHaveCSS('height', '32px')
    await expect(periods.getByRole('button')).toHaveCount(5)
    await expect.poll(() => periods.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(width)
    expect(await periods.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
  await periods.getByRole('button', { name: 'Max Tomorrow Night' }).click()
  await expect(page).toHaveURL(/period=3/)
})

test('the AQHI map lists areas by value and follows the forecast period', async ({ page }) => {
  await open(page)
  const list = page.getByRole('list', { name: 'Air quality readings' })
  await expect(list.getByText('Prince George')).toBeVisible()
  await expect(page.getByLabel('AQHI classes').getByRole('button', { name: '4: 1' })).toBeVisible()
  await page.getByRole('button', { name: 'Max Tomorrow', exact: true }).click()
  await expect(page.getByLabel('AQHI classes').getByRole('button', { name: '10+: 1' })).toBeVisible()
  await expect(page).toHaveURL(/period=2/)
})

test('a pollutant view classes stations, keeps no-data apart and filters by class', async ({ page }) => {
  await open(page, '/dev/gov/air?view=pm25-24hr')
  await expect(page.getByText('Over objective')).toBeVisible()
  const classes = page.getByLabel('PM2.5 (24 h) classes')
  await expect(classes.getByRole('button', { name: 'No data: 1' })).toBeVisible()
  await classes.getByRole('button', { name: /^25\+ µg\/m³: 1/ }).click()
  const list = page.getByRole('list', { name: 'Air quality readings' })
  await expect(list.getByText('Smoky Ridge')).toBeVisible()
  await expect(list.getByText('Clear Lake')).toBeHidden()
  await choose(page.locator('[aria-label="Map"][data-select-trigger]').first(), { label: 'NO₂' })
  await expect(list.getByText('Clear Lake')).toBeVisible()
  // Zero is a reading, not missing.
  await expect(page.getByLabel('NO₂ classes').getByRole('button', { name: 'No data: 1' })).toBeVisible()
})

test('a station shows its readings and a history with the objective line', async ({ page }) => {
  await open(page, '/dev/gov/air?view=pm25-24hr&id=E100001')
  await expect(page.getByRole('heading', { name: 'Smoky Ridge' })).toBeVisible()
  await expect(page.getByText('over objective', { exact: true })).toBeVisible()
  await expect(page.getByRole('img', { name: /Hourly PM2.5 \(24 h\)/ })).toBeVisible()
  await expect(page.getByText(/PM2.5 \(24 h\) objective 25/)).toBeVisible()
  const section = page.getByRole('region', { name: 'Station history' })
  await expect(section.locator('[data-graphkit="line"]').first()).toBeVisible()
  await section.getByRole('button', { name: 'Report figure' }).click()
  await page.getByRole('button', { name: 'Edit report figure' }).click()
  const editor = page.locator('.gk-editor').first()
  await editor.getByText('Panel 1', { exact: false }).click()
  await expect(editor.getByLabel('Reference value')).toHaveValue('25')
})

test('a station without PM2.5 history identifies the actual measurement it displays', async ({ page }) => {
  await open(page, '/dev/gov/air?view=pm25-24hr&id=E100003')
  const section = page.getByRole('region', { name: 'Station history' })
  await expect(section).toContainText('PM2.5 (24 h) is unavailable in this station’s history. Showing Temperature.')
  await expect(section.getByRole('img', { name: /Hourly Temperature/ })).toBeVisible()
  await expect(section.locator('[data-graphkit="reference"]')).toHaveCount(0)
})

test('air history keeps each unit and objective on its own scale and links the time range', async ({ page }) => {
  await open(page, '/dev/gov/air?view=pm25-24hr&id=E100001')
  const section = page.getByRole('region', { name: 'Station history' })
  await section.getByRole('button', { name: 'Show series Temperature', exact: true }).click()
  const timelines = section.locator('[data-graphkit="timeline"]')
  await expect(timelines).toHaveCount(1)
  await expect(timelines.locator('[data-graphkit="right-axis"]')).toContainText('°C')
  await expect(timelines.locator('[data-graphkit="reference"]')).toContainText('objective 25')
  const start = section.getByRole('slider', { name: 'Range start' })
  await start.press('ArrowRight')
  await expect(start).toHaveAttribute('aria-valuenow', '1')
  await section.getByRole('button', { name: 'Show series Humidity', exact: true }).click()
  await expect(timelines).toHaveCount(3)
  await start.last().press('ArrowRight')
  for (let i = 0; i < 3; i++) await expect(start.nth(i)).toHaveAttribute('aria-valuenow', '2')
  await expect(timelines.nth(0).locator('[data-graphkit="reference"]')).toContainText('objective 25')
  await expect(timelines.nth(1).locator('[data-graphkit="reference"]')).toHaveCount(0)
  await section.getByRole('button', { name: 'Report figure' }).click()
  await page.getByRole('button', { name: 'Edit report figure' }).click()
  await expect(page.locator('.gk-editor').first()).toContainText('Panel 3')
})

test('TRS opens on B.C. and the province button restores the view and region', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const boundary = page.waitForResponse((response) => /bc-overview[^/]*\.geojson$/.test(response.url()))
  await open(page, '/dev/gov/air?view=trs')
  expect((await boundary).ok()).toBe(true)
  const label = page.getByRole('region', { name: 'Air quality map' }).getByText('British Columbia', { exact: true })
  await expect(label).toBeInViewport()
  const camera = page.getByTestId('map-status-camera')
  const initialZoom = await camera.innerText()
  await page.getByRole('button', { name: 'Layers', exact: true }).click()
  await page.getByRole('button', { name: 'Hide B.C. boundary' }).click()
  await expect(label).toBeHidden()
  await page.getByRole('button', { name: 'Show B.C. boundary' }).click()
  await page.keyboard.press('Escape')
  await expect(label).toBeInViewport()

  const region = page.locator('[aria-label="Region"][data-select-trigger]').first()
  await choose(region, { label: 'Northeast' })
  await expect(page).toHaveURL(/region=northeast/)
  await expect(label).toBeHidden()
  await expect(camera).not.toHaveText(initialZoom)
  await page.getByRole('button', { name: 'Show the whole province' }).click()
  await expect(page).not.toHaveURL(/region=/)
  await expect(page).toHaveURL(/view=trs/)
  await expect(region).toHaveText('Province')
  await expect(camera).toHaveText(initialZoom)
  await expect(label).toBeInViewport()
})

test('the B.C. overview follows a pane resize until the user zooms', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, '/dev/gov/air?view=trs')
  const camera = page.getByTestId('map-status-camera')
  await expect(camera).toHaveText(/^z \d+\.\d$/)
  const original = await camera.innerText()
  await page.setViewportSize({ width: 1100, height: 900 })
  await expect(camera).not.toHaveText(original)
  const fitted = await camera.innerText()
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click()
  const zoomed = `z ${(Number(fitted.slice(2)) + 1).toFixed(1)}`
  await expect(camera).toHaveText(zoomed)
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(camera).toHaveText(zoomed)
  await page.getByRole('button', { name: 'Reset', exact: true }).first().click()
  await expect(camera).toHaveText(original)
})

test('the folded and expanded legend clear the interactive scale and coordinates', async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 864 })
  await open(page, '/dev/gov/air?view=pm25')
  const legend = page.getByLabel('PM2.5 legend', { exact: true })
  const scale = page.getByRole('button', { name: /^Map scale, / })
  const coordinates = page.locator('.pgmaps-map-status-ctrl')
  await expect(scale).toBeVisible()
  await expect(coordinates).toBeVisible()
  for (const action of ['Show classes', 'Hide classes']) {
    const toggle = legend.getByRole('button', { name: action })
    await expect(toggle).toBeVisible()
    const card = (await legend.boundingBox())!
    const bar = (await scale.boundingBox())!
    expect(card.y + card.height).toBeLessThan(bar.y)
    expect(bar.y + bar.height).toBeLessThan((await coordinates.boundingBox())!.y)
    await scale.click()
    await expect(page.getByRole('menuitemradio', { name: 'Nautical' })).toBeVisible()
    await page.keyboard.press('Escape')
    await toggle.click()
  }
})

test('the layers add CAAQS air zones and an hourly PM2.5 forecast', async ({ page }) => {
  const capabilities = `<WMS_Capabilities><Capability><Layer><Layer><Name>RAQDPS.SFC_PM2.5</Name>
    <Dimension name="time" units="ISO8601" default="2026-12-18T21:00:00Z">2026-12-18T20:00:00Z/2026-12-18T23:00:00Z/PT1H</Dimension>
    </Layer></Layer></Capability></WMS_Capabilities>`
  const tiles: string[] = []
  await page.route('https://geo.weather.gc.ca/**', (route) => {
    const url = new URL(route.request().url())
    if (url.searchParams.get('request') === 'GetCapabilities')
      return route.fulfill({ contentType: 'text/xml', body: capabilities })
    tiles.push(url.searchParams.get('TIME') ?? '')
    return route.fulfill({ status: 204 })
  })
  await open(page, '/dev/gov/air?view=pm25')
  // Registered after `open`, so it wins over its empty CAAQS answer.
  await page.route('**/data/bc/caaqs-2022-2024-air-zones.geojson', (route) =>
    route.fulfill({
      json: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { id: 'central-interior', name: 'Central Interior', pm25_source_color: '#A50026' },
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [-124, 53],
                  [-122, 53],
                  [-122, 55],
                  [-124, 55],
                  [-124, 53],
                ],
              ],
            },
          },
        ],
      },
    }),
  )
  await page.getByRole('button', { name: 'Layers' }).click()
  const zones = page.waitForResponse('**/data/bc/caaqs-2022-2024-air-zones.geojson')
  await page.getByRole('button', { name: /^Show CAAQS air zones/ }).click()
  await zones
  await page.getByRole('button', { name: /^Show PM2.5 forecast/ }).click()
  await page.keyboard.press('Escape')
  const forecast = page.getByRole('group', { name: 'Smoke forecast hour' })
  await expect(forecast).toBeVisible()
  await forecast.getByRole('button', { name: 'Next frame' }).click()
  await expect.poll(() => tiles.some((time) => time.startsWith('2026-12-18T2'))).toBe(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Show classes' }).click()
  const legend = (await page.getByLabel('PM2.5 legend', { exact: true }).boundingBox())!
  const smoke = (await page.getByLabel('Smoke forecast', { exact: true }).boundingBox())!
  const scale = (await page.locator('[data-map-scale]').boundingBox())!
  expect(legend.y + legend.height).toBeLessThan(smoke.y)
  expect(smoke.y + smoke.height).toBeLessThan(scale.y)
  const objective = page.getByLabel('PM2.5 legend', { exact: true }).getByText(/Objective 25/)
  await objective.scrollIntoViewIfNeeded()
  await expect(objective).toBeInViewport()
  await expect(page.getByRole('button', { name: 'Hide classes' })).toBeInViewport()
  await expect(forecast.getByRole('button', { name: 'Next frame' })).toBeInViewport()
})
