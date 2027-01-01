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

test('previews only the requested catalogue plot and opens the selected core in Points', async ({
  page,
  baseURL,
}, info) => {
  const url = new URL('/dev/lidar/explorer/#plot=1-19&panel=catalog', baseURL)
  const cores: string[] = []
  const unexpected: string[] = []
  page.on('pageerror', (e) => unexpected.push(e.message))
  await page.routeWebSocket('**/*', () => {})
  await page.route('**/*', (route) => {
    const request = route.request()
    const target = new URL(request.url())
    if (target.origin !== url.origin || request.method() !== 'GET') {
      unexpected.push(request.method() + ' ' + target.pathname)
      return route.abort()
    }
    // A ?url module in development registers a file. The worker fetches the actual point core.
    if (['fetch', 'xhr'].includes(request.resourceType())) {
      const core = target.pathname.match(/\/(\d+-\d+)(?:-[^/]+)?\.(?:grid|json)$/)
      if (core) cores.push(core[1])
    }
    return route.continue()
  })
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  const trigger = (id: string) => page.getByRole('button', { name: 'Preview 3D · BC core ' + id, exact: true })
  const dialog = page.getByRole('dialog', { name: '3D preview', exact: true })
  const canvas = dialog.getByRole('application')
  const forestPlot = page.getByLabel('Forest plot', { exact: true })
  await expect(trigger('1-19')).toBeVisible({ timeout: 60000 })
  await expect(dialog).toHaveCount(0)
  expect(cores).toEqual(['1-19'])
  await trigger('1-19').press('Enter')
  await expect(canvas).toHaveAccessibleName('BC core 1-19 by height above ground')
  await expect(dialog).toContainText('40,000 of 157,614 loaded returns')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  const initial = await canvas.screenshot()
  expect(await wheel(canvas, 'none')).toBe(false)
  expect(await wheel(canvas, 'ctrl')).toBe(true)
  await expect.poll(async () => !(await canvas.screenshot()).equals(initial)).toBe(true)
  expect(await wheel(canvas, 'meta')).toBe(true)
  await dialog.getByRole('button', { name: 'Reset preview camera' }).click()
  await dialog.getByRole('button', { name: 'Trees', exact: true }).click()
  const model = dialog.getByRole('combobox', { name: 'Preview tree model' })
  await expectSelected(model, 'sat')
  await choose(model, 'forainet')
  await expect(canvas).toHaveAccessibleName('BC core 1-19 by ForAINet tree ID')
  await dialog.getByRole('button', { name: 'Eye-dome lighting' }).click()
  await canvas.press('ArrowRight')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await info.attach('catalogue-trees', { body: await dialog.screenshot(), contentType: 'image/png' })
  await dialog.getByRole('button', { name: 'Close 3D preview' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(trigger('1-19')).toBeFocused()
  expect(cores).toEqual(['1-19'])

  await page.setViewportSize({ width: 360, height: 720 })
  await page.locator('[data-plot="7-25"]').click()
  await expect(trigger('7-25')).toBeVisible()
  expect(cores).toEqual(['1-19'])
  await trigger('7-25').tap()
  await expect(canvas).toHaveAccessibleName('BC core 7-25 by height above ground')
  await expect(dialog).toContainText('40,000 of 113,727 loaded returns')
  expect(cores).toEqual(['1-19', '7-25'])
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientWidth <= innerWidth)).toBe(true)
  await info.attach('catalogue-mobile', { body: await dialog.screenshot(), contentType: 'image/png' })
  await dialog.getByRole('button', { name: 'Open Points', exact: true }).tap()
  await expect(dialog).toHaveCount(0)
  await expectSelected(forestPlot, '7-25')
  await expect(page.locator('[aria-label="Interactive scene"] canvas')).toBeVisible()
  expect([...new Set(cores)]).toEqual(['1-19', '7-25'])
  expect(unexpected).toEqual([])
})
