import { expect, test } from '@playwright/test'
import { choose, expectSelected } from './styled-select'

const path = '/dev/forestry/timber-sales'
const schedule = /BCTS_SALES_SCHEDULE_SV\/ows/
const authority = /FTEN_HARVEST_AUTH_POLY_SVW\/ows/
const auction = 'https://www.for.gov.bc.ca/pscripts/mof/wapr/bcts02/results.asp?timbersale=TA0012'

function polygon(properties: Record<string, unknown>, west = -123) {
  return {
    type: 'Feature',
    properties,
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [west, 54],
          [west + 0.01, 54],
          [west + 0.01, 54.01],
          [west, 54.01],
          [west, 54],
        ],
      ],
    },
  }
}
function collection(...features: ReturnType<typeof polygon>[]) {
  return { type: 'FeatureCollection', numberMatched: features.length, numberReturned: features.length, features }
}
const local = {
  LICENCE_ID: 'TA0012',
  BLOCK_ID: 'P1',
  DIVI_SHORT_CODE: 'TPG',
  FIELD_TEAM: 'South',
  GEOGRAPHIC_LOCATION: 'Example Creek',
  AUCTION_FISCAL: 2027,
  AUCTION_QUARTER: 'Q3',
  AUCTION_DATE: '2026-10-01Z',
  BLOCK_VOLUME: 1250,
  BLAL_MERCH_HA_AREA: 15,
  SPECIES_COMPOSITION: 'PL100',
}
const sales = collection(
  polygon(local),
  polygon(
    {
      ...local,
      LICENCE_ID: 'A11234',
      BLOCK_ID: 'R1',
      DIVI_SHORT_CODE: 'TCC',
      AUCTION_QUARTER: 'Q4',
      AUCTION_DATE: '2027-02-01Z',
      GEOGRAPHIC_LOCATION: 'Maple Lake',
    },
    -121,
  ),
)
const report = `Timber Sale Status for TA0012
Auction Date. Friday, October 2, 2026
Volume:...... 1,255 /m3
Upset Rate:.. $8.02 /m3
Auction results have been approved
Status:..... AWARDED
Client Number: 00000000
Client Name: EXAMPLE COMPANY
Bonus Bid:.. $5.00/m3`

test.use({ serviceWorkers: 'block' })
test.beforeEach(async ({ page }) => {
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.route(schedule, (route) => route.fulfill({ json: sales }))
  await page.route(authority, (route) => route.fulfill({ json: collection() }))
})

test('select a mapped block, compare its authority and open and pin only its own auction report', async ({ page }) => {
  let requests = 0
  await page.route(auction, (route) => {
    requests++
    return route.fulfill({ contentType: 'text/html', body: '<pre>' + report + '</pre>' })
  })
  await page.route(authority, (route) => {
    expect(new URL(route.request().url()).searchParams.get('CQL_FILTER')).toBe("FOREST_FILE_ID='TA0012'")
    return route.fulfill({
      json: collection(
        polygon({
          FOREST_FILE_ID: 'TA0012',
          FILE_TYPE_CODE: 'B20',
          HARVEST_AUTH_SKEY: 11,
          CLIENT_NAME: 'Example Holder',
          LIFE_CYCLE_STATUS_CODE: 'ACTIVE',
          ISSUE_DATE: '2026-10-15Z',
          ADMIN_DISTRICT_NAME: 'Example District',
        }),
      ),
    })
  })
  await page.goto(path)
  await expect(page.getByText('2 licences', { exact: true })).toBeVisible()
  await choose(page.getByLabel('Business area'), 'TPG')
  await expect(page.getByText('1 licence', { exact: true })).toBeVisible()
  const canvas = page.locator('canvas.maplibregl-canvas')
  await expect(async () => {
    await canvas.hover()
    await expect(page.locator('.maplibregl-popup')).toContainText('Block P1', { timeout: 500 })
  }).toPass({ timeout: 12000 })
  await canvas.click()
  await expect(page).toHaveURL(/timber-sales\?licence=TA0012&block=P1$/)
  await expect(page.getByText('Example Holder')).toBeVisible()
  await expect(page.getByText('PL100')).toBeVisible()
  await page.getByRole('button', { name: 'Show authority boundary' }).click()
  await expect(page.getByText('Harvesting authority', { exact: true })).toHaveCount(2)
  expect(requests).toBe(0)
  await page.getByRole('button', { name: 'View auction result' }).click()
  const frame = page.locator('iframe[title="B.C. Timber Sale Status for TA0012"]')
  await expect(frame).toHaveAttribute('src', auction)
  await expect(frame.contentFrame().locator('body')).toContainText('AWARDED')
  expect(requests).toBe(1)
  await page.getByRole('button', { name: /Pin a copy/ }).click()
  const input = page.getByLabel('Copied result text')
  await input.fill(report.replace('TA0012', 'TA0013'))
  await page.getByRole('button', { name: 'Pin auction summary' }).click()
  await expect(page.getByText(/Paste a single Timber Sale Status/)).toBeVisible()
  await input.fill(report)
  await page.getByRole('button', { name: 'Pin auction summary' }).click()
  await expect(page.getByText(/auction date differs/)).toBeVisible()
  await expect(page.getByText('EXAMPLE COMPANY')).toBeVisible()
  await expect(page.getByText('1,255 m³', { exact: true })).toBeVisible()
  await expect(page.getByText('1,250 m³', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Sales', exact: true }).click()
  await expectSelected(page.getByLabel('Business area'), 'TPG')
  await expect(page.getByText(/Result pinned/)).toBeVisible()
  await page.getByRole('button', { name: /TA0012/ }).click()
  await expect(page.getByText('EXAMPLE COMPANY')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Example Holder')).toBeVisible()
  await expect(page.getByText('EXAMPLE COMPANY')).toHaveCount(0)
  expect(requests).toBe(1)
})

test('the map table follows the licence filters and selects a sale', async ({ page }) => {
  await page.goto(path)
  await page.getByRole('button', { name: 'Open table' }).click()
  const table = page.locator('[data-panel="data-table-panel"]')
  await expect(table.getByText('A11234', { exact: true })).toBeVisible()
  await page.getByLabel('Find a timber sale').fill('TA0012')
  await expect(table.getByText('A11234', { exact: true })).toHaveCount(0)
  await table.getByText('TA0012', { exact: true }).click()
  await expect(page).toHaveURL(/timber-sales\?licence=TA0012$/)
  await expect(page.getByText('PL100')).toBeVisible()
})

test('handles a missing scheduled licence and empty authority on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(path)
  await expect(page.getByText('2 licences', { exact: true })).toBeVisible()
  const input = page.getByLabel('Find a timber sale')
  await input.fill('ta3210')
  await page.getByRole('button', { name: 'Look up TA3210 outside the schedule' }).click()
  await expect(page.getByText(/No blocks for this licence/)).toBeVisible()
  await expect(page.getByText(/No matching timber sale authority/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'View auction result' })).toBeVisible()
  await expect(page.getByText(/awarded/i)).toHaveCount(0)
})

test('partial schedule and authority failures can be retried separately on a shared block link', async ({ page }) => {
  let recovered = false
  await page.route(schedule, (route) => route.fulfill({ json: recovered ? sales : { ...sales, numberMatched: 3 } }))
  await page.route(authority, (route) =>
    recovered ? route.fulfill({ json: collection() }) : route.fulfill({ status: 503 }),
  )
  await page.goto(path + '?licence=TA0012&block=P1')
  await expect(page.getByText('Schedule unavailable')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry authority' })).toBeVisible()
  await expect(page.getByText('PL100')).toHaveCount(0)
  recovered = true
  await page.getByRole('button', { name: 'Retry schedule' }).click()
  await expectSelected(page.getByLabel('Zoom to block'), 'P1')
  await expect(page.getByText('PL100')).toBeVisible()
  await page.getByRole('button', { name: 'Retry authority' }).click()
  await expect(page.getByText(/No matching timber sale authority/)).toBeVisible()
})
