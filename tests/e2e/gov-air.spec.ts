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
  }
})

async function open(page: Page, path = '/dev/gov/air') {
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
          : []
    return route.fulfill({ contentType: 'text/html', body: notices + JSON.stringify(rows) })
  })
  await page.route('**/data/bc/*caaqs*', (route) =>
    route.fulfill({ json: { type: 'FeatureCollection', features: [] } }),
  )
  await page.goto(path)
  await expect(page.getByRole('button', { name: 'Refresh readings' })).toBeEnabled()
}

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
})
