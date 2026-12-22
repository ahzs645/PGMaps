import { expect, test, type Page } from '@playwright/test'
import { openStep, steps } from './step-tools'
import { openSection } from './plan-sections'

// Any starting point leads to the same plan: a block first, a road first, or a tool opened on its own.
test.use({ serviceWorkers: 'block' })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const act = (page: Page, name: string) => steps(page, 'cutblocks').getByRole('button', { name, exact: true })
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
const road = {
  name: 'Main',
  project: 'Bench access',
  geometry: {
    type: 'LineString',
    coordinates: [
      [-122.51, 53.9025],
      [-122.49, 53.9025],
    ],
  },
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(150_000)
  await page.route(/^https:/, (route) => route.abort())
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
})

async function importBlock(page: Page) {
  await page.goto('/dev/forestry/')
  await button(page, 'Draw or import blocks').click({ timeout: 45_000 })
  await page.locator('input[aria-label="Import blocks"]').setInputFiles({
    name: 'bench.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from(
      JSON.stringify({ type: 'Feature', properties: { name: 'Bench', year: 2030 }, geometry: square(-122.5, 53.9) }),
    ),
  })
  await expect(page.getByTestId('block-planning-steps')).toContainText('Bench')
  await button(page, 'Block checks').click()
  await expect(panel(page)).toContainText('Harvest in 2030')
}

/** What Road design sends, as the browser holds it. */
async function sendDesign(page: Page, blocks: object[]) {
  await page.evaluate((design) => history.replaceState({ ...history.state, usr: { arrivingDesign: design } }, ''), {
    source: 'Road design · Bench access',
    road,
    blocks,
  })
  await page.reload()
  await expect(page.getByRole('region', { name: 'Add to your plan' })).toBeVisible({ timeout: 45_000 })
}

test('a block takes a road, splits into net area and returns from the editor as itself', async ({ page }) => {
  await importBlock(page)
  await sendDesign(page, [])
  await button(page, 'Add to plan').click()
  await expect(page.getByRole('region', { name: 'Add to your plan' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Project roads' })).toContainText('Used by Bench')
  await openSection(page, 'Rules')
  const access = page.getByRole('listitem', { name: 'Ground lost to roads' })
  await expect(access).toContainText('To settle')
  await openSection(page, 'Roads')
  await page.getByLabel('Width of Main (m)').fill('16')
  await button(page, 'Save width').click()
  await openSection(page, 'Rules')
  await expect(access).toContainText('Meets')
  await access.getByRole('button').click()
  const rule = page.getByRole('dialog', { name: 'Ground lost to roads' })
  await expect(rule).toContainText('at 16 m wide. The limit is 7%, or ')
  await page.keyboard.press('Escape')
  await expect(rule).toHaveCount(0)
  await openSection(page, 'Block')

  await button(page, 'Net area').click()
  await button(page, 'Open block here').click({ timeout: 45_000 })
  await expect(page.getByRole('checkbox', { name: 'Main' })).toBeChecked()
  await expect(page.getByLabel('Buffer each side (m)')).toHaveValue('8')
  await act(page, 'Preview units').click()
  await act(page, 'Apply changes').click()
  await expect(offer(page)).toContainText(/Productive [\d.]+ ha of/)
  await button(page, 'Keep & return').click()
  await expect(panel(page)).toContainText(/[\d.]+ ha productive/, { timeout: 45_000 })
  await button(page, 'About net area').click()
  await expect(page.getByText('Main at 16 m wide')).toBeVisible()
  await page.keyboard.press('Escape')

  await button(page, 'Reshape or split').click()
  await expect(page.getByText('Opened from your plan')).toBeVisible({ timeout: 45_000 })
  await openStep(page, 'cutblocks', 'Review')
  await button(page, 'Schedule selected block').click()
  await expect(page.getByRole('region', { name: 'Candidate block', exact: true })).toContainText(
    'Already in this plan as Bench',
    { timeout: 45_000 },
  )
})

test('a road can wait for its block, and arrive with one', async ({ page }) => {
  await page.goto('/dev/forestry/')
  await expect(panel(page)).toContainText('What do you have so far?', { timeout: 45_000 })
  await sendDesign(page, [])
  await button(page, 'Add to plan').click()
  await expect(page.getByRole('region', { name: 'Project roads' })).toContainText('Main')
  await expect(button(page, 'Draw a block beside the road')).toBeVisible()
  await sendDesign(page, [{ name: 'Beside', geometry: square(-122.502, 53.9) }])
  await button(page, 'Add to plan').click()
  await expect(page.getByRole('region', { name: 'Project roads' })).toContainText('Used by Beside')
  await page.reload()
  await expect(page.getByRole('region', { name: 'Project roads' })).toContainText('Used by Beside', { timeout: 45_000 })
})

test('a tool opened on its own offers the plan, and the law links open their section', async ({ page }) => {
  await importBlock(page)
  await page.goto('/dev/forestry/timber-volume')
  await expect(page.getByRole('region', { name: 'Forestry plan' })).toContainText('Bench', { timeout: 45_000 })
  await button(page, 'Work on this block').click()
  await expect(button(page, 'Estimate volume')).toBeVisible({ timeout: 45_000 })
  await button(page, 'Back to plan').click()
  await openSection(page, 'Rules')
  await expect(panel(page)).toContainText('Not identified')
  await button(page, 'Review forest stewardship plan').click()
  await expect(button(page, 'Read the units over this block')).toBeInViewport({ timeout: 45_000 })
})

test('a split block returns as a revision of itself and one new block', async ({ page }) => {
  await importBlock(page)
  await button(page, 'Reshape or split').click()
  await expect(page.getByText('Opened from your plan')).toBeVisible({ timeout: 45_000 })
  const map = page.locator('canvas.maplibregl-canvas')
  const area = (await map.boundingBox())!
  const point = (x: number, y: number) => map.click({ position: { x: area.width * x, y: area.height * y } })
  await openStep(page, 'cutblocks', 'Blocks')
  await act(page, 'Draw temporary line').click()
  await expect(map).toHaveCSS('cursor', 'crosshair')
  await point(0.03, 0.35)
  await point(0.85, 0.35)
  await act(page, 'Finish (2)').click()
  await act(page, 'Split block').click()
  await page.getByLabel('Second block ID').fill('Bench south')
  await act(page, 'Review pieces').click()
  await act(page, 'Apply changes').click()
  await openStep(page, 'cutblocks', 'Review')
  await button(page, 'Send all 2 blocks to the plan').click()
  const arriving = page.getByRole('region', { name: /^Candidate block/ })
  await expect(arriving).toContainText('Bench south', { timeout: 45_000 })
  await expect(arriving).toContainText('New boundary for Bench')
  await arriving.getByRole('button', { name: 'Update plan' }).click()
  await button(page, 'Block checks').click()
  await expect(panel(page)).toContainText('2 blocks', { timeout: 45_000 })
  await openSection(page, 'All blocks')
  await expect(page.getByRole('heading', { name: /^All blocks/ })).toBeVisible()
})
