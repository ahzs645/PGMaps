import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { choose, expectSelected } from './styled-select'

test.use({
  serviceWorkers: 'block',
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  launchOptions: {
    executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing'],
  },
})
test.setTimeout(150_000)

type Layer = 'branches' | 'scanner' | 'occlusion'
const row = (page: Page, layer: Layer) => page.locator(`[data-scene-layer="${layer}"]`)
const press = (page: Page, layer: Layer, name: string) =>
  row(page, layer).getByRole('button', { name, exact: true }).click()
const json = (data: unknown) => ({
  name: 'private-test.json',
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(data)),
})

/** A link names the layers. The Layers panel opens, and each row offers the choice between a file and the example, and draws nothing yet. */
async function open(page: Page, layers: Layer[]) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) => {
    const request = route.request()
    if (request.method() === 'GET' && ['localhost', '127.0.0.1'].includes(new URL(request.url()).hostname))
      return route.continue()
    errors.push(request.method() + ' ' + request.url())
    return route.abort()
  })
  await page.goto('/dev/lidar/explorer/#plot=1-19&with=' + layers.join(','), { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('button', { name: 'Scene layers', exact: true })).toHaveAttribute(
    'aria-expanded',
    'true',
    {
      timeout: 60_000,
    },
  )
  for (const layer of layers)
    await expect(row(page, layer).getByRole('button', { name: 'Show synthetic example' })).toBeVisible()
  await expect(page.getByText('Synthetic example', { exact: true })).toHaveCount(0)
  return errors
}

async function downloadExample(page: Page, layer: Layer, filename: string) {
  await press(page, layer, 'File options')
  const event = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Download example' }).click()
  const download = await event
  expect(download.suggestedFilename()).toBe(filename)
  const text = await readFile((await download.path())!, 'utf8')
  expect(text).not.toContain('Private fixture')
  return JSON.parse(text)
}

test('draws a local branch model over the plot and keeps the selected face after a rejected file', async ({ page }) => {
  const errors = await open(page, ['branches'])
  const layer = row(page, 'branches')
  const input = layer.getByLabel('Local tree model JSON')
  const tree = {
    id: 'QA01',
    cylinders: [
      { id: 'stem', parent: null, start: [0, 0, 0], end: [0, 0, 2], radius: 0.15 },
      { id: 'twig', parent: 'stem', start: [0, 0, 2], end: [1, 0, 3], radius: 0.05 },
    ],
    mesh: {
      vertices: [
        [0, 0, 0],
        [2, 0, 0],
        [0, 0, 3],
      ],
      faces: [[0, 1, 2]],
    },
  }
  const file = { format: 'pgmaps-tree-structure-v1', source: 'Private fixture', units: 'm', trees: [tree] }
  await input.setInputFiles(json(file))
  await expect(layer.getByText('Local file', { exact: true })).toBeVisible()
  await expect(layer.getByText(file.source, { exact: true })).toBeVisible()
  await expect(layer.getByText(/Position unknown/)).toBeVisible()
  await press(page, 'branches', 'Inspect tree QA01')
  const inspection = page.getByLabel('Tree inspection', { exact: true })
  await inspection.getByRole('button', { name: 'Inspect first cylinder' }).click()
  await expect(inspection.getByText('15 cm')).toBeVisible()
  await inspection.getByRole('button', { name: 'Next cylinder' }).click()
  await expect(inspection.getByText('5 cm', { exact: true })).toBeVisible()
  await press(page, 'branches', 'Mesh')
  await inspection.getByRole('button', { name: 'Inspect first face' }).click()
  await input.setInputFiles(json({ ...file, trees: [tree, tree] }))
  await expect(layer.getByRole('alert')).toContainText('Duplicate tree ID QA01')
  await expect(inspection.getByText('3 m²', { exact: true })).toBeAttached()
  const example = await downloadExample(page, 'branches', 'synthetic-branch-models.json')
  expect(example).toMatchObject({ format: file.format, synthetic: true })
  await input.setInputFiles(json(example))
  await expect(layer.getByText('Synthetic example', { exact: true })).toBeVisible()
  await expect(layer.getByRole('alert')).toHaveCount(0)
  await expect(inspection).toHaveCount(0)
  expect(page.url()).not.toContain('Private')
  expect(errors).toEqual([])
})

test('reads occlusion voxels, a scanner path and a fixed station from one local file', async ({ page }) => {
  const errors = await open(page, ['scanner', 'occlusion'])
  const voxels = row(page, 'occlusion')
  const scans = row(page, 'scanner')
  const input = voxels.getByLabel('Acquisition JSON file')
  const file = {
    format: 'pgmaps-acquisition-v1',
    source: 'survey',
    title: 'Private fixture',
    frame: 'Test grid in metres',
    stations: [{ id: 'Fixed A', quality: 'measured', xyz: [1, 0, 1.5], time: 5 }],
    paths: [
      {
        id: 'Pass A',
        quality: 'estimated',
        samples: [
          [0, 0, 1.5, 0],
          [2, 0, 1.5, 4],
        ],
      },
    ],
    occlusion: {
      origin: [0, 0, 0],
      size: 0.5,
      cells: [
        { index: [1, 0, 2], state: 'hit', hits: 6, misses: 2, blocked: 2, fraction: 0.2 },
        { index: [1, 1, 2], state: 'unobserved', hits: 0, misses: 0, blocked: 0, fraction: null },
      ],
    },
  }
  await input.setInputFiles(json(file))
  await expect(voxels.getByText('Local file', { exact: true })).toBeVisible()
  await expect(scans.getByText('Private fixture', { exact: true })).toBeVisible()
  await expect(voxels.getByText(/1 of 2 voxels/)).toBeVisible()
  await press(page, 'occlusion', 'Show hit cells')
  await expect(voxels.getByText(/2 of 2 voxels/)).toBeVisible()
  await press(page, 'occlusion', 'Inspect first')
  const cell = page.getByLabel('Occlusion inspection', { exact: true })
  await expect(cell.getByText('0.75 · 0.25 · 1.25')).toBeVisible()
  await expect(cell.getByText('0.2', { exact: true })).toBeVisible()
  await cell.getByRole('button', { name: 'Next visible item' }).click()
  await expect(cell.getByText('Unavailable')).toBeVisible()

  await press(page, 'scanner', 'Inspect first')
  const scan = page.getByLabel('Scanner inspection', { exact: true })
  await expect(scan.getByText('Pass A')).toBeVisible()
  await expect(cell).toHaveCount(0)
  await choose(scans.getByLabel('Inspect station'), '0')
  await expect(scan.getByText('Fixed A')).toBeVisible()
  file.occlusion.cells[0].state = 'empty'
  await input.setInputFiles(json(file))
  await expect(voxels.getByText(/state must match its pulse counts/)).toBeVisible()
  await expect(scan.getByText('5 s')).toBeVisible()
  await press(page, 'occlusion', 'Dismiss')
  await press(page, 'occlusion', 'Hide occlusion voxels')
  await expect(scan).toBeVisible()
  const example = await downloadExample(page, 'occlusion', 'synthetic-acquisition.json')
  expect(example).toMatchObject({ format: file.format, source: 'synthetic' })
  await input.setInputFiles(json(example))
  await expect(voxels.getByText('Synthetic example', { exact: true })).toBeVisible()
  await expect(scans.getByText('Synthetic example', { exact: true })).toBeVisible()
  expect(errors).toEqual([])
})

test('compares synthetic scanner paths and changes the active playback path by keyboard', async ({ page }) => {
  const errors = await open(page, ['scanner'])
  const layer = row(page, 'scanner')
  await layer.getByRole('button', { name: 'Show synthetic example' }).press('Enter')
  await expect(layer.getByText('81 samples · 3 stations')).toBeVisible()
  await layer.getByText('Visible paths · 1 of 2').press('Enter')
  const first = layer.getByRole('button', { name: 'Show trajectory Mobile pass' })
  const second = layer.getByRole('button', { name: 'Show trajectory Return pass' })
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await first.press('Tab')
  await expect(second).toBeFocused()
  await page.keyboard.press('Space')
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await expect(layer.getByText('122 samples · 3 stations')).toBeVisible()

  const active = layer.getByLabel('Active trajectory')
  await expectSelected(active, '0')
  await active.press('Enter')
  const list = page.getByRole('listbox')
  await expect(list.getByRole('option', { name: /^Mobile pass/ })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(list.getByRole('option', { name: /^Return pass/ })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(list).toBeHidden()
  await expectSelected(active, '1')
  const frame = layer.getByRole('slider', { name: 'Frame', exact: true })
  await expect(frame).toHaveAttribute('aria-valuetext', '48 s · 1 / 41')
  await frame.press('ArrowRight')
  const inspection = page.getByLabel('Scanner inspection', { exact: true })
  await expect(inspection.getByText('Return pass')).toBeVisible()
  await expect(inspection.getByText('48.5 s')).toBeVisible()

  await second.press('Space')
  await expectSelected(active, '0')
  await expect(frame).toHaveAttribute('aria-valuetext', '0 s · 1 / 81')
  await expect(inspection).toHaveCount(0)
  await expect(layer.getByText('81 samples · 3 stations')).toBeVisible()
  expect(errors).toEqual([])
})
