import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'

/**
 * The floodplain page's credits. On a phone MapLibre opened its compact attribution on load, and
 * the four licences at length covered a sixth of the map above the bottom sheet: the application's
 * `Map` now keeps it folded behind the ⓘ on a narrow map, and the map credits short names while the
 * sidebar names each licence in full. The catalogue is the Nechako item as served on 20 December
 * 2026; its COGs are not read (the tiles fail, the source and its credit are still on the map).
 */
test.use({ serviceWorkers: 'block' })

const necr = JSON.parse(
  readFileSync(new URL('../../src/lib/floodplain/fixtures/necr_item.json', import.meta.url), 'utf8'),
)
const SHORT_CREDIT = 'stac-floodplains-bc (CC BY 4.0) · IO LULC (CC BY 4.0) · MRDEM-30 (OGL-Canada) · FWA (OGL-BC)'
const BASEMAP_CREDIT = '© OpenStreetMap contributors © CARTO'

async function open(page: Page) {
  // A basemap with a credit of its own, as CARTO's styles carry, so the box holds both.
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: {
          base: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: BASEMAP_CREDIT },
        },
        layers: [{ id: 'base', type: 'fill', source: 'base' }],
      },
    }),
  )
  await page.route('https://images.a11s.one/**', (route) =>
    route.fulfill({ json: { type: 'FeatureCollection', features: [necr] } }),
  )
  await page.route('https://stac-floodplains-bc.s3.us-west-2.amazonaws.com/**', (route) =>
    route.fulfill({ status: 404, body: 'Not found' }),
  )
  await page.goto('/dev/floodplains')
  const attribution = page.locator('.maplibregl-ctrl-attrib')
  await expect(attribution.locator('.maplibregl-ctrl-attrib-inner')).toContainText(SHORT_CREDIT, { timeout: 60_000 })
  await expect(attribution.locator('.maplibregl-ctrl-attrib-inner')).toContainText(BASEMAP_CREDIT)
  return attribution
}

/** The attribution box's share of the map's area. */
async function attributionShare(page: Page) {
  return page.evaluate(() => {
    const box = document.querySelector('.maplibregl-ctrl-attrib')!.getBoundingClientRect()
    const map = document.querySelector('.maplibregl-map')!.getBoundingClientRect()
    return { height: box.height, share: (box.width * box.height) / (map.width * map.height) }
  })
}

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('the credits start folded behind the ⓘ and open on a tap', async ({ page }) => {
    const attribution = await open(page)
    // MapLibre opens the box again as each credited source arrives; give it the chance.
    await page.waitForTimeout(1500)
    const folded = await attributionShare(page)
    expect(folded.height).toBeLessThanOrEqual(30)
    expect(folded.share).toBeLessThan(0.005)
    await expect(attribution.locator('.maplibregl-ctrl-attrib-inner')).toBeHidden()

    await attribution.locator('.maplibregl-ctrl-attrib-button').tap()
    await expect(attribution.locator('.maplibregl-ctrl-attrib-inner')).toBeVisible()
    await expect(attribution.locator('.maplibregl-ctrl-attrib-inner')).toContainText(SHORT_CREDIT)
    // Opened by the person, it stays open.
    await page.waitForTimeout(500)
    await expect(attribution.locator('.maplibregl-ctrl-attrib-inner')).toBeVisible()
    expect((await attributionShare(page)).share).toBeLessThan(0.08)
  })
})

test('on a desktop the credits keep MapLibre’s look and the sidebar names every licence in full', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const attribution = await open(page)
  await page.waitForTimeout(1500)
  // A wide map keeps the credits open until the first drag, on one line.
  await expect(attribution.locator('.maplibregl-ctrl-attrib-inner')).toBeVisible()
  expect((await attributionShare(page)).height).toBeLessThanOrEqual(30)

  const sources = page.getByTestId('floodplain-sources')
  for (const licence of [
    'Creative Commons Attribution 4.0',
    'Open Government Licence – Canada',
    'Open Government Licence – British Columbia',
    'Open Database License',
  ])
    await expect(sources.getByRole('link', { name: licence }).first()).toBeVisible()
  for (const source of ['stac-floodplains-bc', 'IO LULC', 'MRDEM-30', 'Freshwater Atlas', 'bcfishpass'])
    await expect(sources).toContainText(source)
  await expect(sources).toContainText('(modified)')
})
