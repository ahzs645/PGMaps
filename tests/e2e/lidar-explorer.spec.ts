import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { choose, expectSelected } from './styled-select'

test.use({
  serviceWorkers: 'block',
  viewport: { width: 1360, height: 860 },
  launchOptions: {
    ...(process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH
      ? { executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH }
      : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing'],
  },
})
test.setTimeout(120_000)

const path = '/dev/lidar/explorer/'
const stage = (page: Page) => page.locator('[aria-label="Interactive scene"] canvas')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function openCore(page: Page) {
  await page.goto(path, { waitUntil: 'domcontentloaded' })
  await expectSelected(page.getByLabel('Forest plot', { exact: true }), '1-19')
  await expect(stage(page)).toBeVisible()
  await expect(stage(page)).toHaveAttribute('aria-label', /points$/)
}

/** The list stands beside a wide scene and opens from the scene's own button elsewhere. */
async function openLayers(page: Page) {
  const list = page.getByRole('region', { name: 'Layers', exact: true })
  // Its button is out of reach until a closing dialog is gone.
  const toggle = button(page, 'Scene layers')
  await expect(toggle).toBeVisible()
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  await expect(list).toBeVisible()
  return list
}

test('opens the inventory core, shares the camera and restores the same display', async ({ page }) => {
  await openCore(page)
  await stage(page).focus()
  await page.keyboard.press('d')
  await expect(page.getByLabel('Scene selection')).toHaveText(/Select a start point/)
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Scene selection')).toHaveText(/Select an end point/)
  await page.keyboard.press('Escape')
  await expect(button(page, 'Measure distance')).toHaveAttribute('aria-pressed', 'false')
  await choose(page.getByLabel('Camera view', { exact: true }), 'Top')
  await openLayers(page)
  await button(page, 'Show Convex hull of loaded returns').click()
  await button(page, 'Share view').click()
  const url = new URL(
    await page.getByRole('textbox', { name: 'View link', exact: true }).inputValue({ timeout: 20000 }),
  )
  const settings = new URLSearchParams(url.hash.slice(1))
  expect(settings.get('plot')).toBe('1-19')
  expect(settings.get('el')).toBe('90')
  expect(settings.get('hull')).toBe('1')
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expectSelected(page.getByLabel('Camera view', { exact: true }), 'Top')
  await expect(page.getByText('Outline · loaded sample')).toBeVisible()
  // Voxels, a surface and raster grids join the returns in the same scene.
  await openLayers(page)
  await button(page, 'Show voxels layer').click()
  await expect(stage(page)).toHaveAttribute('aria-label', /points, voxels$/)
  await expect(page.getByRole('tab', { name: 'Source · 0.5 m' })).toHaveCount(0)
  await button(page, 'Hide voxels layer').click()
  await button(page, 'Show surface layer').click()
  await expect(stage(page)).toHaveAttribute('aria-label', /points, surface$/)
  await button(page, 'Show every raster layer').click()
  await expect(page.getByText(/points \+ [\d,]+ cells \+ 3 rasters/)).toBeVisible()
  await button(page, 'Share view').click()
  const combined = await page.getByRole('textbox', { name: 'View link', exact: true }).inputValue()
  await page.goto(combined, { waitUntil: 'domcontentloaded' })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByText(/points \+ [\d,]+ cells \+ 3 rasters/)).toBeVisible({ timeout: 60_000 })
  // A section opens beside the scene, which keeps its layers and the plot details.
  await button(page, 'More views').click()
  await page.getByRole('menu').getByText('Cross-section', { exact: true }).click()
  await expect(page.getByRole('region', { name: 'Cross-section', exact: true })).toBeVisible()
  await expect(stage(page)).toHaveAttribute('aria-label', /points, surface$/)
  await expect(page.getByRole('tab', { name: 'Details', exact: true })).toBeVisible()
  await button(page, 'Close cross-section').click()
  await expect(stage(page)).toBeVisible()
})

test('focuses a canopy point, shares perspective and restores axis views for measurement', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', (e) => pageErrors.push(e.message))
  await openCore(page)
  const view = page.getByLabel('Camera view', { exact: true })
  await button(page, 'Find a visualization').click()
  const finder = page.getByRole('dialog')
  await finder.getByLabel('Search views and measurements').fill('perspective')
  await finder.getByRole('button', { name: /Canopy perspective/ }).click()
  await expectSelected(view, 'Canopy')
  const canvas = stage(page)
  await expect(canvas).toHaveCSS('background-image', /linear-gradient/)
  await canvas.press('ArrowLeft')
  await expectSelected(view, 'custom')
  await canvas.press('Home')
  await expectSelected(view, 'Canopy')
  await canvas.press('Enter')
  await expect(page.getByLabel('Scene selection')).toHaveText(/Return [\d,]+\./)
  const picked = await page.getByLabel('Scene selection').textContent()
  await button(page, 'Share view').click()
  const url = new URL(await page.getByRole('textbox', { name: 'View link', exact: true }).inputValue())
  const settings = new URLSearchParams(url.hash.slice(1))
  expect(settings.get('projection')).toBe('perspective')
  expect(settings.get('palette')).toBe('Viridis')
  expect(settings.has('return')).toBe(true)
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expectSelected(view, 'Canopy')
  await expect(page.getByLabel('Scene selection')).toHaveText(picked!)
  await canvas.press('1')
  await expectSelected(view, 'Top')
  await expect(canvas).toHaveCSS('background-image', 'none')
  await choose(view, 'Canopy')
  await expect(canvas).toHaveCSS('background-image', /linear-gradient/)
  await openLayers(page)
  await button(page, 'Show voxels layer').click()
  await expect(stage(page)).toHaveCSS('background-image', 'none')
  await button(page, 'Hide voxels layer').click()
  await expectSelected(view, 'Canopy')
  expect(pageErrors).toEqual([])
})

test('searches available views, restores keyboard focus and keeps secondary views navigable', async ({ page }) => {
  await openCore(page)
  const find = button(page, 'Find a visualization')
  await find.click()
  const dialog = page.getByRole('dialog')
  const query = dialog.getByLabel('Search views and measurements')
  await expect(query).toBeFocused()
  await query.fill('GPS time')
  await expect(dialog.getByText(/No matching views/)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(find).toBeFocused()
  await button(page, 'More views').click()
  await page.getByRole('menu').getByText('Find a visualization…').click()
  await dialog.getByLabel('Search views and measurements').fill('polygon')
  await dialog.getByRole('button', { name: /Plot boundaries/ }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Plot boundaries panel' })).toBeVisible()
  await expect(stage(page)).toBeVisible()
  await openLayers(page)
  const voxels = button(page, 'Show voxels layer')
  await voxels.focus()
  await page.keyboard.press('Enter')
  await expect(stage(page)).toHaveAttribute('aria-label', /voxels/)
  await expect(button(page, 'Hide voxels layer')).toBeFocused()
  await button(page, 'More views').click()
  await page.getByRole('menu').getByText('Processing steps', { exact: true }).click()
  const scene = page.getByRole('tab', { name: '3D scene', exact: true })
  await expect(scene).toHaveAttribute('aria-selected', 'false')
  await expect(scene).toHaveAttribute('tabindex', '0')
  await scene.press('Enter')
  await expect(stage(page)).toHaveAttribute('aria-label', /voxels/)
})

test('requires the optional review file and keeps a local LAZ out of share URLs', async ({ page }) => {
  const unexpected: string[] = []
  await page.route('**/*', async (route) => {
    const request = route.request()
    if (request.method() !== 'GET' || /arcgisonline|openfreemap|3dtrees\.earth/.test(request.url())) {
      unexpected.push(request.method() + ' ' + request.url().split('?')[0])
      return route.abort()
    }
    return route.continue()
  })
  await page.goto(path + '#plot=3792', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText(/needs the local survey file/)).toBeVisible()
  await button(page, 'Open an available plot').click()
  await expect(stage(page)).toBeVisible()
  await choose(page.getByLabel('Forest plot', { exact: true }), 'file')
  await page.locator('input[aria-label="LAS or LAZ point file"]').setInputFiles({
    name: 'local-stand-42.laz',
    mimeType: 'application/octet-stream',
    buffer: await readFile('tests/fixtures/restoration-synthetic.laz'),
  })
  await expect(page.getByText(/80 returns · EPSG:3157 · Format 6/)).toBeVisible()
  await button(page, 'Open in 3D').click()
  await expectSelected(page.getByLabel('Forest plot', { exact: true }), 'local')
  await expect(stage(page)).toBeVisible()
  await button(page, 'Share view').click()
  const code = await page
    .getByRole('textbox', { name: 'Portable view code', exact: true })
    .inputValue({ timeout: 20000 })
  expect(code).toContain('plot=local')
  expect(code).not.toContain('local-stand-42')
  expect(page.url()).not.toContain('local-stand-42')
  expect(unexpected).toEqual([])
})

test.describe('touch layout', () => {
  test.use({ hasTouch: true })
  test('keeps navigation reachable across phone rotations', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openCore(page)
    await page.getByRole('tab', { name: 'Details', exact: true }).tap()
    await button(page, 'Export scene').tap()
    await expect(page.getByRole('menu').getByText('Scene image · PNG')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.getByRole('tab', { name: 'Viewer', exact: true }).tap()
    await page.setViewportSize({ width: 320, height: 568 })
    await button(page, 'More views').tap()
    await page.getByRole('menu').getByText('Find a visualization…').tap()
    const dialog = page.getByRole('dialog')
    const choices = dialog.locator('section button')
    await expect(choices.first()).toBeVisible()
    expect(
      await choices.evaluateAll((nodes) =>
        nodes.every((n) => n.getBoundingClientRect().right <= innerWidth && n.scrollWidth <= n.clientWidth),
      ),
    ).toBe(true)
    await dialog.getByLabel('Search views and measurements').fill('maximum height')
    await dialog
      .getByRole('button', { name: /Maximum height/ })
      .first()
      .tap()
    await expect(stage(page)).toHaveAttribute('aria-label', /surface/)
    await button(page, 'Scene layers').tap()
    await button(page, 'Show points layer').tap()
    await button(page, 'Hide surface layer').tap()
    await expect(stage(page)).toHaveAttribute('aria-label', /points$/)
    await button(page, 'Close layers').tap()
    for (const [width, height] of [
      [390, 844],
      [844, 390],
      [568, 320],
      [320, 568],
    ]) {
      await page.setViewportSize({ width, height })
      await expect(stage(page)).toBeVisible()
      for (const name of ['Scene layers', 'Zoom in', 'Zoom out', 'Reset camera']) {
        await button(page, name).tap({ trial: true })
      }
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    }
  })
})
