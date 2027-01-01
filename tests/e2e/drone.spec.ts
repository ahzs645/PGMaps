import { choose } from './styled-select'
import { expect, test } from '@playwright/test'
import { encode } from 'fast-png'

test.use({ serviceWorkers: 'block' })
test.setTimeout(90_000)

const tile = Buffer.from(
  encode({ width: 256, height: 256, channels: 3, data: new Uint8Array(256 * 256 * 3).fill(150) }),
)
const pin = {
  latitude: 53.917,
  longitude: -122.75,
  hourly: {
    time: [1767225600, 1767229200],
    wind_speed_10m: [3, 4],
    wind_direction_10m: [270, 180],
    wind_gusts_10m: [7, 8],
    temperature_2m: [0, -1],
    wind_speed_80m: [12, 9],
    wind_direction_80m: [270, 0],
    cloud_cover: [20, 10],
    relative_humidity_2m: [61, 63],
    uv_index: [4.5, 4.6],
    weather_code: [2, 1],
    precipitation: [null, 0.3],
    pressure_msl: [1013, 1016],
    visibility: [4500, 5000],
  },
}

test('the dev card opens a working basemap selector, pin forecast, radar history and local zone checks', async ({
  page,
}) => {
  const tiles = new Set<string>()
  let requests = 0
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('https://**/*', async (route) => {
    const { hostname, pathname } = new URL(route.request().url())
    if (hostname === 'api.open-meteo.com') {
      requests++
      return requests === 1
        ? route.fulfill({ json: [pin, { ...pin, longitude: -122.55 }] })
        : route.fulfill({ status: 503 })
    }
    if (hostname === 'services.swpc.noaa.gov')
      return route.fulfill({ json: [{ time_tag: '2026-01-01T00:00:00', kp: 4.33, observed: 'predicted' }] })
    if (hostname === 'services6.arcgis.com')
      return route.fulfill({
        json: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [-122.75, 54.01] },
              properties: { FIRE_NUMBER: 'Test ID', FIRE_STATUS: 'Under Control' },
            },
          ],
        },
      })
    if (hostname === 'ourairports.com')
      return route.fulfill({
        contentType: 'text/csv',
        body: 'type,ident,name,latitude_deg,longitude_deg\nmedium_airport,ABC,Test Field,53.9,-122.65',
      })
    if (hostname === 'api.rainviewer.com')
      return route.fulfill({
        json: {
          radar: {
            past: [
              { path: '/v2/radar/older', time: 1767225000 },
              { path: '/v2/radar/latest', time: 1767225600 },
            ],
          },
        },
      })
    if (hostname === 'services.arcgisonline.com' || hostname === 'tilecache.rainviewer.com') {
      const parts = pathname.split('/')
      tiles.add(hostname === 'tilecache.rainviewer.com' ? parts[3] : parts[parts.indexOf('MapServer') - 1])
      return route.fulfill({ contentType: 'image/png', body: tile })
    }
    return route.abort()
  })
  await page.goto('/dev')
  await page.getByRole('link', { name: 'Open Drone forecast' }).click()
  await expect(page).toHaveURL(/\/dev\/drone$/)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const forecast = page.getByRole('slider', { name: 'Forecast time' })
  const checkTiles = async (name: string) => expect.poll(() => tiles.has(name)).toBe(true)
  await checkTiles('World_Street_Map')
  const readout = page.getByText('Wind · 3.0 m/s', { exact: true })
  await expect(readout).toBeVisible()
  const tableBottom = await button('Open table').evaluate((el) => el.getBoundingClientRect().bottom)
  expect(await readout.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThan(tableBottom)
  const tab = (name: string) => page.getByRole('tab', { name, exact: true }).click()
  await expect(page.getByText('Partly cloudy', { exact: true })).toBeVisible()
  await expect(page.getByText('4.33', { exact: true })).toBeVisible()
  await tab('Aircraft')
  await choose(page.getByRole('combobox', { name: 'Aircraft model' }), { value: 'dji-mini-4-pro' })
  await expect(page.getByText('25.5 min', { exact: true }).first()).toBeVisible()
  await tab('Wind')
  await page.getByRole('button', { name: / · 80 m · 43.2 km/ }).click()
  await expect(page.getByText('Wind · 12.0 m/s', { exact: true })).toBeVisible()
  await tab('Forecast')
  await expect(page.getByRole('tabpanel').getByText(/Outside limits · wind at 80 m/)).toBeVisible()
  await button('10 m').click()
  await tab('Checks')
  await expect(page.getByText('Selected hour · 2026-01-01 00:00 UTC')).toBeVisible()
  await expect(page.getByRole('link', { name: 'NOTAM map' })).toHaveAttribute(
    'href',
    'https://spaces.navcanada.ca/workspace/notam',
  )
  const check = page.getByRole('checkbox').first()
  await check.check()
  await tab('Zones')
  await expect(page.getByText('PRINCE GEORGE CZ', { exact: true })).toBeVisible()
  await button('Hide Classed airspace').click()
  await expect(page.getByText('PRINCE GEORGE CZ', { exact: true })).toBeVisible()
  await button('Show BC Wildfire Service incidents').click()
  await expect(page.getByText(/Closest reported point · Test ID/)).toBeVisible()
  await choose(page.getByRole('combobox', { name: 'Sites source' }), { value: 'bc' })
  await expect(page.getByText('CYXS', { exact: true })).toBeVisible()
  await choose(page.getByRole('combobox', { name: 'Sites source' }), { value: 'community' })
  await expect(page.getByText('ABC', { exact: true })).toBeVisible()
  await button('Hide Airports & water bases').click()
  await expect(page.getByText('ABC', { exact: true })).toHaveCount(0)
  await tab('Forecast')
  await button('Satellite').click()
  await checkTiles('World_Imagery')
  expect(tiles.has('World_Boundaries_and_Places')).toBe(false)
  await button('Hybrid').click()
  await checkTiles('World_Boundaries_and_Places')
  await button('Terrain').click()
  await checkTiles('World_Topo_Map')
  await forecast.press('ArrowRight')
  await expect(page.getByText('Wind · 4.0 m/s', { exact: true })).toBeVisible()
  await tab('Checks')
  await expect(check).not.toBeChecked()
  await tab('Forecast')
  for (const [name, value] of [
    ['Temperature', '-1.0 °C'],
    ['Precipitation', '0.3 mm'],
    ['Pressure', '1016 hPa'],
  ]) {
    await button(name).click()
    await expect(page.getByText(name + ' · ' + value, { exact: true })).toBeVisible()
  }
  await button('Past radar').click()
  await checkTiles('latest')
  await page.getByRole('slider', { name: 'Radar time' }).press('ArrowLeft')
  await checkTiles('older')
  await button('Wind').click()
  await expect(forecast).toHaveAttribute('aria-valuenow', '1')
  expect(requests).toBe(1)
  await tab('Zones')
  const polygon = (name: string, x: number) => ({
    type: 'Feature',
    properties: { name, category: name },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [x, 53],
          [x + 1, 53],
          [x + 1, 54],
          [x, 54],
          [x, 53],
        ],
      ],
    },
  })
  await page.getByLabel('Zone GeoJSON').setInputFiles({
    name: 'zones.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from(
      JSON.stringify({ type: 'FeatureCollection', features: [polygon('Local', -123), polygon('Other', -121)] }),
    ),
  })
  await choose(page.getByRole('combobox', { name: 'Visible category' }), { value: 'Other' })
  await expect(page.getByText('Pin inside 1 imported zone')).toBeVisible()
  await button('Remove').click()
  await expect(page.getByText('Pin inside 1 imported zone')).toHaveCount(0)
  await tab('Forecast')
  await button('Place on map').click()
  await page.locator('canvas.maplibregl-canvas').click({ position: { x: 290, y: 267 } })
  await expect(page.getByText('Forecast unavailable.', { exact: false })).toBeVisible()
  await expect(forecast).toHaveCount(0)
  await expect(page.getByText('Wind · 4.0 m/s', { exact: true })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('on a small screen, changing the day and hour updates the pin and the UTC briefing', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 790 })
  const first = Date.UTC(2026, 0, 1, 8) / 1000
  const hours = Array.from({ length: 120 }, (_, i) => first + 3600 * i)
  await page.route('https://**/*', async (route) => {
    const { hostname } = new URL(route.request().url())
    if (hostname === 'api.open-meteo.com')
      return route.fulfill({ json: [{ ...pin, hourly: { time: hours, wind_speed_10m: hours.map((_, i) => i / 10) } }] })
    if (hostname === 'services.arcgisonline.com') return route.fulfill({ contentType: 'image/png', body: tile })
    return route.abort()
  })
  await page.goto('/dev/drone')
  await expect(page.getByRole('slider', { name: 'Forecast time' })).toBeVisible()
  await page.getByRole('button', { name: 'Show panel' }).click()
  const handle = page.getByRole('separator', { name: 'Drag to resize sheet' })
  await expect(handle).toHaveAttribute('aria-valuenow', '1')
  await handle.press('End')
  await expect(handle).toHaveAttribute('aria-valuenow', '2')
  await page.getByRole('button', { name: 'Fri 2', exact: true }).click()
  await choose(page.getByRole('combobox', { name: 'Forecast hour · Pacific' }), { value: '8' })
  await expect(page.getByText('Wind · 3.2 m/s', { exact: true })).toBeAttached()
  await page.getByRole('tab', { name: 'Checks' }).click()
  await expect(page.getByText('Selected hour · 2026-01-02 16:00 UTC')).toBeVisible()
  const scroll = page.locator('[data-map-sidebar-scroll]').first()
  expect(await scroll.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})
