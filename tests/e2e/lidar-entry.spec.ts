import { expect, test, type Page } from '@playwright/test'
import { restorationLas } from '../fixtures/restoration'
import { expectSelected } from './styled-select'

test.use({
  serviceWorkers: 'block',
  hasTouch: true,
  viewport: { width: 320, height: 568 },
  launchOptions: {
    ...(process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH
      ? { executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH }
      : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing'],
  },
})
test.setTimeout(120_000)

const path = '/dev/lidar/explorer/'
const fileName = 'private-stand.las'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const plot = (page: Page) => page.getByLabel('Forest plot', { exact: true })
const stage = (page: Page) => page.locator('[aria-label="Interactive scene"] canvas')
const picker = (page: Page) => page.getByRole('dialog', { name: 'Open a point cloud' })

async function enter(page: Page, url: URL) {
  const cores: string[] = []
  const unexpected: string[] = []
  // Start observation before navigation. Dev-server ?url module imports are scripts,
  // whereas the worker fetches the actual core in both development and production.
  await page.routeWebSocket('**/*', () => {})
  await page.route('**/*', (route) => {
    const request = route.request()
    const target = new URL(request.url())
    const data = ['fetch', 'xhr'].includes(request.resourceType())
    const core = data && target.pathname.match(/\/(\d+-\d+)(?:-[^/]+)?\.(?:grid|json)$/)
    // The production shell checks its build version using an epoch-millisecond cache buster.
    const versionCheck =
      target.pathname === '/pluginWebUpdateNotice/web_version_by_plugin.json' && /^\?t=\d{13}$/.test(target.search)
    if (core) cores.push(core[1])
    if (
      request.method() !== 'GET' ||
      target.origin !== url.origin ||
      target.href.includes(fileName) ||
      (data && !core && !versionCheck && !target.pathname.endsWith('.wasm'))
    ) {
      unexpected.push(request.method() + ' ' + target.pathname)
      return route.abort()
    }
    return route.continue()
  })
  page.on('pageerror', (error) => unexpected.push(error.message))
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  return { cores, unexpected }
}

async function checkPicker(page: Page, type: 'LAS / LAZ' | 'Potree 2') {
  const dialog = picker(page)
  await expect(dialog).toBeVisible({ timeout: 60_000 })
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeFocused()
  await expect(button(page, type)).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, 'Open in 3D')).toBeDisabled()
  await expect
    .poll(() => dialog.evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientWidth <= innerWidth))
    .toBe(true)
}

test('the library opens the LAS picker before fetching a core and Escape resumes the explorer', async ({
  page,
  baseURL,
}) => {
  const requests = await enter(page, new URL('/dev/lidar/', baseURL))
  const link = page.getByRole('link', { name: 'Open local LAS / LAZ in the 3D explorer' })
  await expect(link).toBeVisible({ timeout: 60_000 })
  await link.press('Enter')
  await expect(page).toHaveURL(path + '#file=1')
  await checkPicker(page, 'LAS / LAZ')
  await page.keyboard.press('Shift+Tab')
  await expect(button(page, 'Cancel')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(picker(page).getByRole('button', { name: 'Close', exact: true })).toBeFocused()
  expect(requests).toEqual({ cores: [], unexpected: [] })
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(path)
  await expectSelected(plot(page), '1-19', { timeout: 60_000 })
  await expect(plot(page)).toBeFocused()
  await expect(stage(page)).toBeVisible()
  expect(requests).toEqual({ cores: ['1-19'], unexpected: [] })
  await page.goBack()
  await expect(link).toBeVisible()
})

test('cancelling Potree keeps the linked plot and view and returns focus to the in-scene trigger', async ({
  page,
  baseURL,
}) => {
  const view = 'plot=0-28&az=0&el=90'
  const requests = await enter(page, new URL(path + '#file=potree&' + view, baseURL))
  await checkPicker(page, 'Potree 2')
  await picker(page)
    .getByLabel('Potree 2 files')
    .setInputFiles({ name: 'metadata.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
  await expect(picker(page).getByRole('alert')).toContainText('hierarchy.bin')
  expect(requests).toEqual({ cores: [], unexpected: [] })
  await button(page, 'Cancel').press('Enter')
  await expect(page).toHaveURL(path + '#' + view)
  await expectSelected(plot(page), '0-28', { timeout: 60_000 })
  await expect(plot(page)).toBeFocused()
  const camera = page.getByLabel('Camera view', { exact: true })
  await expectSelected(camera, 'Top')
  const more = button(page, 'More views')
  await more.press('Enter')
  await expect(page.getByRole('menuitem', { name: /Find a visualization/ })).toBeFocused()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowUp')
  await expect(page.getByRole('menuitem', { name: /Open Potree 2/ })).toBeFocused()
  await page.keyboard.press('Enter')
  await checkPicker(page, 'Potree 2')
  await page.keyboard.press('Escape')
  await expect(more).toBeFocused()
  await expectSelected(plot(page), '0-28')
  await expectSelected(camera, 'Top')
  expect(requests).toEqual({ cores: ['0-28'], unexpected: [] })
})

test('a keyboard-only local open skips example downloads and returns focus to the new plot', async ({
  page,
  baseURL,
}) => {
  const requests = await enter(page, new URL(path + '#file=1', baseURL))
  await checkPicker(page, 'LAS / LAZ')
  for (const name of ['LAS / LAZ', 'Potree 2', 'Choose or drop a LAS or LAZ file']) {
    await page.keyboard.press('Tab')
    await expect(button(page, name)).toBeFocused()
  }
  const choosing = page.waitForEvent('filechooser')
  await page.keyboard.press('Enter')
  const chooser = await choosing
  await chooser.setFiles({
    name: fileName,
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(restorationLas()),
  })
  await expect(picker(page)).toContainText('80 returns')
  for (const name of ['Source elevation', 'Normalized height', 'Cancel', 'Open in 3D']) {
    await page.keyboard.press('Tab')
    await expect(button(page, name)).toBeFocused()
  }
  await expect(button(page, 'Open in 3D')).toBeInViewport()
  await page.keyboard.press('Enter')
  await expectSelected(plot(page), 'local', { timeout: 60_000 })
  await expect(plot(page)).toBeFocused()
  await expect(stage(page)).toBeVisible()
  await expect(page).toHaveURL(path)
  // Adding the local plot makes this a searchable menu. Its input unmounts
  // when the picker opens, so Cancel must return focus to the plot trigger.
  await page.keyboard.press('Enter')
  await expect(page.getByRole('combobox', { name: 'Search Forest plot' })).toBeFocused()
  await page.keyboard.type('potree')
  await expect(page.getByRole('option', { name: /Open Potree 2/ })).toBeVisible()
  await page.keyboard.press('Enter')
  await checkPicker(page, 'Potree 2')
  await button(page, 'Cancel').press('Enter')
  await expect(plot(page)).toBeFocused()
  await expectSelected(plot(page), 'local')
  expect(requests).toEqual({ cores: [], unexpected: [] })
})

test('a missing linked survey offers the file action without downloading a substitute plot', async ({
  page,
  baseURL,
}) => {
  const requests = await enter(page, new URL(path + '#plot=3792&file=potree', baseURL))
  await checkPicker(page, 'Potree 2')
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(path + '#plot=3792')
  await expect(page.getByText(/needs the local survey file/)).toBeVisible()
  await expect(button(page, 'Open survey file…')).toBeFocused()
  expect(requests).toEqual({ cores: [], unexpected: [] })
})
