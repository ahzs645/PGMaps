import { expect, test, type Page } from '@playwright/test'
import { choose } from './styled-select'

test.use({ serviceWorkers: 'block' })
// The Forestry page would otherwise read the block's public records from the live services.
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('pgmaps-forestry-lookups', 'off')))
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const panel = (page: Page) => page.getByRole('region', { name: 'Block plan', exact: true })
const offer = (page: Page) => page.getByRole('region', { name: 'Block from your plan' })
const schedule = (page: Page, name: string) => choose(panel(page).locator('[data-select-trigger]').nth(1), name)
async function start(page: Page, which?: string) {
  await page.goto('/dev/forestry/')
  await expect(button(page, 'Open example plan')).toBeVisible({ timeout: 45000 })
  if (which) await choose(panel(page).locator('[data-select-trigger]').first(), which)
  await button(page, 'Open example plan').click()
  await expect(panel(page)).toContainText('Harvest in', { timeout: 45_000 })
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(120_000)
  await page.route('https://basemaps.cartocdn.com/**', (r) =>
    r.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
})
test('a Prince George plan reopens the selected block and compares its actual patch impact', async ({ page }) => {
  await start(page)
  await button(page, 'Compare patches').click()
  await expect(page.getByTestId('block-planning-compare')).toContainText('Deferred 10 years', { timeout: 45_000 })
  await button(page, 'Block checks').click()
  await choose(panel(page).locator('[data-select-trigger]').first(), 'Wansa 102')
  await expect(panel(page)).toContainText('Harvest in 2027')
  await button(page, 'Block impact').click()
  await expect(page.getByTestId('impact-totals')).toContainText('309.24 ha → 348.77 ha', { timeout: 45_000 })
  await expect(page.getByTestId('join-links')).toContainText('127.4 m')
  await button(page, 'Keep impact & return').click()
  await expect(panel(page)).toContainText('309.24 → 348.77 ha young forest')
  await schedule(page, 'No further harvest')
  await expect(panel(page)).not.toContainText('ha young forest')
  await expect(button(page, 'Timber volume')).toHaveCount(0)
  await schedule(page, 'Deferred 10 years')
  await button(page, 'Block impact').click()
  await expect(page.getByTestId('block-impact')).toContainText('Cut 2037 · Viewing 2041')
  await button(page, 'Block checks').click()
  await button(page, 'Edit blocks').click()
  await expect(button(page, 'Check watershed ECA')).toBeVisible()
  await button(page, 'Check watershed ECA').click()
  await expect(offer(page)).toContainText('Deferred 10 years · 2037')
  await button(page, 'Back to plan').click()
  await expect(panel(page)).toContainText('Harvest in 2037')
})

test('Quesnel on a phone keeps watershed results scoped to the selected schedule', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await start(page, 'quesnel')
  await schedule(page, 'Deferred 10 years')
  await button(page, 'Watershed ECA').click()
  await button(page, 'Use this block').click()
  // The bar gives the finding alone. The record behind it is one press away.
  await expect(offer(page)).toContainText(/2037\s*ECA [\d.]+% → [\d.]+%/, { timeout: 45000 })
  await expect(offer(page)).not.toContainText('recovery')
  await offer(page).getByRole('button', { name: 'About this block' }).click()
  await expect(page.getByText(/^Quesnel · Bouchie Creek|^Bouchie Creek/).first()).toBeVisible()
  await expect(page.getByText('40 yr recovery', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  // The map by decade, with a timeline that narrows it, and the hectares behind it.
  const colours = page.getByRole('group', { name: 'Colour the map by' })
  await colours.getByRole('button', { name: 'When' }).click()
  const decade = page.getByRole('slider', { name: 'Decade of harvest or fire' })
  await expect(page.getByText('To 2020s', { exact: true })).toBeVisible()
  await decade.press('ArrowLeft')
  await expect(page.getByText('To 2010s', { exact: true })).toBeVisible()
  await colours.getByRole('button', { name: 'Still counts' }).click()
  await expect(decade).toHaveCount(0)
  await expect(page.getByText('Recovered', { exact: true })).toBeVisible()
  await button(page, 'Keep & return').click()
  await expect(panel(page)).toContainText('2037 ECA', { timeout: 45000 })
  await page.reload()
  await expect(panel(page)).toContainText('2037 ECA', { timeout: 45000 })
  await schedule(page, 'Smaller cut')
  await page.reload()
  await expect(panel(page)).toContainText('Reduced footprint', { timeout: 45000 })
  await expect(panel(page)).not.toContainText('2037 ECA', { timeout: 45000 })
  await button(page, 'Watershed ECA').click()
  await expect(offer(page)).toContainText('Smaller cut')
  await offer(page).getByRole('button', { name: 'About this block' }).click()
  await expect(page.getByText(/^Reduced footprint ·/)).toBeVisible()
  await page.keyboard.press('Escape')
  // The block's name keeps to one line beside the buttons, with the action under it.
  expect((await offer(page).boundingBox())!.height).toBeLessThan(100)
  await button(page, 'Use this block').click()
  await expect(offer(page)).toContainText(/2027\s*ECA [\d.]+%/)
  await button(page, 'Keep & return').click()
  await expect(panel(page)).toContainText('2027 ECA')
  await schedule(page, 'Deferred 10 years')
  await expect(panel(page)).toContainText('2037 ECA', { timeout: 45000 })
  await expect(panel(page)).not.toContainText('2027 ECA')
  await button(page, 'Compare saved checks').click()
  const comparison = page.getByRole('region', { name: 'Saved checks' })
  await expect(comparison).toContainText('2037 ECA')
  await expect(comparison).toContainText('2027 ECA')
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
  await button(page, 'Change harvest year').click()
  await page.getByLabel('Harvest year', { exact: true }).fill('2034')
  await button(page, 'Save year').click()
  await expect(panel(page)).toContainText('Harvest in 2034')
  await page.reload()
  await expect(panel(page)).toContainText('Harvest in 2034', { timeout: 45_000 })
})

test('a file with no year says which one is assumed, and Escape leaves a drawing', async ({ page }) => {
  await page.goto('/dev/forestry/')
  await button(page, 'Draw or import blocks').click({ timeout: 45_000 })
  const ring = [[-122.78, 53.96], [-122.775, 53.96], [-122.775, 53.965], [-122.78, 53.96]] // prettier-ignore
  await page.locator('input[aria-label="Import blocks"]').setInputFiles({
    name: 'layout.geojson',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        type: 'Feature',
        properties: { name: 'Undated' },
        geometry: { type: 'Polygon', coordinates: [ring] },
      }),
    ),
  })
  const said = page.getByText(/No harvest year in the file, so \d{4} is assumed/)
  await expect(said.first()).toBeVisible()
  await expect(said).toHaveCount(0, { timeout: 15_000 })
  await button(page, 'Draw block').first().click()
  await expect(button(page, 'Finish block').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(button(page, 'Finish block')).toHaveCount(0)
})

const projectPicker = (page: Page) =>
  page.getByRole('region', { name: 'Forestry projects' }).locator('[data-select-trigger]').first()
const manage = (page: Page) => button(page, 'Manage projects and backups').click()

test('projects keep separate results through a tab close, a switch and a portable restore', async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(180_000)
  await start(page)
  // The planner has a Block impact button of its own.
  await expect(panel(page)).toContainText('Harvest in 2027')
  await button(page, 'Block impact').click()
  await button(page, 'Keep impact & return').click()
  await expect(panel(page)).toContainText('ha young forest')
  await manage(page)
  await button(page, 'Rename').click()
  await page.getByLabel('Project name', { exact: true }).fill('PG corridor')
  await button(page, 'Save name').click()
  await expect(projectPicker(page)).toContainText('PG corridor')
  await manage(page)
  const downloading = page.waitForEvent('download')
  await button(page, 'Download backup').click()
  const file = await downloading
  const path = await file.path()
  expect(file.suggestedFilename()).toMatch(/\.forestry\.json$/)
  await button(page, 'New project').click()
  await page.getByLabel('Project name', { exact: true }).fill('Quesnel alternatives')
  await button(page, 'Create project').click()
  await expect(projectPicker(page)).toContainText('Quesnel alternatives')
  await expect(button(page, 'Draw or import blocks')).toBeVisible()
  await expect(panel(page)).not.toContainText('ha young forest')
  const url = page.url()
  await page.close()
  const reopened = await context.newPage()
  await reopened.goto(url)
  await expect(projectPicker(reopened)).toContainText('Quesnel alternatives')
  await choose(projectPicker(reopened), 'PG corridor')
  await expect(panel(reopened)).toContainText('326.18 → 348.77 ha young forest')
  await manage(reopened)
  await button(reopened, 'Duplicate').click()
  await button(reopened, 'Save copy').click()
  await expect(projectPicker(reopened)).toContainText('PG corridor copy')
  await button(reopened, 'Remove Block impact result').click()
  await reopened.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(panel(reopened)).not.toContainText('ha young forest')
  await choose(projectPicker(reopened), 'PG corridor')
  await expect(panel(reopened)).toContainText('ha young forest')
  const second = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })
  try {
    const mobile = await second.newPage()
    await mobile.goto(url)
    // A phone starts at the plan. The ways on and the defaults are in the Manage window.
    const tools = mobile.getByRole('link', { name: 'All tools', exact: true })
    await expect(projectPicker(mobile)).toBeVisible()
    await expect(tools).toHaveCount(0)
    await manage(mobile)
    await expect(tools).toBeVisible()
    await expect(button(mobile, 'New project')).toBeVisible()
    await expect(button(mobile, 'Change my defaults')).toBeVisible()
    const restore = mobile.getByLabel('Restore forestry backup')
    await restore.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
    await expect(mobile.getByRole('alert')).toContainText('backup')
    await restore.setInputFiles(path)
    await expect(projectPicker(mobile)).toContainText('PG corridor')
    await expect(panel(mobile)).toContainText('326.18 → 348.77 ha young forest')
    await expect(button(mobile, 'Planning report')).toBeVisible()
    expect(await mobile.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  } finally {
    await second.close()
  }
})

test('a second project cannot accept a pending check from the first', async ({ page, context }) => {
  await start(page, 'quesnel')
  await button(page, 'Watershed ECA').click()
  await expect(button(page, 'Use this block')).toBeVisible()
  const other = await context.newPage()
  await other.goto('/dev/forestry/')
  await manage(other)
  await button(other, 'Duplicate').click()
  await button(other, 'Save copy').click()
  await expect(projectPicker(other)).toContainText('copy')
  await button(page, 'Use this block').click()
  await expect(offer(page)).toContainText('This project, block or schedule changed')
  await button(page, 'Back to plan').click()
  await expect(projectPicker(page)).toContainText('copy')
})
