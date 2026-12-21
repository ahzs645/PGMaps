import { expect, test, type Page } from '@playwright/test'

// Does each block meet the rules: read for itself, answered plainly, and open to the reviewer's own words.
test.use({ serviceWorkers: 'block' })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const rule = (page: Page, name: string) =>
  page.getByRole('region', { name: 'Does it meet the rules' }).getByRole('listitem', { name, exact: true })
const square = (x: number, y: number) => ({
  type: 'Polygon',
  coordinates: [
    [
      [x, y],
      [x + 0.008, y],
      [x + 0.008, y + 0.004],
      [x, y + 0.004],
      [x, y],
    ],
  ],
})

async function importBlocks(page: Page) {
  await page.goto('/dev/forestry/')
  await button(page, 'Draw or import blocks').click({ timeout: 45_000 })
  await page.locator('input[aria-label="Import blocks"]').setInputFiles({
    name: 'ridge.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from(
      JSON.stringify({
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', properties: { name: 'North', year: 2030 }, geometry: square(-122.5, 53.9) },
          { type: 'Feature', properties: { name: 'South', year: 2030 }, geometry: square(-122.3, 53.9) },
        ],
      }),
    ),
  })
  await expect(page.getByTestId('block-planning-steps')).toContainText('South')
  await button(page, 'Block checks').click()
  await expect(page.getByRole('region', { name: 'Block plan', exact: true })).toContainText('Harvest in 2030')
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(150_000)
  await page.route(/^https:/, (route) => route.abort())
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
})

test('a block is checked for itself, and the reviewer can answer otherwise', async ({ page }) => {
  const asked: string[] = []
  // Every public layer answers, and none has anything on the block.
  await page.route('https://openmaps.gov.bc.ca/**', (route) => {
    asked.push(decodeURIComponent(route.request().url() + (route.request().postData() ?? '')))
    return route.fulfill({ json: { type: 'FeatureCollection', features: [], numberMatched: 0, totalFeatures: 0 } })
  })
  await importBlocks(page)
  await expect(rule(page, 'Parks and reserves')).toContainText('No park or reserve is mapped on the block.', {
    timeout: 60_000,
  })
  await expect(rule(page, 'Parks and reserves')).toContainText('Meets')
  await expect(rule(page, 'Forest stewardship plan')).toContainText('Does not meet')
  expect(asked.length).toBeGreaterThan(0)
  expect(asked.filter((url) => /North|South/.test(url))).toEqual([])

  const plan = rule(page, 'Forest stewardship plan')
  await button(page, 'Change the answer on forest stewardship plan').click()
  await plan.getByRole('combobox', { name: 'Your answer' }).click()
  await page.getByRole('option', { name: 'Meets', exact: true }).click()
  await plan.getByLabel('In your words').fill('Covered by the amendment approved last week.')
  await button(page, 'Save my answer').click()
  await expect(plan).toContainText('Covered by the amendment approved last week.')
  await page.reload()
  await expect(plan).toContainText('Covered by the amendment approved last week.', { timeout: 45_000 })
  await expect(plan).toContainText('Your answer')
  await button(page, 'Why, for forest stewardship plan').click()
  await expect(plan).toContainText('Worked out as “does not meet”')
})

test('a record that cannot be read is never taken as clear', async ({ page }) => {
  await importBlocks(page)
  await expect(rule(page, 'Parks and reserves')).toContainText('To settle', { timeout: 60_000 })
  await expect(rule(page, 'Land you can log')).toContainText('To settle')
})

test('suggested years join the plan as a schedule of their own', async ({ page }) => {
  await importBlocks(page)
  await page.getByText('Suggest cut years for these blocks').click()
  await page.getByLabel('First year').fill('2030')
  await page.getByLabel('Years to spread over').fill('2')
  await button(page, 'Suggest years').click()
  await expect(page.getByRole('region', { name: 'Suggested years' })).toContainText('Cut year')
  await button(page, 'Add as a new schedule').click()
  await expect(page.getByRole('heading', { name: 'All blocks · Suggested · All blocks' })).toBeVisible()
  const rows = page.getByRole('region', { name: 'All blocks', exact: true }).getByRole('row')
  await expect(rows.filter({ hasText: '2031' })).toHaveCount(1)
  await expect(rows.filter({ hasText: '2030' })).toHaveCount(1)
  await page.getByRole('combobox', { name: 'Harvest schedule' }).click()
  await page.getByRole('option', { name: 'Proposed', exact: true }).click()
  await expect(rows.filter({ hasText: '2030' })).toHaveCount(2)
})
