import { expect, test, type Page } from '@playwright/test'
import { openSection } from './plan-sections'
import { encode } from 'fast-png'
import { openStep, openTab, steps } from './step-tools'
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

/** The kept net area's record, behind its information button. */
async function keptWidth(page: Page) {
  await button(page, 'About net area').click()
  await expect(page.getByText('Main at 16 m wide')).toBeVisible()
  await page.keyboard.press('Escape')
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
  await openSection(page, 'Block')

  await tab(page, 'Net area').click()
  const act = (name: string) => steps(page, 'cutblocks').getByRole('button', { name, exact: true })
  await expect(page.getByRole('checkbox', { name: 'Main' })).toBeChecked({ timeout: 45_000 })
  const split = async (width: string) => {
    await page.getByLabel('Buffer each side (m)').fill(width)
    await act('Preview units').click()
    await act('Apply changes').click()
  }
  await split('8')
  await expect(offer(page)).toContainText(/Productive [\d.]+ ha of/)
  await tab(page, 'Plan').click()
  await expect(bar(page).getByRole('tab', { name: 'Net area, result kept' })).toBeVisible({ timeout: 45_000 })
  await expect(panel(page)).toContainText(/[\d.]+ ha productive/)
  await keptWidth(page)

  await tab(page, 'Net area').click()
  await expect(offer(page)).toContainText('Kept with this block.', { timeout: 45_000 })
  await split('10')
  await expect(button(page, 'Keep new result')).toBeVisible()
  await tab(page, 'Plan').click()
  await expect(page.getByText('The result you kept earlier stands.')).toBeVisible()
  await expect(panel(page)).toContainText(/[\d.]+ ha productive/, { timeout: 45_000 })
  await keptWidth(page)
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

  // The host redirects a tool's address to one with a slash, which drops what the tab was opened with.
  await page.goto('/dev/forestry/fuel-types/')
  await expect(tab(page, 'Fuels')).toHaveAttribute('aria-selected', 'true', { timeout: 45_000 })
  await expect(offer(page)).toBeVisible({ timeout: 45_000 })
  await expect.poll(() => page.evaluate(() => history.state?.usr?.forestryRequest?.tool)).toBe('fuel-types')
  await tab(page, 'Timber').click()
  await expect(page).toHaveURL(/timber-volume$/, { timeout: 45_000 })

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

const zoomShown = async (page: Page) =>
  Number((await page.getByTestId('workspace-map').innerText()).match(/z (\d+\.\d)/)?.[1])
const mapCanvas = (page: Page) => page.getByTestId('workspace-map').locator('canvas.maplibregl-canvas')

test('one map goes from tool to tool with its view, and separate tools have their own', async ({ page }) => {
  await start(page)
  await tab(page, 'Fuels').click()
  await expect(offer(page)).toBeVisible({ timeout: 45_000 })
  await expect(mapCanvas(page)).toBeVisible({ timeout: 45_000 })
  await mapCanvas(page).evaluate((canvas) => (canvas.dataset.first = 'yes'))
  // It opens on the province, then frames the block.
  await expect.poll(() => zoomShown(page)).toBeGreaterThan(13.1)
  await page.waitForTimeout(500)
  const opened = await zoomShown(page)
  await page.getByTestId('workspace-map').getByRole('button', { name: 'Zoom out' }).click()
  await expect.poll(() => zoomShown(page)).toBeCloseTo(opened - 1, 1)

  for (const name of ['Timber', 'THLB', 'Net area', 'Blocks', 'Legal', 'Fuels']) {
    await tab(page, name).click()
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true', { timeout: 45_000 })
    await expect(mapCanvas(page)).toBeVisible({ timeout: 45_000 })
    await expect(mapCanvas(page)).toHaveAttribute('data-first', 'yes')
    await expect.poll(() => zoomShown(page), name).toBeCloseTo(opened - 1, 1)
  }

  await button(page, 'Use separate tools').click()
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible({ timeout: 45_000 })
  await expect(page.getByTestId('workspace-map')).toHaveCount(0)
  await expect(page.locator('canvas[data-first]')).toHaveCount(0)
})

test('a road project starts for the block, and the same one opens again', async ({ page }) => {
  const flat = new Uint8Array(256 * 256 * 3)
  for (let i = 0; i < flat.length; i += 3) flat.set([131, 32, 0], i)
  const tile = Buffer.from(encode({ width: 256, height: 256, data: flat, channels: 3 }))
  await page.route('**/elevation-tiles-prod/terrarium/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: tile }),
  )
  await start(page)
  await tab(page, 'Roads').click()
  await expect(offer(page)).toContainText('Peg a road', { timeout: 60_000 })
  const projects = () =>
    page.evaluate(
      () =>
        new Promise<number>((done, fail) => {
          const open = indexedDB.open('pgmaps-forestry-roads-v1')
          open.onerror = () => fail(open.error)
          open.onsuccess = () => {
            const store = 'projects'
            const count = open.result.transaction(store).objectStore(store).count()
            count.onsuccess = () => {
              open.result.close()
              done(count.result)
            }
          }
        }),
    )
  await tab(page, 'Fuels').click()
  await expect(page).toHaveURL(/fuel-types$/, { timeout: 45_000 })
  const kept = await projects()
  await tab(page, 'Roads').click()
  await expect(offer(page)).toContainText('Peg a road', { timeout: 60_000 })
  await tab(page, 'Fuels').click()
  await expect(page).toHaveURL(/fuel-types$/, { timeout: 45_000 })
  expect(await projects()).toBe(kept)
})

test('a visual quality site starts for the block, but never over work of your own', async ({ page }) => {
  const scene = () =>
    page.evaluate(() => {
      const kept = JSON.parse(localStorage.getItem('pgmaps.forestry-visual-quality.v1') ?? '{}')
      return [kept.assessmentYear, kept.targets?.map((t: { name: string }) => t.name).join()].join(' ')
    })
  await start(page)
  await tab(page, 'Views').click()
  await expect(offer(page)).toContainText('Run visibility in step 3', { timeout: 60_000 })
  await expect.poll(scene).toBe('2030 Bench')
  // Nobody touched that site, so the next block gets one of its own.
  await choose(bar(page).getByLabel('Working block'), 'Flat')
  await expect.poll(scene, { timeout: 60_000 }).toBe('2032 Flat')

  await openTab(page, 'Simulate')
  await page.getByRole('spinbutton', { name: 'Assessment year', exact: true }).fill('2040')
  await page.keyboard.press('Tab')
  await expect.poll(scene).toBe('2040 Flat')
  await tab(page, 'Plan').click()
  await choose(bar(page).getByLabel('Working block'), 'Bench')
  await tab(page, 'Views').click()
  await expect(button(page, 'Add to scene')).toBeVisible({ timeout: 60_000 })
  await page.waitForTimeout(1500)
  expect(await scene()).toBe('2040 Flat')
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })
  test('one button names the block and its schedule, and changes both', async ({ page }) => {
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
    await page.goto('/dev/forestry/workspace')
    const both = bar(page).getByRole('button', { name: 'Block and schedule' })
    await expect(both).toContainText('Proposed · 2030', { timeout: 45_000 })
    const box = page.getByRole('dialog', { name: 'Block and schedule' })
    await both.click()
    await choose(box.getByLabel('Harvest schedule'), 'No further harvest')
    await expect(both).toContainText('No further harvest · not cut')
    await expect(box).toHaveCount(0)
    await both.click()
    await choose(box.getByLabel('Harvest schedule'), 'Proposed')
    await both.click()
    await choose(box.getByLabel('Working block'), 'Flat')
    await expect(both).toContainText('Flat')
    await expect(both).toContainText('Proposed · 2032')
  })
})
