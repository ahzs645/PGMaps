import { expect, test, type Page } from '@playwright/test'

test.use({ serviceWorkers: 'block' })

function shape(id: number, x: number, properties: Record<string, unknown>, span = 0.005) {
  return {
    type: 'Feature',
    id,
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [x, 54],
          [x + span, 54],
          [x + span, 54 + span],
          [x, 54 + span],
          [x, 54],
        ],
      ],
    },
    properties: { OBJECTID: id, ...properties },
  }
}

const common = {
  DIVI_SHORT_CODE: 'TPG',
  FIELD_TEAM: 'North',
  GEOGRAPHIC_LOCATION: 'River',
  LICENCE_ID: 'TA001',
  AUCTION_FISCAL: 2027,
  AUCTION_QUARTER: 'Q4',
  LICN_CATEGORY_ID: 'A',
  SPECIES_COMPOSITION: 'S75, PL25',
  AUCTION_DATE: Date.UTC(2027, 0, 3),
}
const layers: Record<string, unknown[]> = {
  31: [
    shape(1, -123, { ...common, BLOCK_ID: 'One', BLOCK_VOLUME: 100 }),
    shape(2, -122.9, { ...common, BLOCK_ID: 'Two', BLOCK_VOLUME: 300 }),
    shape(3, -126, {
      ...common,
      DIVI_SHORT_CODE: 'TBA',
      LICENCE_ID: 'TA002',
      BLOCK_ID: 'Three',
      AUCTION_QUARTER: 'Q1',
      AUCTION_FISCAL: 2028,
      LICN_CATEGORY_ID: null,
      BLOCK_VOLUME: 200,
    }),
  ],
  15: [
    shape(
      4,
      -123.1,
      { BUSINESS_AREA_DIVISION_CODE: 'TPG', BCTS_NAME: 'Prince George Timber Sales Business Area' },
      0.5,
    ),
    shape(5, -126.1, { BUSINESS_AREA_DIVISION_CODE: 'TBA', BCTS_NAME: 'Babine Timber Sales Business Area' }, 0.5),
  ],
  24: [
    shape(6, -123.01, { BUSINESS_AREA_DIVISION_CODE: 'TPG', OPERATING_AREA_NAME: 'Creek', FIELD_TEAM: 'North' }, 0.02),
    shape(7, -126.1, { BUSINESS_AREA_DIVISION_CODE: 'TBA', OPERATING_AREA_NAME: 'Lake' }, 0.5),
  ],
}

async function open(page: Page, fail = false) {
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.route('https://maps.gov.bc.ca/**', (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-2)!
    if (fail && id === '24') return route.fulfill({ status: 503, body: 'Unavailable' })
    return route.fulfill({ json: { type: 'FeatureCollection', features: layers[id] } })
  })
  await page.goto('/dev/forestry/bcts-sales')
  await expect(page.getByRole('button', { name: 'Refresh sales data' })).toBeEnabled()
  await expect(page.getByText('TA002 / Three', { exact: true })).toBeVisible()
  await expect(page.getByText('TA001 / One', { exact: true })).toBeVisible()
}

test('chart selection filters the map and export while preserving comparison bars', async ({ page }) => {
  await open(page)
  const chart = page.getByRole('region', { name: 'Count', exact: true })
  const q4 = chart.getByRole('button', { name: /FY 2027 Q4 · 1 licences/ })
  await q4.click()
  await expect(page.getByText('TA002 / Three')).toHaveCount(0)
  await expect(chart.getByRole('button', { name: /FY 2028 Q1/ })).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'CSV', exact: true }).click()
  const csv = await (await download).createReadStream()
  const chunks = []
  for await (const chunk of csv) chunks.push(chunk)
  expect(Buffer.concat(chunks).toString().split('\r\n')).toHaveLength(3)
  await chart.getByRole('button', { name: 'Blocks', exact: true }).click()
  await expect(chart.getByRole('button', { name: /FY 2027 Q4 · 2 blocks/ })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: /FY 2027 Q4 · 400 m³/ }).click()
  await expect(page.getByText('TA002 / Three')).toBeVisible()
  await page.getByRole('button', { name: 'Unspecified' }).click()
  await expect(page.getByText('TA001 / One')).toHaveCount(0)
  await page.getByRole('button', { name: 'Reset', exact: true }).click()
  await expect(page.getByText('TA001 / One')).toBeVisible()
})

test('business areas scope operating areas, zoom filters by extent and a polygon opens its details', async ({
  page,
}) => {
  await open(page)
  await page.getByRole('button', { name: /Business area .*All offices/ }).click()
  await page.getByRole('textbox', { name: /Search Business area/ }).fill('Prince')
  await page.getByRole('button', { name: /Prince George · TPG/ }).click()
  await expect(page.getByText('TA002 / Three')).toHaveCount(0)
  await page.getByRole('button', { name: 'Operating area, All areas' }).click()
  await expect(page.getByRole('button', { name: /Lake/ })).toHaveCount(0)
  await page.getByRole('button', { name: /Creek/ }).click()
  const list = page.getByRole('list', { name: 'Filtered sale blocks' })
  await expect(list.getByText('TA001 / Two')).toHaveCount(0)
  await list.getByText('TA001 / One').click()
  const card = page.getByRole('region', { name: 'Block details' })
  await expect(page.locator('.maplibregl-marker').getByText('TA001 / One', { exact: true })).toBeVisible()
  await expect(card.getByRole('link', { name: 'Licence and auction results' })).toHaveAttribute(
    'href',
    '/dev/forestry/timber-sales?licence=TA001&block=One',
  )
  await card.getByRole('button', { name: 'All details' }).click()
  await expect(card).toContainText('S75, PL25')
  await expect(card).toContainText('2027-01-03')
  await card.getByRole('button', { name: 'Close details' }).click()
  const canvas = page.locator('.maplibregl-canvas')
  await expect(async () => {
    await canvas.click({ force: true })
    await expect(card).toBeVisible({ timeout: 500 })
  }).toPass({ timeout: 8000 })
  await page.getByRole('checkbox', { name: 'Map extent' }).uncheck()
  await expect(list.getByText('TA001 / Two')).toBeVisible()
})

test('changing quarters clears an incompatible licence and updates the table', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Licence, All licences' }).click()
  await page.getByRole('textbox', { name: 'Search Licence' }).fill('TA001')
  await page.getByRole('button', { name: /TA001.*North/ }).click()
  await page.getByRole('button', { name: 'Q1', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Licence, All licences' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Filtered sale blocks' })).toContainText('TA002 / Three')
  await page.getByRole('button', { name: 'Open table' }).click()
  const table = page.getByLabel('Data table pane')
  await expect(table).toContainText('TA002')
  await expect(table).not.toContainText('TA001')
})

test('mobile filters, dashboard fullscreen and schedule links work with a failed context layer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, true)
  await expect(page.getByText(/Operating areas.*503/)).toBeVisible()
  await expect(page.locator('main').evaluate((el) => el.scrollWidth)).resolves.toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: 'Filters', exact: true }).click()
  await page.getByRole('button', { name: 'Q4', exact: true }).click()
  await expect(page.getByText('TA002 / Three')).toHaveCount(0)
  await page.getByRole('button', { name: 'Fullscreen dashboard' }).click()
  await page.getByRole('button', { name: 'Schedules & info' }).click()
  await expect(page.getByRole('dialog').locator('a[href$=".pdf"]')).toHaveCount(12)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Exit fullscreen dashboard' })).toBeVisible()
})

test('a sale becomes a proposed cut once and keeps its chosen year on a second visit', async ({ page }) => {
  test.setTimeout(120_000)
  await open(page)
  async function stageSale() {
    await page.getByRole('list', { name: 'Filtered sale blocks' }).getByText('TA001 / One').click()
    await page.getByRole('button', { name: 'Open in Block planning · TA001 · Block One' }).click()
    await expect(page.getByRole('region', { name: 'Candidate block' })).toContainText('TA001 · Block One')
  }
  await stageSale()
  await page.getByLabel('Proposed harvest year').fill('2031')
  await page.getByLabel('Proposed harvest year').press('Tab')
  await page.getByRole('button', { name: 'Add to plan', exact: true }).click()
  await page.getByRole('button', { name: 'Block checks', exact: true }).click()
  const plan = page.getByRole('region', { name: 'Block plan', exact: true })
  await expect(plan).toContainText('Harvest in 2031')
  await page.goto('/dev/forestry/bcts-sales')
  await stageSale()
  await expect(page.getByRole('button', { name: 'Add to plan', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Select existing block' }).click()
  await page.getByRole('button', { name: 'Block checks', exact: true }).click()
  await expect(plan).toContainText('1 block ·')
  await expect(plan).toContainText('Harvest in 2031')
})
