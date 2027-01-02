import { expect, test, type Locator } from '@playwright/test'
import { choose, expectSelected } from './styled-select'

test.use({
  serviceWorkers: 'block',
  hasTouch: true,
  viewport: { width: 1280, height: 820 },
  launchOptions: {
    ...(process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH
      ? { executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH }
      : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing'],
  },
})
test.setTimeout(120_000)

// Observe the canvas handler before the modal's separate page-scroll lock.
function wheel(canvas: Locator, modifier: 'none' | 'ctrl' | 'meta') {
  return canvas.evaluate((el, key) => {
    const box = el.getBoundingClientRect()
    let consumed: boolean | null = null
    el.addEventListener(
      'wheel',
      (event) => {
        consumed = event.defaultPrevented
      },
      { once: true },
    )
    el.dispatchEvent(
      new WheelEvent('wheel', {
        clientX: box.x + box.width / 2,
        clientY: box.y + box.height / 2,
        deltaY: -120,
        ctrlKey: key === 'ctrl',
        metaKey: key === 'meta',
        bubbles: true,
        cancelable: true,
      }),
    )
    return consumed
  }, modifier)
}

test('finds a plot on the map, previews only that plot and opens it in the scene', async ({ page, baseURL }, info) => {
  const url = new URL('/dev/lidar/explorer/#plot=1-19', baseURL)
  const cores: string[] = []
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.routeWebSocket('**/*', () => {})
  // The basemap is offline here: the plots must not depend on it.
  await page.route('**/*', (route) => {
    const request = route.request()
    const target = new URL(request.url())
    if (target.protocol.startsWith('http') && target.origin !== url.origin) return route.abort()
    // A ?url module in development registers a file. The worker fetches the actual point core.
    if (['fetch', 'xhr'].includes(request.resourceType())) {
      const core = target.pathname.match(/\/(\d+-\d+)(?:-[^/]+)?\.(?:grid|json)$/)
      if (core) cores.push(core[1])
    }
    return route.continue()
  })
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  const open = page.getByRole('button', { name: 'Find plots', exact: true })
  const scene = page.locator('[aria-label="Interactive scene"] canvas')
  const dialog = page.getByRole('dialog', { name: 'Find plots', exact: true })
  const row = (id: string) => dialog.locator(`[data-plot="${id}"]`)
  const marker = (id: string) => dialog.locator(`[data-map-plot="${id}"]`)
  const card = dialog.getByRole('region', { name: 'Selected plot' })
  const canvas = card.getByRole('application')
  await expect(scene).toBeVisible({ timeout: 60000 })
  const before = await scene.elementHandle()
  await open.click()

  await expect(row('7-25')).toBeVisible()
  await expect(dialog.getByText('The online basemap could not load')).toBeVisible({ timeout: 20000 })
  await expect(dialog.getByRole('button', { name: /^Zoom to 7 plots/ })).toBeVisible()
  await expect(marker('nazko')).toHaveAccessibleName(/File needed/)
  await expect(card).toHaveCount(0)
  expect(cores).toEqual(['1-19'])
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(open).toBeFocused()
  expect(await before!.evaluate((el) => el.isConnected)).toBe(true)

  await open.click()
  await row('1-19').click()
  await expect(card).toContainText('Current plot')
  await expect(canvas).toHaveAccessibleName('BC core 1-19 by height above ground')
  await expect(card).toContainText('40,000 of 157,614 loaded returns')
  await expect(marker('1-19')).toHaveAttribute('aria-pressed', 'true')
  const initial = await canvas.screenshot()
  expect(await wheel(canvas, 'none')).toBe(false)
  expect(await wheel(canvas, 'ctrl')).toBe(true)
  await expect.poll(async () => !(await canvas.screenshot()).equals(initial)).toBe(true)
  expect(await wheel(canvas, 'meta')).toBe(true)
  await card.getByRole('button', { name: 'Reset preview camera' }).click()
  await card.getByRole('button', { name: 'Trees', exact: true }).click()
  const model = card.getByRole('combobox', { name: 'Preview tree model' })
  await expectSelected(model, 'sat')
  await choose(model, 'forainet')
  await expect(canvas).toHaveAccessibleName('BC core 1-19 by ForAINet tree ID')
  await card.getByRole('button', { name: 'Eye-dome lighting' }).click()
  await expect(card.getByRole('alert')).toHaveCount(0)
  expect(cores).toEqual(['1-19'])
  await info.attach('finder-trees', { body: await dialog.screenshot(), contentType: 'image/png' })
  await row('nazko').click()
  await expect(card).toContainText('Needs a local file')
  await expect(card.getByRole('button', { name: 'Open plot' })).toHaveCount(0)

  await page.setViewportSize({ width: 360, height: 720 })
  await dialog.getByRole('button', { name: 'List', exact: true }).tap()
  await row('7-25').tap()
  await expect(canvas).toHaveAccessibleName('BC core 7-25 by height above ground')
  await expect(card).toContainText('40,000 of 113,727 loaded returns')
  expect(cores).toEqual(['1-19', '7-25'])
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientWidth <= innerWidth)).toBe(true)
  await info.attach('finder-phone', { body: await dialog.screenshot(), contentType: 'image/png' })
  await card.getByRole('button', { name: 'Open plot', exact: true }).tap()
  await expect(dialog).toHaveCount(0)
  await expectSelected(page.getByLabel('Forest plot', { exact: true }), '7-25')
  await expect(scene).toBeVisible()
  expect([...new Set(cores)]).toEqual(['1-19', '7-25'])
  expect(errors).toEqual([])
})
