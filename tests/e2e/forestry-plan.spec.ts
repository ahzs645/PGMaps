import { expect, test, type Page } from '@playwright/test'
import { choose } from './styled-select'

test.use({ serviceWorkers: 'block' })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const panel = (page: Page) => page.getByRole('region', { name: 'Block plan', exact: true })
const offer = (page: Page) => page.getByRole('region', { name: 'Block from your plan' })
const schedule = (page: Page, name: string) => choose(panel(page).locator('[data-select-trigger]').nth(1), name)
async function start(page: Page, which?: string) {
  await page.goto('/dev/forestry/')
  await expect(button(page, 'Open example plan')).toBeVisible({ timeout: 45000 })
  if (which) await choose(panel(page).locator('[data-select-trigger]').first(), which)
  await button(page, 'Open example plan').click()
  await button(page, 'Use example').click()
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(120_000)
  await page.route('https://basemaps.cartocdn.com/**', (r) =>
    r.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
})
test('a Prince George plan reopens the selected block and compares its actual patch impact', async ({ page }) => {
  await start(page)
  await expect(page.getByTestId('block-planning-compare')).toContainText('Deferred 10 years')
  await button(page, 'Block checks').click()
  await expect(panel(page)).toContainText('Harvest in 2026')
  await button(page, 'Block impact').click()
  await expect(page.getByTestId('impact-totals')).toContainText('65.7 ha → 98.55 ha')
  await expect(page.getByTestId('join-links')).toContainText('58.9 m')
  await button(page, 'Keep impact & return').click()
  await expect(panel(page)).toContainText('65.70 → 98.55 ha young forest')
  await schedule(page, 'No further harvest')
  await expect(panel(page)).not.toContainText('ha young forest')
  await expect(button(page, 'Timber volume')).toHaveCount(0)
  await schedule(page, 'Deferred 10 years')
  await button(page, 'Block impact').click()
  await expect(page.getByTestId('block-impact')).toContainText('Cut 2036 · Viewing 2036')
  await button(page, 'Block checks').click()
  await button(page, 'Edit blocks').click()
  await expect(button(page, 'Check watershed ECA')).toBeVisible()
  await button(page, 'Check watershed ECA').click()
  await expect(offer(page)).toContainText('Deferred 10 years · 2036')
  await button(page, 'Back to plan').click()
  await expect(panel(page)).toContainText('Harvest in 2036')
})

test('Quesnel on a phone keeps watershed results scoped to the selected schedule', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await start(page, 'quesnel')
  await button(page, 'Block checks').click()
  await schedule(page, 'Deferred 10 years')
  await button(page, 'Watershed ECA').click()
  await button(page, 'Use this block').click()
  await expect(offer(page)).toContainText('2036 ECA', { timeout: 45000 })
  await expect(offer(page)).toContainText('Bouchie Creek')
  await button(page, 'Keep result & return').click()
  await expect(panel(page)).toContainText('2036 ECA', { timeout: 45000 })
  await page.reload()
  await expect(panel(page)).toContainText('2036 ECA', { timeout: 45000 })
  await schedule(page, 'Smaller cut')
  await page.reload()
  await expect(panel(page)).toContainText('Reduced footprint', { timeout: 45000 })
  await expect(panel(page)).not.toContainText('2036 ECA', { timeout: 45000 })
  await button(page, 'Watershed ECA').click()
  await expect(offer(page)).toContainText('Reduced footprint')
  await button(page, 'Use this block').click()
  await expect(offer(page)).toContainText('2026 ECA')
  await button(page, 'Keep result & return').click()
  await expect(panel(page)).toContainText('2026 ECA')
  await schedule(page, 'Deferred 10 years')
  await expect(panel(page)).toContainText('2036 ECA', { timeout: 45000 })
  await expect(panel(page)).not.toContainText('2026 ECA')
  await button(page, 'Compare saved checks').click()
  const comparison = page.getByRole('region', { name: 'Saved checks' })
  await expect(comparison).toContainText('2036 ECA')
  await expect(comparison).toContainText('2026 ECA')
  const downloading = page.waitForEvent('download')
  await button(page, 'Download checks for this block').click()
  const file = await downloading
  expect(file.suggestedFilename()).toMatch(/-checks\.txt$/)
  expect(await file.failure()).toBeNull()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('a user-supplied polygon carries its imported harvest year into the checks', async ({ page }) => {
  await page.goto('/dev/forestry/')
  await button(page, 'Draw or import blocks').click({ timeout: 45000 })
  const polygon = {
    type: 'Feature',
    properties: { name: 'North bench', year: 2031 },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [-122.78, 53.96],
          [-122.775, 53.96],
          [-122.775, 53.965],
          [-122.78, 53.965],
          [-122.78, 53.96],
        ],
      ],
    },
  }
  await page.locator('input[aria-label="Import blocks"]').setInputFiles({
    name: 'layout.geojson',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ type: 'FeatureCollection', features: [polygon] })),
  })
  await button(page, 'Block checks').click()
  await expect(panel(page)).toContainText('North bench')
  await expect(panel(page)).toContainText('Harvest in 2031')
  await expect(panel(page)).toContainText('Add past disturbances')
  await button(page, 'Timber volume').click()
  await expect(offer(page)).toContainText('North bench')
  await expect(offer(page)).toContainText('2031')
  await button(page, 'Back to plan').click()
  await expect(panel(page)).toContainText('Harvest in 2031')
})
