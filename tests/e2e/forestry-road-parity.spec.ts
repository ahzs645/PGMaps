import { openWorkbench, selectWorkbench } from './road-workbench'
import JSZip from 'jszip'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { lasFile } from './road-fixtures'
import { expandRoadSection, openRoadPanel } from './road-sidebar'
import { dialogsClosed } from './road-dialogs'
import { choose, optionLabels } from './styled-select'
import { chooseExport } from './road-files'

test.use({ serviceWorkers: 'block', actionTimeout: 15_000, viewport: { width: 1512, height: 982 } })
test.setTimeout(120_000)

async function prepare(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await openWorkbench(page, '/dev/forestry/road-design?example=training')
  await expect(page.getByRole('heading', { name: 'Forest road design', exact: true })).toBeVisible()
  await expect(page.getByTestId('road-map-ready')).toHaveAttribute('data-ready', 'true')
  await expect(page.getByTestId('road-profile-chart').locator('path[stroke="#a07845"]')).not.toHaveAttribute('d', '')
  return errors
}
async function download(page: Page, button: Locator) {
  const pending = page.waitForEvent('download')
  await button.click()
  const result = await pending
  const chunks: Buffer[] = []
  for await (const chunk of (await result.createReadStream())!) chunks.push(Buffer.from(chunk))
  const bytes = Buffer.concat(chunks)
  return { name: result.suggestedFilename(), text: bytes.toString('utf8'), bytes }
}
async function estimate(page: Page) {
  await page.getByRole('button', { name: 'Show how the covered estimate is calculated', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Covered estimate', exact: true })
  const text = await dialog.getByTestId('road-cost-total').innerText()
  expect(text).toMatch(/\d/)
  const value = Number(text.replace(/[^0-9.-]/g, ''))
  expect(Number.isFinite(value)).toBe(true)
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await dialogsClosed(page)
  return value
}
const roads = (page: Page) => page.getByRole('combobox', { name: 'Active road', exact: true })
const roadCount = async (page: Page) => (await optionLabels(roads(page))).length

test('vertical standards, control points and the profile optimizer', async ({ page }) => {
  const errors = await prepare(page)
  await expandRoadSection(page, 'road-vertical-standards')
  await page.getByLabel('Min sag K', { exact: true }).fill('4')
  await page.getByLabel('Min crest K', { exact: true }).fill('4')
  await page.getByLabel('Min sag K', { exact: true }).press('Tab')
  // A control at the selected station draws on the profile with its tolerance.
  await openRoadPanel(page, 'Control points')
  await page.getByRole('button', { name: 'Control at selected station', exact: true }).click()
  await expect(page.getByTestId('road-profile-chart').locator('[data-vertical-control]')).toHaveCount(1)

  const before = await estimate(page)
  const count = await roadCount(page)
  await openRoadPanel(page, 'Optimize vertical profile')
  for (const side of ['Below (m)', 'Above (m)']) {
    await page.getByLabel(side, { exact: true }).fill('12')
    await page.getByLabel(side, { exact: true }).press('Tab')
  }
  await page.getByLabel('Tie both ends to ground', { exact: true }).uncheck()
  await page.getByRole('button', { name: 'Optimize profile (K 4)', exact: true }).click()
  await expect.poll(() => roadCount(page)).toBe(count + 1)
  await expect(page.getByRole('combobox', { name: 'Active road', exact: true })).toHaveText(/optimized profile/)
  await expect.poll(() => estimate(page)).toBeLessThan(before)
  // The optimized profile meets the standards and the control it was given.
  await expect(page.getByTestId('road-vertical-checks-pass')).toBeVisible()
  await expect(page.getByTestId('road-vertical-checks')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('bulk curves, ranked route alternatives and design exports', async ({ page }) => {
  const errors = await prepare(page)
  await openRoadPanel(page, 'Horizontal points')
  await page.getByRole('button', { name: 'Best fit every corner', exact: true }).click()
  await expect(page.getByTestId('road-workspace-header').getByRole('status')).toContainText(/Set \d+ curves?/)

  const count = await roadCount(page)
  await expandRoadSection(page, 'road-route-tools')
  await page.getByLabel('Alternatives', { exact: true }).fill('3')
  await page.getByLabel('Alternatives', { exact: true }).press('Tab')
  await page.getByRole('button', { name: 'Suggest terrain-cost alternatives', exact: true }).click()
  await expect.poll(() => roadCount(page)).toBeGreaterThan(count + 1)
  await expect(page.getByRole('combobox', { name: 'Active road', exact: true })).toHaveText(/terrain-cost route 1/)
  // The search's own score is beside the routes it found, not in their names.
  await expect(page.getByTestId('road-route-alternatives')).toContainText(/\$[\d,]+/)
  await choose(page.getByRole('combobox', { name: 'Active road', exact: true }), { index: count - 1 })

  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const xml = await download(page, await chooseExport(page, 'LandXML alignment'))
  expect(xml.name).toMatch(/\.xml$/)
  expect(xml.text).toContain('<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2"')
  expect(xml.text).toMatch(/<CoordinateSystem epsgCode="326\d\d"/)
  expect(xml.text).toContain('<CrossSect sta="0.000">')
  const stakes = await download(page, await chooseExport(page, 'Stakeout'))
  expect(stakes.text.split('\n')[0]).toBe(
    'point,station_m,code,offset_m,easting,northing,elevation_m,ground_m,cut_fill_m,epsg',
  )
  expect(stakes.text).toContain(',left-catch,')
  const report = await download(page, await chooseExport(page, 'Report HTML'))
  expect(report.text).toContain('Cross-sections · every 20 m')
  expect(errors).toEqual([])
})

test('station table interval and columns, saved layouts and cost coverage', async ({ page }) => {
  const errors = await prepare(page)
  await choose(page.getByRole('combobox', { name: 'Road detail view', exact: true }), { label: 'Stations' })
  const table = page.getByTestId('road-station-table')
  const all = await table.locator('tbody tr').count()
  await page.getByRole('button', { name: 'Filter stations', exact: true }).click()
  await choose(page.getByLabel('Station table reporting interval', { exact: true }), '100')
  await expect.poll(() => table.locator('tbody tr').count()).toBeLessThan(all / 5)
  await expect(table.locator('tfoot')).toContainText('Cum. tot.')
  await page.keyboard.press('Escape')
  // The setting in force stays visible beside the closed button and clears from there.
  await expect(page.getByRole('button', { name: 'Filter stations, 1 active', exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Report every station', exact: true }).click()
  await expect.poll(() => table.locator('tbody tr').count()).toBe(all)
  await page.getByRole('button', { name: 'Choose columns', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Mass', exact: true }).check()
  await expect(table.locator('thead')).toContainText('Mass')
  await page.keyboard.press('Escape')

  const picker = page.getByTestId('road-workspace-header').getByRole('combobox', { name: 'Road view layout' })
  await choose(picker, { label: 'Save or manage layouts…' })
  const dialog = page.getByTestId('road-layouts-dialog')
  await dialog.getByLabel('Name for the current layout').fill('Wide plan')
  await dialog.getByRole('button', { name: 'Save current layout', exact: true }).click()
  await expect(picker).toHaveText(/Wide plan/)
  await page.reload()
  await selectWorkbench(page)
  await expect(page.getByTestId('road-profile-chart')).toBeVisible()
  await expect(picker).toHaveText(/Wide plan/)

  await page.getByRole('button', { name: 'Show how the covered estimate is calculated', exact: true }).click()
  await expect(page.getByTestId('road-cost-calculation').locator('tfoot')).toContainText(/\d+\.\d% complete sections/)
  await expect(page.getByTestId('road-haul-cost-graph')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('shapefile and plot book exports, template components, spirals and LAS terrain', async ({ page }) => {
  const errors = await prepare(page)
  // Bulk curves, then spirals on every curve.
  await openRoadPanel(page, 'Horizontal points')
  await page.getByRole('button', { name: 'Best fit every corner', exact: true }).click()
  await page.getByLabel('Spirals (m)', { exact: true }).fill('15')
  await page.getByLabel('Spirals (m)', { exact: true }).press('Tab')
  await page.getByRole('button', { name: 'Set spirals on every curve', exact: true }).click()
  await expect(page.getByTestId('road-workspace-header').getByRole('status')).toContainText('Set 15 m spirals')

  const workflow = page.getByRole('tablist', { name: 'Road workflow', exact: true })
  await workflow.getByRole('tab', { name: 'Section' }).click()
  await openRoadPanel(page, 'Template components')
  const tree = page.getByTestId('road-template-components')
  await tree.getByRole('button', { name: 'Right ditch', exact: true }).click()
  await tree.getByLabel(/^Bottom width \(m\)/).fill('0.4')
  await tree.getByLabel(/^Bottom width \(m\)/).press('Tab')
  await expect(tree.getByRole('button', { name: 'Use base value', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const zip = await download(page, await chooseExport(page, 'Shapefile'))
  expect(zip.name).toMatch(/-shapefiles\.zip$/)
  const archive = await JSZip.loadAsync(zip.bytes)
  expect(Object.keys(archive.files)).toEqual(
    expect.arrayContaining(['road_centrelines.shp', 'road_centrelines.dbf', 'road_stations.shp', 'road_stations.prj']),
  )
  const book = await download(page, await chooseExport(page, 'Plot book HTML'))
  expect(book.text.match(/<section class="sheet">/g)!.length).toBeGreaterThan(1)
  expect(book.text).toContain('Mass haul (m³)')

  await page
    .getByRole('dialog', { name: 'Save & export', exact: true })
    .getByRole('button', { name: 'Close', exact: true })
    .click()
  await dialogsClosed(page)
  await workflow.getByRole('tab', { name: 'Terrain' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Import GeoTIFF, LAS, LAZ or RoadEng', exact: true }).click()
  await (await chooser).setFiles({ name: 'ground.las', mimeType: 'application/octet-stream', buffer: lasFile() })
  await expect(page.getByTestId('road-workspace-header').getByRole('status')).toContainText('points are ground')
  // Imported LiDAR is not a warning, so the header carries no terrain badge.
  await expect(page.getByTestId('road-planning-basis')).toHaveCount(0)
  expect(errors).toEqual([])
})
