import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { openSection } from './plan-sections'

// A timber sales planner's day: a file of blocks becomes sales, each with an offer date, a total and a file to hand on.
test.use({ serviceWorkers: 'block' })
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
const sales = (page: Page) => page.getByRole('region', { name: 'Timber sales' })
const square = (x: number) => ({
  type: 'Polygon',
  coordinates: [
    [
      [x, 53.9],
      [x + 0.008, 53.9],
      [x + 0.008, 53.904],
      [x, 53.904],
      [x, 53.9],
    ],
  ],
})
const file = (field: string) => ({
  name: 'blocks.geojson',
  mimeType: 'application/geo+json',
  buffer: Buffer.from(
    JSON.stringify({
      type: 'FeatureCollection',
      features: [
        ['North', -122.5, 'A98765'],
        ['South', -122.4, 'A98765'],
        ['East', -122.3, 'A98766'],
      ].map(([name, x, licence]) => ({
        type: 'Feature',
        properties: { ID: 7, BLOCK_ID: name, year: 2028, [field]: licence },
        geometry: square(x as number),
      })),
    }),
  ),
})

async function open(page: Page, field: string, area?: object) {
  await page.addInitScript((mine) => localStorage.setItem('pgmaps-forestry-defaults', JSON.stringify(mine)), {
    ...(area ? { area } : {}),
    offerTarget: 50_000,
  })
  await page.goto('/dev/forestry/')
  await button(page, 'Draw or import blocks').click({ timeout: 45_000 })
  await page.locator('input[aria-label="Import blocks"]').setInputFiles(file(field))
  await expect(page.getByTestId('block-planning-steps')).toContainText('South')
}
const checks = async (page: Page) => {
  await button(page, 'Block checks').click()
  await openSection(page, 'All blocks')
  await expect(page.getByRole('region', { name: 'All blocks', exact: true })).toContainText('North')
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(150_000)
  await page.route(/^https:/, (route) => route.abort())
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
})

test('a sales file becomes sales to schedule, total and hand on', async ({ page }) => {
  await open(page, 'TSL')
  await expect(page.getByText('Grouped into timber sales A98765, A98766.')).toBeVisible()
  await checks(page)
  const all = page.getByRole('region', { name: 'All blocks', exact: true })
  await all.getByRole('button', { name: 'Schedules', exact: true }).click()
  await expect(
    all.getByRole('table', { name: 'Schedules compared' }).getByRole('row', { name: /Proposed/ }),
  ).toContainText('Not checked')
  await all.getByRole('button', { name: 'Timeline', exact: true }).click()
  await expect(all.getByRole('list', { name: 'Block timeline' })).toContainText(/North.*Cut \d{4}, grown up by \d{4}/s)
  await openSection(page, 'Timber sales')
  const row = (name: string) => sales(page).getByRole('row').filter({ hasText: name })
  await expect(row('A98765')).toContainText('2028')

  await button(page, 'A98765').click()
  const sale = page.getByRole('dialog', { name: 'Timber sale A98765' })
  await sale.getByRole('combobox', { name: 'Offer in fiscal year' }).click()
  await page.getByRole('option', { name: '2027/28', exact: true }).click()
  await sale.getByRole('combobox', { name: 'Quarter' }).click()
  await page.getByRole('option', { name: 'Q3 · Oct–Dec', exact: true }).click()
  await expect(sale.getByRole('combobox', { name: 'Quarter' })).toContainText('Q3')
  await sale.getByRole('checkbox', { name: 'East · now in A98766' }).click()
  await expect(sale.getByRole('checkbox', { name: 'East', exact: true })).toBeChecked()
  const saving = page.waitForEvent('download')
  await sale.getByRole('button', { name: 'Table (CSV)' }).click()
  const csv = readFileSync(await (await saving).path(), 'utf8')
  expect(csv.trim().split('\n')).toHaveLength(4)
  expect(csv).toContain('"Q3 2027/28"')
  const zipping = page.waitForEvent('download')
  await sale.getByRole('button', { name: 'Map (shapefile)' }).click()
  const zip = await (await zipping).path()
  await page.keyboard.press('Escape')
  await expect(sale).toHaveCount(0)

  await expect(row('A98765')).toContainText('Q3 2027/28')
  await expect(row('A98766')).toContainText('Not set')
  const years = sales(page).getByRole('list', { name: 'Offered each fiscal year' })
  await expect(years.getByRole('listitem').filter({ hasText: '2027/28' })).toContainText(
    '1 sale · 3 blocks, 70.2 ha · no volume yet',
  )
  await expect(sales(page)).toContainText('Not in any year, with no offer date: A98766.')
  await page.reload()
  await expect(row('A98765')).toContainText('Q3 2027/28', { timeout: 45_000 })

  // What was handed on comes back as the same sale, offer date and all.
  await button(page, 'New project').click()
  await page.getByLabel('Project name', { exact: true }).fill('Received')
  await button(page, 'Create project').click()
  await button(page, 'Draw or import blocks').click({ timeout: 45_000 })
  await page
    .locator('input[aria-label="Import blocks"]')
    .setInputFiles({ name: 'A98765.zip', mimeType: 'application/zip', buffer: readFileSync(zip) })
  await expect(page.getByText('Grouped into timber sale A98765.')).toBeVisible()
  await checks(page)
  await openSection(page, 'Timber sales')
  await expect(row('A98765')).toContainText('Q3 2027/28')
})

test('a licence number alone is kept, but is not called a sale', async ({ page }) => {
  await open(page, 'LICENCE_ID')
  await expect(page.getByText('Kept licence numbers A98765, A98766.')).toBeVisible()
  await checks(page)
  await expect(page.getByRole('tab', { name: /^Timber sales/ })).toHaveCount(0)
})

test('somebody with a BCTS area starts a sale from the block they are on', async ({ page }) => {
  await open(page, 'note', { kind: 'bcts', name: 'Willow Test', office: 'Prince George' })
  await checks(page)
  await openSection(page, 'Timber sales')
  await button(page, 'New sale').click()
  const sale = page.getByRole('dialog', { name: 'Timber sale Sale 1' })
  await expect(sale.getByRole('checkbox', { name: 'North' })).toBeChecked()
  await sale.getByLabel('Licence or working name').fill('Willow 1')
  await sale.getByLabel('Licence or working name').press('Enter')
  await expect(page.getByRole('dialog', { name: 'Timber sale Willow 1' })).toBeVisible()
  await button(page, 'Remove Willow 1').click()
  await page
    .getByRole('button', { name: /^Remove/ })
    .last()
    .click()
  await expect(sales(page)).toContainText('Group blocks you will offer under one licence')
})

test('no fold on the page shows the browser’s own marker', async ({ page }) => {
  await open(page, 'TSL')
  await checks(page)
  await expect(page.locator('details')).toHaveCount(0)
  const marker = await page.evaluate(() => {
    const fold = document.body.appendChild(document.createElement('details'))
    const row = fold.appendChild(document.createElement('summary'))
    const style = getComputedStyle(row).listStyleType
    fold.remove()
    return style
  })
  expect(marker).toBe('none')
})
