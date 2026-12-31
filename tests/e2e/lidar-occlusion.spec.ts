import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { restorationLas } from '../fixtures/restoration'
import { choose } from './styled-select'

test.use({ serviceWorkers: 'block', viewport: { width: 1440, height: 1000 } })
test.setTimeout(90_000)

const invalidPlot = {
  name: 'invalid.las',
  mimeType: 'application/octet-stream',
  buffer: Buffer.from('bad scan'),
}

test('the LiDAR library opens a working example and clears it on a failed read', async ({ page }) => {
  await page.goto('/dev/lidar/')
  await page.locator('a[href*="/dev/lidar/occlusion"]').first().click({ timeout: 60_000 })
  const canvas = page.getByLabel('Classified voxel slice')
  await expect(canvas).toHaveAttribute('height', '60')
  await canvas.hover()
  await expect(page.getByText(/· XYZ/)).toBeVisible()
  await page.getByText('Plan view', { exact: true }).click()
  await expect(canvas).toHaveAttribute('height', '32')
  await choose(page.getByRole('combobox', { name: 'Voxel size' }), '1 m')
  await expect(canvas).toHaveAttribute('width', '64')
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Voxel grid JSON', exact: true }).click()
  const grid = JSON.parse(await readFile(await (await pending).path(), 'utf8'))
  expect(grid.shape).toEqual([64, 16, 30])
  expect(grid.cells.length).toBe(64 * 16 * 30)
  await page.getByLabel('Choose occlusion plot').setInputFiles(invalidPlot)
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible()
  await expect(canvas).toHaveCount(0)
  await expect(page.getByText('Voxel grid JSON')).toHaveCount(0)
  await page.getByRole('button', { name: 'Example plot' }).click()
  await expect(canvas).toHaveAttribute('width', '128')
})

test('an invalid plot leaves its error visible below the phone toolbar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/dev/lidar/occlusion/')
  await page.getByRole('button', { name: 'Show panel', exact: true }).click()
  await page.getByLabel('Choose occlusion plot').setInputFiles(invalidPlot)
  await page.getByRole('button', { name: 'Hide panel', exact: true }).click()
  const alert = page.locator('[data-lidar-workspace]').getByRole('alert')
  const toolbar = page.locator('[data-map-mobile-toolbar="true"]')
  await expect(alert).toContainText('complete LAS/LAZ file')
  await expect(alert).toBeInViewport({ ratio: 1 })
  await expect(toolbar).toBeVisible()
  const bottom = await toolbar.evaluate((element) => element.getBoundingClientRect().bottom)
  expect(await alert.evaluate((element) => element.getBoundingClientRect().top)).toBeGreaterThanOrEqual(bottom)
})

test('Import & data hands a complete local LAS to the worker with original coordinates', async ({ page }) => {
  // Forty double returns intersect at (512002, 5971002, 120).
  const bytes = restorationLas()
  const view = new DataView(bytes.buffer)
  for (let i = 0; i < 80; i++) {
    const at = view.getUint32(96, true) + 30 * i
    const pulse = Math.floor(i / 2)
    const rank = 1 + (i % 2)
    view.setInt32(at, 51200200 + rank * ((pulse % 5) - 2) * 30, true)
    view.setInt32(at + 4, 597100200 + rank * ((pulse % 7) - 3) * 20, true)
    view.setInt32(at + 8, rank === 2 ? 10000 : 11000, true)
    bytes[at + 14] = 0x20 + rank
    bytes[at + 16] = rank
    view.setFloat64(at + 22, 12345 + pulse * 0.0001, true)
  }
  await page.route('https://tile.openstreetmap.org/**', (r) => r.abort())
  await page.goto('/dev/lidar/data/')
  await page.getByLabel('Import LiDAR or processed layers').setInputFiles({
    name: 'plot.las',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(bytes),
  })
  await page.getByRole('button', { name: 'Analyse canopy occlusion' }).click()
  await expect(page).toHaveURL(/\/dev\/lidar\/occlusion\/?$/)
  await expect(page.getByText('40 / 40', { exact: true })).toBeVisible()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Sensor track CSV', exact: true }).click()
  const csv = await readFile(await (await pending).path(), 'utf8')
  const row = csv.trim().split('\n')[1].split(',').map(Number)
  expect(row[3]).toBeCloseTo(512002)
  expect(row[4]).toBeCloseTo(5971002)
  expect(row[5]).toBeCloseTo(120)
})
