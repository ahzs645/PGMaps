import { blockInterior } from '../../src/pages/dev-forestry-roads/blockAccess'
import { openWorkbench } from './road-workbench'
import { expect, test, type Page } from '@playwright/test'
import {
  createFullCostTrainingProject,
  fullCostTrainingCoordinate,
} from '../../src/pages/dev-forestry-roads/trainingFullCostScenario'
import type { RoadProject } from '../../src/pages/dev-forestry-roads/types'
import { expandRoadSection, openRoadPanel } from './road-sidebar'
import { choose, optionLabels } from './styled-select'

test.use({ serviceWorkers: 'block', actionTimeout: 15_000, viewport: { width: 1512, height: 982 } })
test.setTimeout(240_000)

async function openProject(page: Page, project: RoadProject) {
  const pending = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await (
    await pending
  ).setFiles({
    name: 'block-access.road.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  })
  if (project.designPlaceholderId) {
    await expect(page.getByTestId('road-station-controller-idle')).toBeVisible({ timeout: 60_000 })
    return
  }
  await expect(page.getByLabel('Active road', { exact: true })).toHaveAttribute(
    'data-value',
    project.activeAlignmentId,
    {
      timeout: 60_000,
    },
  )
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled({ timeout: 60_000 })
}

async function prepare(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await openWorkbench(page, '/dev/forestry/road-design?example=training')
  await expect(page.getByTestId('road-map-ready')).toHaveAttribute('data-ready', 'true')
  await openProject(page, createFullCostTrainingProject())
  await page.getByRole('tab', { name: 'Design', exact: true }).click()
  await expandRoadSection(page, 'road-route-tools')
  return errors
}

test('grades by haul direction are set in the search tools and saved with the project', async ({ page }) => {
  const errors = await prepare(page)
  const haul = page.getByTestId('road-haul-grades')
  const direction = haul.getByRole('combobox', { name: 'Loaded haul direction', exact: true })
  await expect(haul.getByLabel('Empty uphill %', { exact: true })).toHaveCount(0)
  await choose(direction, 'end-to-start')
  await haul.getByLabel('Loaded uphill %', { exact: true }).fill('8')
  await haul.getByLabel('Loaded uphill %', { exact: true }).press('Tab')
  await haul.getByLabel('Empty uphill %', { exact: true }).fill('16')
  await haul.getByLabel('Empty uphill %', { exact: true }).press('Tab')

  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('button', { name: 'Save project JSON', exact: true }).click()
  const saved = JSON.parse(await (await pending).createReadStream().then((stream) => readAll(stream!))) as RoadProject
  expect(saved.routeSearch?.haulGrades).toEqual({
    loadedDirection: 'end-to-start',
    maxLoadedUphillPercent: 8,
    maxLoadedDownhillPercent: null,
    maxEmptyUphillPercent: 16,
  })
  await page
    .getByRole('dialog', { name: 'Save & export', exact: true })
    .getByRole('button', { name: 'Close', exact: true })
    .click()
  await choose(direction, 'off')
  await expect(haul.getByLabel('Empty uphill %', { exact: true })).toHaveCount(0)
  expect(errors).toEqual([])
})

async function openAccess(page: Page) {
  await openRoadPanel(page, 'Access from FSR')
  return page.getByTestId('road-access-review')
}

test('a planned block is compared from its nearest FSRs by goal, and the chosen variant becomes a road', async ({
  page,
}, info) => {
  const errors = await prepare(page)
  const panel = await openAccess(page)
  await expect(panel.getByRole('combobox', { name: 'Harvest block', exact: true })).toBeVisible()
  // Two FSRs and two goals keep the run short; every variant is still listed by its start.
  await choose(panel.getByRole('combobox', { name: 'FSRs to try', exact: true }), '2')
  const goals = panel.getByRole('group', { name: 'Access goals', exact: true })
  for (const goal of ['Gentlest', 'Fewest drainage issues'])
    await goals.getByRole('button', { name: goal, exact: true }).click()
  // The snapped junctions show before anything runs.
  await expect(panel).toContainText(/Joins .+ \(\d/)
  await panel.getByRole('button', { name: 'Compare access routes', exact: true }).click()

  const routes = page.getByRole('radiogroup', { name: 'Access routes', exact: true })
  const options = routes.getByRole('radio')
  await expect(options.first()).toBeVisible({ timeout: 180_000 })
  await expect(routes.getByRole('radio', { checked: true })).toHaveCount(1)
  await expect(options.first()).toContainText(/ground ↑ [\d.—%]+ loaded, [\d.—%]+ empty/)
  // The overall leader of each goal is starred across every start.
  await expect(routes).toContainText('★ Lowest cost')
  await expect(page.getByTestId('workspace-toast-error')).toHaveCount(0)
  // Arrow keys move through the variants.
  const checked = routes.getByRole('radio', { checked: true })
  const first = await checked.getAttribute('data-access-row')
  await checked.focus()
  await page.keyboard.press('ArrowDown')
  if ((await options.count()) > 1) await expect(checked).not.toHaveAttribute('data-access-row', first!)
  await page.screenshot({ path: info.outputPath('access-review.png') })

  const start =
    (await routes
      .getByRole('radio', { checked: true })
      .locator('xpath=..')
      .locator('[title]')
      .first()
      .getAttribute('title')) ?? ''
  const roads = page.getByLabel('Active road', { exact: true })
  const before = (await optionLabels(roads)).length
  await panel.getByRole('button', { name: 'Add as road', exact: true }).click()
  await expect.poll(async () => (await optionLabels(roads)).length).toBe(before + 1)
  await expect(roads).toContainText(start)
  await expect(roads).toContainText('→')
  expect(errors).toEqual([])
})

test('an end picked on the plan shows the junctions it would start from', async ({ page }) => {
  const errors = await prepare(page)
  const panel = await openAccess(page)
  await panel
    .getByRole('group', { name: 'Access end', exact: true })
    .getByRole('button', { name: 'Point on plan' })
    .click()
  await panel.getByRole('button', { name: 'Pick end on plan', exact: true }).click()
  const box = (await page.getByTestId('road-plan-view').locator('canvas').first().boundingBox())!
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.6)
  await expect(panel.getByRole('button', { name: 'Move end', exact: true })).toBeVisible()
  await expect(panel).toContainText(/Joins .+ \(\d/)
  // The end and each junction are labelled on the plan.
  await expect(page.getByTestId('road-plan-view').getByText('End', { exact: true })).toBeVisible()
  await expect(page.getByTestId('road-plan-view').getByText(/^Start 1 · /)).toBeVisible()
  expect(errors).toEqual([])
})

test('Draw block adds a harvest block rather than an avoidance area', async ({ page }) => {
  const errors = await prepare(page)
  const panel = await openAccess(page)
  const blocks = panel.getByRole('combobox', { name: 'Harvest block', exact: true })
  const before = (await optionLabels(blocks)).length
  await panel.getByRole('button', { name: 'Draw block', exact: true }).click()
  await expect(page.getByTestId('pegging-feedback')).toContainText('Draw harvest block')
  const box = (await page.getByTestId('road-plan-view').locator('canvas').first().boundingBox())!
  for (const [x, y] of [
    [0.4, 0.4],
    [0.55, 0.4],
    [0.55, 0.55],
  ])
    await page.mouse.click(box.x + box.width * x, box.y + box.height * y)
  await page.getByRole('button', { name: 'Finish block', exact: true }).click()
  await expect.poll(async () => (await optionLabels(blocks)).length).toBe(before + 1)
  // Planned blocks are listed first, so the drawn one sits among them.
  await expect(blocks).toContainText(/Harvest block \d+/)
  expect(errors).toEqual([])
})

async function readAll(stream: NodeJS.ReadableStream) {
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer))
  return Buffer.concat(chunks).toString('utf8')
}

async function ribbonPlanner(page: Page, overHost = false) {
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/dev/forestry/road-design?example=training')
  await expect(page.getByTestId('road-workspace')).toHaveAttribute('data-interface', 'ribbon')
  await expect(page.getByTestId('road-map-ready')).toHaveAttribute('data-ready', 'true')
  const project = createFullCostTrainingProject()
  project.alignments = project.alignments.slice(0, 1)
  project.designPlaceholderId = project.activeAlignmentId
  project.workspaceMode = 'design'
  for (const road of project.context) if (road.roadEvidence) road.roadEvidence.roadClass = 'permit'
  if (overHost)
    project.context.find((f) => f.kind === 'harvest')!.geometry = {
      type: 'Polygon',
      coordinates: [
        [
          [0, 300],
          [200, 300],
          [200, 500],
          [0, 500],
          [0, 300],
        ].map(([x, y]) => fullCostTrainingCoordinate(x, y)),
      ],
    }
  await page.getByTestId('road-file-input').setInputFiles({
    name: 'test.road.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  })
  await expect(page.getByTestId('road-station-controller-idle')).toBeVisible()
  await page.getByRole('tab', { name: 'Road', exact: true }).click()
  await page
    .getByRole('region', { name: 'Command ribbon' })
    .getByRole('button', { name: 'Plan block access', exact: true })
    .click()
  const panel = page.getByTestId('road-access-review')
  await expect(panel.getByRole('button', { name: 'This road' })).toHaveCount(0)
  await choose(panel.getByRole('combobox', { name: 'Mapped roads to try' }), '1')
  await expect(page.getByTestId('road-plan-view').getByText('End', { exact: true })).toBeVisible()
  await expect(page.getByTestId('road-plan-view').getByText(/^Start 1 · /)).toBeVisible()
  const goals = panel.getByRole('group', { name: 'Access goals' })
  for (const goal of ['Shortest', 'Gentlest', 'Fewest drainage issues'])
    await goals.getByRole('button', { name: goal, exact: true }).click()
  return { project, panel }
}
test('Ribbon checks harvest service, traces a round trip and keeps access decisions out of the design', async ({
  page,
}, info) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const { panel } = await ribbonPlanner(page, true)
  await panel.getByLabel('Check harvest access').check()
  await choose(panel.getByRole('combobox', { name: 'Harvest system' }), 'forwarder')
  await panel.getByLabel(/^Timber/).fill('200')
  await panel.getByText(/Lifecycle rates/).click()
  for (const label of [/^Maintenance/, /^Deactivation/, /^Extraction \(/, /^Setup \(/])
    await panel.getByLabel(label).fill('2')
  await panel.getByRole('button', { name: 'Apply harvest inputs' }).click()
  await panel.getByRole('button', { name: 'Compare harvest plans' }).click()
  const results = panel.getByTestId('harvest-results')
  await expect(results).toBeVisible({ timeout: 150000 })
  await expect(results).toContainText('Existing road only')
  await expect(results).toContainText('Connected')
  await expect(results).toContainText('Streams unknown')
  await expect(results).toContainText('No ranked option')
  await results.getByRole('textbox').fill('Synthetic planning example. Verify on the ground before engineering.')
  await expect(results).toContainText('Lowest eligible planning cost')
  await page.screenshot({ path: info.outputPath('harvest.png') })
  const download = page.waitForEvent('download')
  await results.getByRole('button', { name: 'Export access review' }).click()
  const report = JSON.parse(await readAll(await (await download).createReadStream()))
  expect(report.ranking.length).toBe(1)
  expect(report.plan.machine).toBe('forwarder')
  expect(report.options[0].service.servedM3).toBeGreaterThan(0)
  expect(report.options[0].exit.loaded.roadIds).toHaveLength(2)
  await expect(page.getByTestId('road-station-controller-idle')).toBeVisible()
  expect(errors).toEqual([])
})
test('Ribbon can add an explicitly reviewed new branch as a draft with a fitted profile', async ({ page }, info) => {
  const { panel } = await ribbonPlanner(page)
  await panel.getByLabel('Check harvest access').check()
  await panel.getByLabel(/^Timber/).fill('200')
  await panel.getByText(/Deck and truck limits/).click()
  await panel.getByLabel(/^Mean slope/).fill('30')
  await panel.getByLabel(/^Corner flare/).fill('30')
  await panel.getByLabel(/^Flare allowance/).fill('1000')
  await panel.getByText(/Lifecycle rates/).click()
  for (const label of [/^Maintenance/, /^Deactivation/, /^Extraction \(/, /^Setup \(/])
    await panel.getByLabel(label).fill('2')
  await panel.getByRole('button', { name: 'Apply harvest inputs' }).click()
  await panel.getByRole('button', { name: 'Compare harvest plans' }).click()
  const results = panel.getByTestId('harvest-results')
  await expect(results).toBeVisible({ timeout: 150000 })
  await expect(results).toContainText('Vertical match unknown')
  const table = results.getByRole('table', { name: 'Harvest alternatives' })
  await expect(table.getByRole('button').first()).toHaveText('1 · Branch')
  await expect(table).toContainText('to review')
  expect(await table.evaluate((t) => t.scrollWidth <= t.parentElement!.clientWidth)).toBe(true)
  await expect(results.getByText('Add selected plan as draft')).toHaveCount(0)
  await results
    .getByRole('textbox')
    .fill('Synthetic truck and deck screening exercise. Confirm survey, terrain and approvals on site.')
  await expect(results).toContainText('Lowest eligible planning cost')
  await expect(table).toContainText('Rank 1')
  await table.getByRole('button').nth(1).click()
  await expect(results.getByRole('button', { name: 'Add selected plan as draft' })).toHaveCount(0)
  await results.getByRole('button', { name: 'Show lowest cost' }).click()
  await expect(table.getByRole('button').first()).toHaveAttribute('aria-pressed', 'true')
  await page.screenshot({ path: info.outputPath('ribbon-branch.png') })
  await results.getByRole('button', { name: 'Add selected plan as draft' }).click()
  await expect(page.getByTestId('road-station-controller-idle')).toHaveCount(0)
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Quick access: Save project file', exact: true }).click()
  await page.getByRole('button', { name: 'Save project JSON', exact: true }).click()
  const saved = JSON.parse(await readAll(await (await pending).createReadStream())) as RoadProject
  expect(saved.harvestPlanning?.flareM).toBe(30)
  expect(saved.alignments).toHaveLength(1)
  expect(saved.alignments[0].vertical.length).toBeGreaterThan(1)
})
test('a design without a line can compare permit roads to one interior end and save its first road', async ({
  page,
}, info) => {
  const { project, panel } = await ribbonPlanner(page)
  await panel.getByRole('button', { name: 'Compare access routes' }).click()
  await expect(panel.getByRole('radio').first()).toBeVisible({ timeout: 120_000 })
  await expect(panel.getByRole('radio').first()).toContainText(/Skid reach [0-9]+%/)
  await page.screenshot({ path: info.outputPath('first-access.png') })
  const sites = panel.getByRole('combobox', { name: 'Interior destination' })
  await expect(sites).toHaveAttribute('data-value', 'middle')
  await panel.getByRole('button', { name: 'Nearest edge' }).click()
  await expect(panel.getByRole('radio')).toHaveCount(0)
  await panel.getByRole('button', { name: 'Inside block' }).click()
  await expect(panel.getByRole('radio').first()).toBeVisible()
  await panel.getByRole('button', { name: 'Add as road', exact: true }).click()
  await expect(page.getByTestId('road-station-controller-idle')).toHaveCount(0)
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Quick access: Save project file', exact: true }).click()
  await page.getByRole('button', { name: 'Save project JSON', exact: true }).click()
  const saved = JSON.parse(await readAll(await (await pending).createReadStream())) as RoadProject
  expect(saved.designPlaceholderId).toBeUndefined()
  expect(saved.alignments).toHaveLength(1)
  expect(saved.activeAlignmentId).not.toEqual(project.activeAlignmentId)
  expect(saved.alignments[0].points.at(-1)?.coordinate).toEqual(
    blockInterior(project.context.find((f) => f.kind === 'harvest')!),
  )
  expect(saved.context.filter((f) => f.kind === 'existing-road').map((f) => f.roadEvidence?.roadClass)).toEqual([
    'permit',
    'permit',
    'permit',
  ])
})
