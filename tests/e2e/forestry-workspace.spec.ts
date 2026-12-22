import { expect, test, type Page } from '@playwright/test'
import { openStep, steps } from './step-tools'
import { choose, selectedLabel } from './styled-select'

// The combined workspace is the same tools behind one bar: the block follows, and work is saved on the way.
test.use({ serviceWorkers: 'block' })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const bar = (page: Page) => page.getByTestId('forestry-workspace')
const tab = (page: Page, name: string) => bar(page).getByRole('tab', { name: new RegExp(`^${name}`) })
const panel = (page: Page) => page.getByRole('region', { name: 'Block plan', exact: true })
const offer = (page: Page) => page.getByRole('region', { name: 'Block from your plan' })
const square = (x: number, y: number, size = 0.005) => ({
  type: 'Polygon',
  coordinates: [
    [
      [x, y],
      [x + size, y],
      [x + size, y + size],
      [x, y + size],
      [x, y],
    ],
  ],
})
const blocks = [
  { type: 'Feature', properties: { name: 'Bench', year: 2030 }, geometry: square(-122.5, 53.9) },
  { type: 'Feature', properties: { name: 'Flat', year: 2032 }, geometry: square(-122.47, 53.9) },
]

test.beforeEach(async ({ page }) => {
  test.setTimeout(150_000)
  await page.route(/^https:/, (route) => route.abort())
  await page.route(/basemaps\.cartocdn\.com\/gl\//, (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
})

async function start(page: Page) {
  await page.goto('/dev/forestry/')
  await button(page, 'Draw or import blocks').click({ timeout: 45_000 })
  await page.locator('input[aria-label="Import blocks"]').setInputFiles({
    name: 'blocks.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from(JSON.stringify({ type: 'FeatureCollection', features: blocks })),
  })
  await expect(page.getByTestId('block-planning-steps')).toContainText('Bench')
  await button(page, 'Block checks').click()
  await expect(panel(page)).toContainText('Harvest in 2030')
  await expect(bar(page)).toHaveCount(0)
  await page.getByRole('link', { name: 'Open the combined workspace' }).click()
  await expect(bar(page).getByLabel('Working block')).toHaveText('Bench', { timeout: 45_000 })
}

test('a result is kept on the way out, and only a press replaces it', async ({ page }) => {
  await start(page)
  await page.evaluate((design) => history.replaceState({ ...history.state, usr: { arrivingDesign: design } }, ''), {
    source: 'Road design · Bench access',
    road: {
      name: 'Main',
      project: 'Bench access',
      geometry: {
        type: 'LineString',
        coordinates: [
          [-122.51, 53.9025],
          [-122.49, 53.9025],
        ],
      },
    },
    blocks: [],
  })
  await page.reload()
  await button(page, 'Add to plan').click({ timeout: 45_000 })
  await expect(page.getByRole('region', { name: 'Project roads' })).toContainText('Used by Bench')

  await tab(page, 'Net area').click()
  const act = (name: string) => steps(page, 'cutblocks').getByRole('button', { name, exact: true })
  await expect(page.getByRole('checkbox', { name: 'Main' })).toBeChecked({ timeout: 45_000 })
  const split = async (width: string) => {
    await page.getByLabel('Buffer each side (m)').fill(width)
    await act('Preview units').click()
    await act('Apply changes').click()
  }
  await split('8')
  await expect(offer(page)).toContainText('permanent access')
  await tab(page, 'Plan').click()
  await expect(bar(page).getByRole('tab', { name: 'Net area, result kept' })).toBeVisible({ timeout: 45_000 })
  await expect(panel(page)).toContainText('Main at 16 m wide')

  await tab(page, 'Net area').click()
  await expect(offer(page)).toContainText('Kept with this block.', { timeout: 45_000 })
  await split('10')
  await expect(button(page, 'Keep new result')).toBeVisible()
  await tab(page, 'Plan').click()
  await expect(page.getByText('The result you kept earlier stands.')).toBeVisible()
  await expect(panel(page)).toContainText('Main at 16 m wide', { timeout: 45_000 })
})

test('the block and schedule follow through every tab, and leaving changes nothing', async ({ page }) => {
  await start(page)
  await choose(bar(page).getByLabel('Working block'), 'Flat')
  await expect(panel(page)).toContainText('Harvest in 2032')
  for (const [name, path] of [
    ['Blocks', 'block-planning'],
    ['Timber', 'timber-volume'],
    ['THLB', 'thlb-impact'],
    ['Watershed', 'eca'],
    ['Fuels', 'fuel-types'],
    ['Legal', 'block-planning'],
  ]) {
    await tab(page, name).click()
    await expect(page).toHaveURL(new RegExp(`/dev/forestry/${path}$`), { timeout: 45_000 })
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true', { timeout: 45_000 })
    expect(await selectedLabel(bar(page).getByLabel('Working block'))).toBe('Flat')
  }
  await expect(page.getByTestId('block-planning-steps')).toContainText('Flat')

  // Chosen in the planner itself, it is what the next tool opens on.
  await choose(bar(page).getByLabel('Working block'), 'Bench')
  await expect(page.getByTestId('block-planning-steps')).toContainText('Bench')
  await tab(page, 'Timber').click()
  await expect(offer(page)).toBeVisible({ timeout: 45_000 })
  await page.reload()
  await expect(bar(page).getByLabel('Working block')).toHaveText('Bench', { timeout: 45_000 })

  // Nothing is cut under this schedule, so there is nothing to estimate.
  await choose(bar(page).getByLabel('Harvest schedule'), 'No further harvest')
  await expect(tab(page, 'Plan')).toHaveAttribute('aria-selected', 'true', { timeout: 45_000 })
  await tab(page, 'Timber').click()
  await expect(page).toHaveURL(/timber-volume$/)
  await button(page, 'Use separate tools').click()
  await expect(bar(page)).toHaveCount(0)
  await expect(page).toHaveURL(/timber-volume$/)
  await page.goto('/dev/forestry/')
  await expect(page.getByRole('heading', { name: 'Forestry tools' })).toBeVisible({ timeout: 45_000 })
})

test('an edit made a moment before switching is saved, and a clash is never dropped quietly', async ({
  page,
  context,
}) => {
  await start(page)
  await tab(page, 'Blocks').click()
  const name = page.getByLabel('Name', { exact: true })
  await name.fill('Upper bench', { timeout: 45_000 })
  await tab(page, 'Plan').click()
  await expect(bar(page).getByLabel('Working block')).toHaveText('Upper bench', { timeout: 45_000 })

  await tab(page, 'Blocks').click()
  await expect(name).toHaveValue('Upper bench', { timeout: 45_000 })
  const other = await context.newPage()
  await other.route(/^https:/, (route) => route.abort())
  await other.goto('/dev/forestry/block-planning')
  await expect(other.getByTestId('block-planning-steps')).toBeAttached({ timeout: 45_000 })
  await openStep(other, 'block-planning', 'Blocks')
  await other.getByLabel('Name', { exact: true }).fill('From the other tab', { timeout: 45_000 })
  await other.keyboard.press('Tab')
  await expect(bar(page).getByLabel('Working block')).toHaveText('From the other tab', { timeout: 45_000 })
  await name.fill('From this tab')
  await tab(page, 'Plan').click()
  await expect(bar(page).getByRole('alert')).toBeVisible()
  await button(page, 'Stay here').click()
  await expect(name).toHaveValue('From this tab')
  await tab(page, 'Plan').click()
  await button(page, 'Leave without saving').click()
  await expect(panel(page)).toContainText('From the other tab', { timeout: 45_000 })
})

test('it opens from its own address before there is a block', async ({ page }) => {
  await page.goto('/dev/forestry/workspace')
  await expect(bar(page)).toContainText('no blocks yet', { timeout: 45_000 })
  await tab(page, 'Timber').click()
  await expect(page).toHaveURL(/timber-volume$/)
  await tab(page, 'Blocks').click()
  await expect(page.getByTestId('block-planning-steps')).toBeVisible({ timeout: 45_000 })
})
