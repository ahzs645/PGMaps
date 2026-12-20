import { expect, test, type Page } from '@playwright/test'
import { choose } from './styled-select'

test.use({ serviceWorkers: 'block' })
const stream = {
  type: 'Feature',
  geometry: {
    type: 'LineString',
    coordinates: [
      [-122.45, 52.505, 510],
      [-122.432, 52.505, 522],
    ],
  },
  properties: {
    linear_feature_id: 42,
    gnis_name: 'Example Creek',
    stream_order: 3,
    gradient: 0.01,
    upstream_area_ha: 210,
    length_metre: 1200,
    blue_line_key: 3,
    downstream_route_measure: 0,
  },
}
const station = {
  Station_ID: '08TEST',
  Station_Name: 'Test station',
  LONGITUDE: -122.46,
  LATITUDE: 52.51,
  Updated_at: 1600000000000,
  Current_Reading_: 'Q= 0 (m3/s)',
  Return_Period: '=NO RTP',
}
async function open(page: Page, path = '/dev/cambio') {
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [{ id: 'paper', type: 'background' }] } }),
  )
  await page.route('**/StationInformation/FeatureServer/0/query*', (route) =>
    route.fulfill({ json: { features: [{ attributes: station }] } }),
  )
  await page.route('**/fwa/collections/**', (route) =>
    route.fulfill({ json: { type: 'FeatureCollection', features: [stream] } }),
  )
  await page.route('**/fwa/functions/**', (route) =>
    route.fulfill({
      json: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { area_ha: 202 },
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [-122.45, 52.505],
                  [-122.44, 52.51],
                  [-122.44, 52.5],
                  [-122.45, 52.505],
                ],
              ],
            },
          },
        ],
      },
    }),
  )
  await page.goto(path)
}
async function selectStream(page: Page) {
  await expect(page.getByText(/^1 segment/)).toBeVisible()
  const map = page.locator('canvas.maplibregl-canvas')
  await expect(async () => {
    await map.click()
    await expect(page.getByText('Upstream catchment')).toBeVisible({ timeout: 1500 })
  }).toPass({ timeout: 15000 })
}
test('inspect a reach, change order, browse a stale gauge and switch to local data', async ({ page }) => {
  test.setTimeout(75000)
  await open(page)
  await selectStream(page)
  const lookup = page.waitForRequest('**/fwa/functions/**')
  await page.getByText('Find upstream boundary').click()
  expect(new URL((await lookup).url()).searchParams.get('downstream_route_measure')).toBe('0.01')
  await expect(page.getByText(/Outlet boundary 2.02/)).toBeVisible()
  await page.getByText('Hide upstream boundary').click()
  await expect(page.getByText('Save boundary')).toHaveCount(0)
  await page.getByLabel('Minimum order 4', { exact: true }).click()
  await expect(page.getByText('Upstream catchment')).toBeHidden()
  await expect(page.getByText(/^0 segments/)).toBeVisible()
  await page.getByText('Browse data').click()
  await page.getByLabel('Search by name or ID').fill('08TEST')
  await page.getByText('Test station', { exact: true }).first().click()
  await expect(page.getByText('Water level')).toBeVisible()
  await expect(page.getByText(/No recent update/)).toBeVisible()
  await page.getByText('Layers', { exact: true }).first().click()
  const file = page.getByLabel('Open local GeoJSON')
  await file.setInputFiles({
    name: 'region.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from(
      JSON.stringify({ type: 'FeatureCollection', features: [{ ...stream, properties: { id: 'local', order: 7 } }] }),
    ),
  })
  await expect(page.getByText('Return to B.C. feeds')).toBeVisible()
  await expect(page.getByText('Test station', { exact: true })).toHaveCount(0)
  const save = page.waitForEvent('download')
  await page.getByText('Save GeoJSON').click()
  const filePath = await (await save).path()
  const { readFile } = await import('node:fs/promises')
  const result = JSON.parse(await readFile(filePath, 'utf8'))
  expect(result.features).toHaveLength(1)
  expect(result.features[0].properties.id).toBe('local')
  expect(result.features[0].geometry).toEqual(stream.geometry)
})

test('old analysis links open the map and an empty outlet has no hide or retry action', async ({ page }) => {
  test.setTimeout(60000)
  await open(page, '/dev/cambio/?analysis=1')
  await expect(page.getByText(/^1 segment/)).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Watershed analysis' })).toHaveCount(0)
  await page.route('**/fwa/functions/**', (route) =>
    route.fulfill({ json: { type: 'FeatureCollection', features: [] } }),
  )
  await selectStream(page)
  await page.getByText('Find upstream boundary').click()
  await expect(page.getByText(/returned no boundary/)).toBeVisible()
  await expect(page.getByText(/Hide upstream boundary|Save boundary|Try again|Retry$/)).toHaveCount(0)
  await expect(page.getByText('Upstream catchment')).toBeVisible()
})

test('a service failure can retry and only a successful boundary can be hidden', async ({ page }) => {
  test.setTimeout(60000)
  await open(page)
  await page.route('**/fwa/functions/**', (route) => route.fulfill({ status: 500, body: 'Unable to read data' }), {
    times: 1,
  })
  await selectStream(page)
  await page.getByText('Find upstream boundary').click()
  await expect(page.getByText('Try again')).toBeVisible()
  await expect(page.getByText(/Hide upstream boundary|Save boundary/)).toHaveCount(0)
  await page.getByText('Try again').click()
  await expect(page.getByText('Hide upstream boundary')).toBeVisible()
  await expect(page.getByText('Save boundary')).toBeVisible()
})

test('zoom in reuses complete streams, a failed wider window retains them, off and regional zoom pause them', async ({
  page,
}) => {
  test.setTimeout(60000)
  await open(page)
  await expect(page.getByText(/^1 segment/)).toBeVisible()
  let attempts = 0
  await page.route('**/fwa/collections/**', (route) => {
    attempts++
    return route.abort()
  })
  await page.locator('canvas.maplibregl-canvas').dblclick()
  await expect(page.getByText('z 12.9', { exact: true })).toBeVisible()
  expect(attempts).toBe(0)
  const zoomOut = page.getByRole('button', { name: 'Zoom out', exact: true })
  await zoomOut.click()
  await expect(page.getByText('z 11.9', { exact: true })).toBeVisible()
  await zoomOut.click()
  await expect(page.getByText(/Showing the last area loaded/)).toBeVisible()
  await expect(page.getByText(/^1 segment/)).toBeVisible()
  await page.getByLabel('Hide Stream network').click()
  await expect(page.getByText(/Showing the last area loaded/)).toBeHidden()
  await page.getByLabel('Show Stream network').click()
  await expect(page.getByText(/Stream service unavailable/)).toBeVisible()
  await choose(page.getByLabel('Jump to area'), { value: '6' })
  await expect(page.getByText(/Zoom in to level 8/)).toBeVisible()
  await page.unroute('**/fwa/collections/**')
  await page.route('**/fwa/collections/**', (route) =>
    route.fulfill({ json: { type: 'FeatureCollection', features: [stream] } }),
  )
  await choose(page.getByLabel('Jump to area'), { value: '0' })
  await expect(page.getByText(/^1 segment/)).toBeVisible()
})

test('explore a watershed, compare the Hope record, run two flows and reload the study', async ({ page }) => {
  test.setTimeout(75000)
  await open(page)
  await page.getByRole('button', { name: 'Watershed analysis' }).click()
  const panel = page.getByRole('dialog', { name: 'Watershed analysis' })
  await expect(panel.getByText('Willow Valley · synthetic').first()).toBeVisible()
  await panel.getByRole('button', { name: 'Accumulation' }).click()
  const grid = panel.getByLabel('Choose watershed outlet on the drainage grid')
  await grid.press('ArrowRight')
  await expect(panel.getByText('95 / 62')).toBeVisible()
  await grid.click()
  await panel.getByRole('button', { name: 'Peak flows' }).click()
  await choose(panel.getByLabel('Annual peak record'), { value: 'hope' })
  await expect(panel.getByText(/68 annual maxima/)).toBeVisible()
  await expect(panel.getByText(/Frequency only/)).toBeVisible()
  await panel.getByRole('button', { name: 'Depth', exact: true }).click()
  await expect(panel.getByRole('definition').filter({ hasText: '78.58 m³/s' })).toBeVisible()
  await choose(panel.getByRole('combobox', { name: 'Return period' }), { value: '50' })
  await expect(panel.getByRole('definition').filter({ hasText: '102.31 m³/s' })).toBeVisible()
  await panel.getByRole('button', { name: 'Assets', exact: true }).click()
  await choose(panel.getByLabel('Inspect asset'), { value: 'Pump house' })
  await expect(panel.getByText('Peak terrain depth')).toBeVisible()
  const saved = page.waitForEvent('download')
  await panel.getByText('Save study').click()
  const study = await (await saved).path()
  await panel.getByText('Reset example').click()
  await panel.getByRole('button', { name: 'Depth', exact: true }).click()
  await expect(panel.getByRole('definition').filter({ hasText: '78.58 m³/s' })).toBeVisible()
  await panel.getByLabel('Open study file').setInputFiles(study)
  await expect(panel.getByRole('button', { name: 'Drainage', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await panel.getByRole('button', { name: 'Depth', exact: true }).click()
  await expect(panel.getByRole('definition').filter({ hasText: '102.31 m³/s' })).toBeVisible()
})
