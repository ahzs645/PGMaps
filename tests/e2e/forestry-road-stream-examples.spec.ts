import { choose } from './styled-select'
import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

test.use({ serviceWorkers: 'block', viewport: { width: 1512, height: 982 }, actionTimeout: 20000 })
test('compare the traces and carry a LiDAR trial into road design', async ({ page }, testInfo) => {
  test.setTimeout(150000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('https://basemaps.cartocdn.com/**', (r) =>
    r.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.goto('/dev/forestry/streams')
  const example = page.locator('.stream-examples')
  const click = (name: string) => example.getByRole('button', { name, exact: true }).click()
  const slider = example.getByLabel('Reveal original plan')
  await slider.press('ArrowRight')
  await expect(slider).toHaveValue('43')
  await click('Difference')
  await expect(example).toContainText('92.2%')
  await click('Green fill')
  await expect(example).toContainText('91.8%')
  await example.getByLabel('Use first trace').check()
  await expect(example).toContainText('85.5%')
  await click('Public streams')
  await click('DK2')
  await expect(example.getByRole('link', { name: 'Open in road design' }).first()).toHaveAttribute(
    'href',
    /watershed=public.*alignment=DK2/,
  )
  await example.getByRole('tab', { name: 'Marvin Creek' }).click()
  await click('South')
  await click('2')
  await example.getByRole('link', { name: 'Open in road design' }).first().click()
  await expect(page.getByTestId('road-map-ready')).toHaveAttribute('data-ready', 'true', { timeout: 45000 })
  await expect(page.getByLabel('Active road', { exact: true })).toContainText('South', { timeout: 30000 })
  await page
    .getByRole('tablist', { name: 'Road workflow', exact: true })
    .getByRole('tab', { name: 'Terrain', exact: true })
    .click()
  const checks = page.getByTestId('crossing-checks')
  await checks.locator('summary').click()
  await expect(checks).toContainText('1 mapped · 1 terrain')
  await expect(checks).toContainText('≥2 ha')
  await expect(checks).toContainText('37910 · 0.66 m')
  await expect(page.getByTestId('stream-survey')).toHaveCount(2)
  await checks.getByRole('button', { name: 'Check full terrain grid' }).click()
  await expect(checks).toContainText('Source grid 1 m', { timeout: 20000 })
  await expect(checks).toContainText('1 mapped · 2 terrain')
  await expect(checks).toContainText('172.8 m')
  await checks.getByRole('button', { name: /Terrain only/ }).click()
  await page.screenshot({ path: testInfo.outputPath('survey.png') })
  const pending = page.waitForEvent('download')
  await checks.getByRole('button', { name: 'Export check points' }).click()
  const download = await pending
  const points = JSON.parse(readFileSync(await download.path(), 'utf8')) as GeoJSON.FeatureCollection
  expect(points.features[0].properties).toMatchObject({ grid: 'source', gridM: 1, thresholdHa: 2 })
  await checks.getByRole('button', { name: 'Use corridor screen' }).click()
  await expect(checks).toContainText('1 mapped · 1 terrain')
  expect(points.features.map((f) => f.properties?.kind)).toEqual([
    'Terrain',
    'Terrain',
    'Mapped',
    'Field observation',
    'Field observation',
  ])
  await page.getByRole('button', { name: 'Show how the covered estimate is calculated', exact: true }).click()
  const cost = page.getByRole('dialog', { name: 'Covered estimate', exact: true }).getByTestId('road-stream-screen')
  await cost.locator('summary').click()
  await expect(cost).toContainText('1.17 m')
  expect(errors).toEqual([])
})
test('mobile reference search filters the full catalogue', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/dev/forestry/streams?site=index')
  const index = page.locator('.stream-examples')
  await expect(index).toContainText(/1,?240 results/, { timeout: 20000 })
  await choose(index.getByLabel('Map type', { exact: true }), 'Streams and reaches')
  await expect(index).toContainText('70 results')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await index.getByLabel('Search references').fill('not in this catalogue')
  await expect(index).toContainText('0 results')
})

test('the forestry directory leads to downloadable reports, GIS data and the Graham Lake trial', async ({ page }) => {
  test.setTimeout(120000)
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.goto('/dev/forestry/tools')
  await page
    .getByRole('link', { name: /Stream evidence/i })
    .first()
    .click()
  const example = page.locator('.stream-examples')
  await example.getByRole('tab', { name: 'Reports and GIS' }).click()
  const reports = example.getByRole('region', { name: 'Reports and GIS files' }).getByRole('link')
  await expect(reports).toHaveCount(9)
  await expect(reports.filter({ hasText: 'CSV' })).toHaveCount(2)
  await expect(reports.filter({ hasText: 'PDF' })).toHaveCount(6)
  for (const link of await reports.all()) {
    const response = await page.request.get(await link.evaluate((a: HTMLAnchorElement) => a.href))
    expect(response.ok()).toBe(true)
    const filename = await link.getAttribute('download')
    if (filename?.endsWith('.csv')) {
      const rows = (await response.text()).trim().split(/\r?\n/)
      if (filename === 'Stream-field-log.csv') {
        expect(rows).toHaveLength(1)
        expect(rows[0]).toContain('fish_stream_finding,fish_finding_basis')
      } else {
        expect(filename).toBe('Stream-boundary-tests.csv')
        expect(rows).toHaveLength(16)
        expect(rows[0]).toContain('sheet_a,sheet_b,padding_m')
      }
      continue
    }
    const prefix = filename ? 'PK' : '%PDF'
    expect((await response.body()).subarray(0, prefix.length).toString()).toBe(prefix)
  }
  await example.locator('a[href*="watershed=graham"]').click()
  await expect(page.getByTestId('road-map-ready')).toHaveAttribute('data-ready', 'true', { timeout: 45000 })
  await expect(page.getByLabel('Active road', { exact: true })).toContainText('97.22 m', { timeout: 30000 })
})

test('phone comparison keeps the map and keyboard tabs reachable', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/dev/forestry/streams')
  const main = page.locator('.stream-examples')
  const tab = main.getByRole('tab', { name: 'DK045' })
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await main.getByRole('button', { name: 'Show the missing pocket' }).click()
  await expect(main.getByRole('img', { name: 'DK045 DK1 · Difference' })).toBeInViewport()
  await expect(main.getByLabel('Use first trace')).toBeChecked()
  await main.getByRole('button', { name: 'Inspect the bend' }).click()
  await expect(main.getByRole('img', { name: 'DK045 Bend · Swipe' })).toBeInViewport()
  await expect(main.getByLabel('Use first trace')).not.toBeChecked()
  await tab.press('ArrowRight')
  const marvin = main.getByRole('tab', { name: 'Marvin Creek' })
  await expect(marvin).toBeFocused()
  await expect(main.getByRole('tabpanel', { name: 'Marvin Creek' })).toBeVisible()
  await main.getByLabel('1 m channels').uncheck()
  await expect(main.getByLabel('1 m channels')).not.toBeChecked()
  expect(await main.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(360)
  await marvin.press('ArrowLeft')
  await expect(tab).toHaveAttribute('aria-selected', 'true')
})
