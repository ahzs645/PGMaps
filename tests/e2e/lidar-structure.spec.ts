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
test.setTimeout(120_000)

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const json = (data: unknown) => ({
  name: 'private-test.json',
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(data)),
})

async function open(page: Page, panel: 'structure' | 'acquisition') {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) => {
    const request = route.request()
    if (request.method() === 'GET' && ['localhost', '127.0.0.1'].includes(new URL(request.url()).hostname))
      return route.continue()
    errors.push(request.method() + ' ' + request.url())
    return route.abort()
  })
  await page.goto('/dev/lidar/explorer/#panel=' + panel, { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Synthetic example', { exact: true })).toBeVisible({ timeout: 45_000 })
  return errors
}

async function downloadExample(page: Page, label: string, filename: string) {
  const event = page.waitForEvent('download')
  await button(page, label).tap()
  const download = await event
  expect(download.suggestedFilename()).toBe(filename)
  const text = await readFile((await download.path())!, 'utf8')
  expect(text).not.toContain('Private fixture')
  return JSON.parse(text)
}

test('inspects local branch geometry and keeps the selected face after a rejected import', async ({ page }) => {
  const errors = await open(page, 'structure')
  const input = page.getByLabel('Local tree model JSON')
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
  await expect(page.getByText('Local file', { exact: true })).toBeVisible()
  await expect(page.getByText(file.source, { exact: true })).toBeVisible()
  const inspection = page.getByLabel('Tree inspection')
  await button(page, 'Inspect first cylinder').tap()
  await expect(inspection.getByText('15 cm')).toBeVisible()
  await page.setViewportSize({ width: 568, height: 320 })
  await button(page, 'Next cylinder').tap()
  await expect(inspection.getByText('5 cm', { exact: true })).toBeVisible()
  await button(page, 'Mesh').tap()
  await button(page, 'Inspect first face').tap()
  await expect(page.locator('canvas[aria-label="Local branch models · mesh"]')).toBeInViewport({ ratio: 0.95 })
  await page.setViewportSize({ width: 320, height: 568 })
  await input.setInputFiles(json({ ...file, trees: [tree, tree] }))
  await expect(page.getByRole('alert')).toContainText('Duplicate tree ID QA01')
  const area = inspection.getByText('3 m²', { exact: true })
  await area.scrollIntoViewIfNeeded()
  await expect(area).toBeInViewport()
  const example = await downloadExample(page, 'Example', 'synthetic-branch-models.json')
  expect(example).toMatchObject({ format: file.format, synthetic: true })
  await input.setInputFiles(json(example))
  await expect(page.getByText('Synthetic example', { exact: true })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('inspects local occlusion cells, scanner path and fixed station on a phone', async ({ page }) => {
  const errors = await open(page, 'acquisition')
  const input = page.getByLabel('Acquisition JSON file')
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
  await expect(page.getByText('Local survey', { exact: true })).toBeVisible()
  await expect(page.getByText('2 of 2 voxels')).toBeVisible()
  const inspection = page.getByLabel('Acquisition inspection', { exact: true })
  await button(page, 'Inspect first').tap()
  await expect(inspection.getByText('0.75 · 0.25 · 1.25')).toBeVisible()
  await expect(inspection.getByText('0.2', { exact: true })).toBeVisible()
  await button(page, 'Next visible item').tap()
  await expect(inspection.getByText('Unavailable')).toBeVisible()
  await page.setViewportSize({ width: 568, height: 320 })
  await button(page, 'Scanners').tap()
  await button(page, 'Inspect first').tap()
  await expect(inspection.getByText('Pass A')).toBeVisible()
  const station = page.getByLabel('Inspect station')
  await station.scrollIntoViewIfNeeded()
  await choose(station, '0')
  await expect(inspection.getByText('Fixed A')).toBeInViewport()
  const canvas = page.locator('canvas[aria-label="Local survey · scanner positions"]')
  await expect.poll(() => canvas.evaluate((node) => node.clientHeight)).toBeGreaterThan(100)
  await page.setViewportSize({ width: 320, height: 568 })
  file.occlusion.cells[0].state = 'empty'
  await input.setInputFiles(json(file))
  await expect(page.getByText(/state must match its pulse counts/)).toBeVisible()
  await expect(inspection.getByText('5 s')).toBeVisible()
  await button(page, 'Dismiss').tap()
  await page.getByText('How to import your data').tap()
  await expect(page.getByText(/Files stay in this view/)).toBeVisible()
  const example = await downloadExample(page, 'Download synthetic example JSON', 'synthetic-acquisition.json')
  expect(example).toMatchObject({ format: file.format, source: 'synthetic' })
  await input.setInputFiles(json(example))
  await expect(page.getByText('Synthetic example', { exact: true })).toBeVisible()
  expect(errors).toEqual([])
})

test('compares synthetic scanner paths and changes the active playback path by keyboard', async ({ page }) => {
  const errors = await open(page, 'acquisition')
  await button(page, 'Scanners').press('Enter')
  await expect(page.getByText('81 samples · 3 stations')).toBeVisible()
  await page.getByText('Visible paths · 1 of 2').press('Enter')
  const first = button(page, 'Show trajectory Mobile pass')
  const second = button(page, 'Show trajectory Return pass')
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await first.press('Tab')
  await expect(second).toBeFocused()
  await page.keyboard.press('Space')
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('122 samples · 3 stations')).toBeVisible()

  const active = page.getByLabel('Active trajectory')
  await expectSelected(active, '0')
  await active.press('Enter')
  const list = page.getByRole('listbox')
  await expect(list.getByRole('option', { name: /^Mobile pass/ })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(list.getByRole('option', { name: /^Return pass/ })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(list).toBeHidden()
  await expectSelected(active, '1')
  const frame = page.getByRole('slider', { name: 'Frame', exact: true })
  await expect(frame).toHaveAttribute('aria-valuetext', '48 s · 1 / 41')
  await frame.press('ArrowRight')
  const inspection = page.getByLabel('Acquisition inspection', { exact: true })
  await expect(inspection.getByText('Return pass')).toBeVisible()
  await expect(inspection.getByText('48.5 s')).toBeVisible()

  await second.press('Space')
  await expectSelected(active, '0')
  await expect(frame).toHaveAttribute('aria-valuetext', '0 s · 1 / 81')
  await expect(inspection).toHaveCount(0)
  await expect(page.getByText('81 samples · 3 stations')).toBeVisible()
  expect(errors).toEqual([])
})
