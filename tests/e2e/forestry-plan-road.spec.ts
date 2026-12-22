import { expect, test, type Page } from '@playwright/test'
import { encode } from 'fast-png'
import type { ForestryScene } from '../../src/pages/dev-forestry/scene'
import type { ProjectFile } from '../../src/pages/forestry-plan/backup'
import { choose } from './styled-select'

test.use({ viewport: { width: 1536, height: 1000 }, serviceWorkers: 'block' })
test.setTimeout(300_000)

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const offer = (page: Page) => page.getByRole('region', { name: 'Block from your plan' })
const visualScene = (page: Page): Promise<ForestryScene | null> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('pgmaps.forestry-visual-quality.v1') ?? 'null'))

test('a designed road follows its scheduled block into the visual assessment once', async ({ page }) => {
  // Isolate remote cartography and use a flat Terrarium elevation grid. The road engine fits the alignment.
  await page.route(/^https:/, (route) => route.abort())
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  const flat = new Uint8Array(256 * 256 * 3)
  for (let i = 0; i < flat.length; i += 3) {
    flat[i] = 131
    flat[i + 1] = 32
  }
  const tile = Buffer.from(encode({ width: 256, height: 256, data: flat, channels: 3 }))
  await page.route('**/elevation-tiles-prod/terrarium/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: tile }),
  )
  await page.goto('/dev/forestry/', { waitUntil: 'domcontentloaded', timeout: 80_000 })
  await button(page, 'Open example plan').click({ timeout: 60_000 })
  await button(page, 'Use example').click()
  await button(page, 'Block checks').click({ timeout: 45_000 })
  const plan = page.getByRole('region', { name: 'Block plan', exact: true })
  await choose(plan.locator('[data-select-trigger]').nth(1), 'Deferred 10 years')
  await button(page, 'Visual quality').click()
  await button(page, 'Start site with block').click({ timeout: 60_000 })
  await expect(offer(page)).toContainText('Run visibility in step 3')
  await expect.poll(async () => (await visualScene(page))?.assessmentYear).toBe(2037)
  const before = (await visualScene(page))!
  expect(before.targets).toHaveLength(1)
  expect(before.viewpoint.coordinates).toHaveLength(0)
  await button(page, 'Back to plan').click()

  await button(page, 'Road design').click()
  await expect(offer(page)).toContainText('Peg a road', { timeout: 45_000 })
  await expect(button(page, 'Keep & return')).toHaveCount(0)
  // The first-road panel also offers this action.
  await page.getByRole('group', { name: 'Create alignment' }).getByRole('button', { name: 'Peg road' }).click()
  const canvas = page.getByTestId('road-plan-view').locator('canvas.maplibregl-canvas')
  const readout = page.getByTestId('pegging-feedback').getByTestId('pegging-readout')
  await expect(readout).toContainText('Points:0')
  const points = [
    [0.34, 0.32],
    [0.5, 0.4],
    [0.68, 0.34],
  ]
  for (const [i, [x, y]] of points.entries()) {
    const box = (await canvas.boundingBox())!
    await page.mouse.click(box.x + box.width * x, box.y + box.height * y)
    await expect(readout).toContainText('Points:' + (i + 1))
  }
  await button(page, 'Finish road').click()
  await expect(offer(page)).toContainText(/Road 1 · \d+ m/)
  await button(page, 'Keep & return').click()
  await expect(plan).toContainText(/Road 1 · \d+ m/)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(plan).toContainText(/Road 1 · \d+ m/, { timeout: 45_000 })
  await button(page, 'About visual quality').click()
  await expect(page.getByText('Check visibility along')).toBeVisible()
  await page.keyboard.press('Escape')

  await button(page, 'Manage projects and backups').click()
  const downloading = page.waitForEvent('download')
  await button(page, 'Download backup').click()
  const backup: Buffer[] = []
  for await (const part of await (await downloading).createReadStream()) backup.push(Buffer.from(part))
  const saved = JSON.parse(Buffer.concat(backup).toString()) as ProjectFile
  const road = saved.rows.find((row) => row.tool === 'road-design')!.road!
  expect(road.geometry.type).toBe('LineString')
  expect(road.geometry.coordinates.length).toBeGreaterThanOrEqual(points.length)

  await button(page, 'Visual quality').click()
  await expect(offer(page)).toContainText(road.name, { timeout: 45_000 })
  await expect(offer(page)).toContainText('viewing corridor')
  expect((await visualScene(page))?.viewpoint.coordinates).toHaveLength(0)
  await button(page, 'Add road to scene').click()
  await expect(offer(page)).toContainText('Run visibility in step 3')
  await expect.poll(async () => (await visualScene(page))?.viewpoint.coordinates).toEqual(road.geometry.coordinates)
  const copied = (await visualScene(page))!
  expect(copied.viewpoint).toMatchObject({ name: road.name, mode: 'corridor' })
  expect(copied.targets).toMatchObject(before.targets)
  await expect(button(page, 'Keep & return')).toHaveCount(0)
  await button(page, 'Back to plan').click()
  await button(page, 'Visual quality').click()
  await button(page, 'Use current site').click({ timeout: 45_000 })
  await expect(offer(page)).toContainText('Run visibility in step 3')
  const reopened = (await visualScene(page))!
  expect(reopened.targets).toMatchObject(before.targets)
  expect(reopened.viewpoint).toEqual(copied.viewpoint)
})
