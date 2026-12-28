import { expect, test } from '@playwright/test'
import { choose } from './styled-select'

test.use({
  actionTimeout: 12000,
  launchOptions: {
    executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox'],
  },
})
test('Flight paths opens from Projects and keeps the globe while changing controls', async ({ page }) => {
  test.setTimeout(90000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  await page.setViewportSize({ width: 1366, height: 860 })
  await page.goto('/projects')
  await page.getByRole('textbox', { name: 'Search projects' }).fill('Flight paths')
  await page.locator('[data-project-slug="flight-paths"]').getByRole('button', { name: 'Enter', exact: true }).click()
  await expect(page).toHaveURL(/\/projects\/flight-paths$/)
  const viewer = page.getByRole('region', { name: 'Route viewer' })
  const canvas = viewer.locator('canvas')
  await expect(canvas).toBeVisible()
  const original = await canvas.elementHandle()
  await viewer.getByRole('button', { name: 'Pause routes' }).click()
  await page.getByRole('button', { name: /Sydney/ }).click()
  await expect(viewer).toContainText('London · Sydney')
  await page.getByRole('button', { name: 'All routes' }).click()
  await choose(page.getByRole('combobox', { name: 'Departure airport' }), 'JFK')
  await expect(viewer).toContainText('New York · 8 destinations')
  await choose(page.getByRole('combobox', { name: 'Route animation' }), 'Draw')
  await choose(page.getByRole('combobox', { name: 'Labels' }), 'Distances')
  await expect(viewer.getByText(/km$/)).toHaveCount(8)
  await page.getByRole('button', { name: /Flight paths Line/i }).click()
  await expect(viewer.getByText(/km$/)).toHaveCount(0)
  await page.getByRole('button', { name: /Flight paths Line/i }).click()
  await page.getByRole('tab', { name: 'Project', exact: true }).click()
  await expect(page.getByText('Airport coordinates')).toBeVisible()
  await page.getByRole('tab', { name: 'Layers' }).click()
  await expect(page.getByRole('combobox', { name: 'Labels' })).toContainText('Distances')
  await viewer.getByRole('button', { name: 'Map', exact: true }).click()
  await expect(viewer.getByRole('slider')).toHaveAttribute('aria-valuenow', '1')
  expect(await original!.evaluate((el) => el.isConnected)).toBe(true)
  await page.getByRole('button', { name: 'All projects' }).click()
  await expect(page).toHaveURL(/\/projects(\?.*)?$/)
  expect(errors).toEqual([])
})

test('Flight paths uses the project sheet on mobile', async ({ page }) => {
  test.setTimeout(60000)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/projects/flight-paths/')
  const canvas = page.locator('section[aria-label="Route viewer"] canvas')
  await expect(canvas).toBeVisible()
  await expect.poll(() => canvas.evaluate((el) => el.clientHeight <= el.clientWidth)).toBe(true)
  await page.getByRole('button', { name: 'Show panel' }).click()
  await page.getByRole('button', { name: /New York/ }).click()
  await expect(page.getByText(/London · New York/)).toBeAttached()
  await page.getByRole('button', { name: 'Hide panel' }).click()
  await page.getByRole('button', { name: 'Map', exact: true }).click()
  await expect(page.getByRole('slider', { name: 'Flatten globe' })).toHaveAttribute('aria-valuenow', '1')
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(390)
})
