import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { openWorkbench } from './road-workbench'
import { chooseExport } from './road-files'
import { withFillerLayers } from '../../src/lib/styleExchange/gq/testdata/largeRegistry'

test.use({ serviceWorkers: 'block', actionTimeout: 15_000, viewport: { width: 1512, height: 982 } })
test.setTimeout(180_000)

const GQ = 'https://raw.githubusercontent.com/NewGraphEnvironment/gq/**'
const registry = readFileSync(new URL('../../src/lib/styleExchange/gq/testdata/reg_main_excerpt.json', import.meta.url))
/** `GQ_LIVE=1` reads the real pinned registry from GitHub instead of the committed excerpt. */
const live = process.env.GQ_LIVE === '1'
const shots = process.env.PGMAPS_SHOTS_DIR

async function openStyles(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await openWorkbench(page, '/dev/forestry/road-design?example=training')
  await expect(page.getByTestId('road-map-ready')).toHaveAttribute('data-ready', 'true')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const dialog = page.getByTestId('road-files-dialog')
  await chooseExport(page, 'QGIS project')
  await dialog.getByRole('button', { name: 'Styles', exact: true }).click()
  return { panel: dialog.getByTestId('road-style-library'), errors }
}

test('New Graph field-project styles load from gq and draw streams and roads', async ({ page }) => {
  const asked: string[] = []
  await page.route(GQ, async (route) => {
    asked.push(route.request().url())
    if (live) return route.continue()
    return route.fulfill({ body: registry, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' } })
  })
  const { panel, errors } = await openStyles(page)

  await panel.getByRole('button', { name: 'New Graph styles' }).click()
  const found = panel.getByRole('list', { name: 'Symbols found in the file', exact: true })
  await expect(found).toBeVisible()
  expect(asked).toHaveLength(1)
  expect(asked[0]).toMatch(/\/gq\/[0-9a-f]{40}\/inst\/registry\/reg_main\.json$/)
  await expect(found.getByText('Roads FTEN: Forest Service Road', { exact: true })).toBeVisible()
  await expect(found.getByText('Streams all: Stream', { exact: true })).toBeVisible()
  // What the registry could not draw is listed, not dropped.
  await expect(panel.getByText('Parts not read')).toBeVisible()
  if (shots) await panel.screenshot({ path: `${shots}/gq-offer.png` })

  // Only the symbols that draw streams and roads are ticked: the whole registry is over the library's 200.
  await panel.getByRole('button', { name: 'Save 3 to library', exact: true }).click()
  await panel.getByRole('button', { name: 'Draw streams and roads with them' }).click()
  await expect(panel.getByText('Streams and roads now draw with the New Graph field-project styles.')).toBeVisible()
  for (const [feature, style] of [
    ['Streams', 'Streams all: Stream'],
    ['Forest service roads', 'Roads FTEN: Forest Service Road'],
    ['Existing roads', 'Roads FTEN: Road Permit / Special Use Permit'],
  ])
    await expect(panel.getByRole('combobox', { name: `Style for ${feature}`, exact: true })).toContainText(style)
  // Features gq has no style for keep PGMaps' own symbols.
  await expect(panel.getByRole('combobox', { name: 'Style for Culverts', exact: true })).toContainText('PGMaps symbol')
  if (shots) await panel.screenshot({ path: `${shots}/gq-assigned.png` })

  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('pgmaps.forestryRoads.styleLibrary')!))
  expect(Object.keys(stored.roles).sort()).toEqual(['existingRoad', 'fsr', 'stream'])
  expect(errors).toEqual([])
})

test('an unreachable GitHub is reported and the library is left as it was', async ({ page }) => {
  await page.route(GQ, (route) => route.abort('internetdisconnected'))
  const { panel, errors } = await openStyles(page)
  await panel.getByRole('button', { name: 'New Graph styles' }).click()
  await expect(panel.getByRole('alert')).toContainText('GitHub could not be reached')
  await expect(panel.getByText('No styles saved yet.')).toBeVisible()
  expect(errors).toEqual([])
})

test('a registry as large as the live one saves its stream and road styles and draws with them', async ({ page }) => {
  // 215 layers, over 200 symbols: the live registry's size, which the library could not hold whole.
  const large = withFillerLayers(registry.toString('utf8'), 200)
  await page.route(GQ, (route) =>
    route.fulfill({ body: large, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' } }),
  )
  const { panel, errors } = await openStyles(page)
  await panel.getByRole('button', { name: 'New Graph styles' }).click()
  const found = panel.getByRole('list', { name: 'Symbols found in the file', exact: true })
  await expect(found.getByRole('checkbox')).not.toHaveCount(0)
  expect(await found.getByRole('checkbox').count()).toBeGreaterThan(200)
  await expect(found.getByRole('checkbox', { checked: true })).toHaveCount(3)
  // The panel fits its column: a long list does not widen it.
  const fits = await panel.evaluate((el) => el.parentElement!.scrollWidth <= el.parentElement!.clientWidth + 1)
  expect(fits).toBe(true)
  await panel.getByRole('button', { name: 'Save 3 to library', exact: true }).click()
  await expect(panel.getByRole('alert')).toHaveCount(0)
  await panel.getByRole('button', { name: 'Draw streams and roads with them' }).click()
  await expect(panel.getByText('Streams and roads now draw with the New Graph field-project styles.')).toBeVisible()
  await expect(panel.getByRole('combobox', { name: 'Style for Streams', exact: true })).toContainText(
    'Streams all: Stream',
  )
  if (shots) await page.screenshot({ path: `${shots}/13-gq-fixed.png` })
  expect(errors).toEqual([])
})
