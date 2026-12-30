import { expect, test, type Page } from '@playwright/test'
import { skiMapPath, type FieldSkiMessage } from '../../src/pages/dev-ski-hills/fieldMap'
import { choose, expectSelected } from './styled-select'

test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 } })
// A software-rendered browser may have to initialise the map twice around the terrain view.
test.setTimeout(180_000)

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const run = (page: Page) => page.getByLabel('Downhill run', { exact: true })
const terrain = (page: Page) => page.getByTestId('fall-terrain')
const ready = (page: Page) => expect(terrain(page)).toHaveAttribute('data-renderer', /^(3d|plan)$/, { timeout: 60_000 })

test('loads only local files, inspects every section and reuses the hill when offline', async ({ page }) => {
  const external: string[] = [],
    errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('https://**', (route) => {
    external.push(route.request().url())
    return route.abort()
  })
  await page.goto('/dev/ski-hills/?hill=revelstoke&show=fall-line&item=the-last-spike')
  await ready(page)
  await expectSelected(run(page), 'the-last-spike')
  const section = page.getByLabel('Run section', { exact: true })
  await expect(section).toContainText('1 of 5')
  // Nothing on this hill should depend on any further request.
  await page.context().setOffline(true)
  try {
    await choose(section, { label: /Section 5 of 5/ })
    await expect(page).toHaveURL(/way=\d+/)
    await expect(section).toContainText('5 of 5')
    await terrain(page)
      .locator('canvas')
      .last()
      .evaluate((node) => node.setAttribute('data-persist', 'yes'))
    const slider = page.getByRole('slider', { name: 'Position down this section' })
    await slider.press('End')
    await expect(page.getByTestId('fall-reading')).toContainText('100 m')
    await slider.press('Home')
    await expect(slider).toHaveAttribute('aria-valuenow', '0')
    await button(page, 'Drop balls').click()
    await expect(page.getByText(/of 15 stayed inside/)).toBeVisible()
    await button(page, 'Snow').click()
    await expect(button(page, 'Snow')).toHaveAttribute('aria-pressed', 'true')
    const depth = page.getByLabel('Simulated snow depth', { exact: true })
    await choose(depth, { value: 'reported' })
    await expect(page.getByRole('link', { name: /Base reported \d{4}-\d{2}-\d{2}/ })).toBeVisible()
    await choose(depth, { value: '2' })
    await expectSelected(depth, '2')
    await button(page, 'Drop again').click()
    await button(page, 'Clear balls').click()
    await button(page, 'Whole hill').click()
    await expect(page.getByText('Select a line to explore its run')).toBeVisible()
    await button(page, 'Return to run').click()
    await choose(run(page), { value: '007' })
    await expect(section).toHaveCount(0)
    await expect(page).not.toHaveURL(/way=/)
    await expect(page).toHaveURL(/item=007/)
    await expect(terrain(page).locator('[data-persist]')).toHaveCount(1)
    await button(page, 'Rank by Sideways').click()
    await expect(page.getByRole('heading', { name: /Sideways ·/ })).toBeVisible()
    await button(page, 'Rank by Sideways').click()
    await button(page, 'How to read a fall line').click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(terrain(page)).toBeVisible()
    if ((await terrain(page).getAttribute('data-renderer')) === '3d') {
      await terrain(page).locator('canvas').first().dispatchEvent('webglcontextlost')
      await expect(terrain(page)).toHaveAttribute('data-renderer', 'plan')
      await slider.press('End')
      await expect(slider).not.toHaveAttribute('aria-valuenow', '0')
    }
    expect(external).toEqual([])
    expect(errors).toEqual([])
  } finally {
    await page.context().setOffline(false)
  }
})

test('opens a selected unnamed run, follows it and returns to that run on the winter map', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('https://**', (route) => route.abort())
  // Open the terrain model from the flat winter map and preserve that map choice on return.
  await page.goto('/dev/ski-hills/?hill=hart&view=2d&item=way-1429139067')
  await button(page, 'Explore fall line').click()
  await ready(page)
  await expectSelected(run(page), 'way-1429139067')
  await expect(run(page)).toContainText('Easy run 1')
  const slider = page.getByRole('slider', { name: 'Position down this section' })
  await button(page, 'Follow run').click()
  await expect(slider).not.toHaveAttribute('aria-valuenow', '0')
  await button(page, 'Pause').click()
  await button(page, 'Next run').click()
  await expect(run(page)).not.toHaveAttribute('data-value', 'way-1429139067')
  await button(page, 'Previous run').click()
  await button(page, 'Back to map').click()
  await expect(page).not.toHaveURL(/show=fall-line/)
  await expect(page).toHaveURL(/view=2d/)
  await expect(page).toHaveURL(/item=way-1429139067/)
  await expect(button(page, 'Explore fall line')).toBeVisible()
  await button(page, 'Back to the list').click()
  await expect(button(page, 'Explore fall lines')).toBeVisible()
  await expect(page.getByRole('button', { name: /Export trail map/ })).toBeVisible()
  expect(errors).toEqual([])
})

test.describe('small screens', () => {
  test.use({ viewport: { width: 375, height: 750 }, hasTouch: true, isMobile: true })

  test('keeps the controls usable without WebGL and warns about interpolated ground', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = new Proxy(original, {
        apply(target, self, args) {
          return args[0] === 'webgl2' ? null : Reflect.apply(target, self, args)
        },
      })
    })
    await page.route('https://**', (route) => route.abort())
    await page.goto('/dev/ski-hills/?hill=troll&show=fall-line&item=bambi')
    await ready(page)
    await expect(terrain(page)).toHaveAttribute('data-renderer', 'plan')
    await expect(page.getByText(/30 m terrain/)).toBeVisible()
    await expect(button(page, 'Follow run')).toHaveCount(0)
    const strip = page.getByTestId('fall-explorer').locator('canvas[aria-hidden="true"]')
    const box = await strip.boundingBox()
    if (!box) throw new Error('The run strip is missing')
    await page.touchscreen.tap(box.x + box.width * 0.7, box.y + box.height / 2)
    const slider = page.getByRole('slider', { name: 'Position down this section' })
    await expect(slider).not.toHaveAttribute('aria-valuenow', '0')
    await expect(slider).toHaveAttribute('aria-valuetext', /pitch/)
    const reading = page.getByTestId('fall-reading')
    const before = await reading.boundingBox()
    await button(page, 'Drop balls').tap()
    await expect(page.getByText(/stayed inside/)).toBeVisible()
    await expect.poll(() => reading.boundingBox()).toEqual(before)
    await page.setViewportSize({ width: 667, height: 375 })
    await expect.poll(async () => (await terrain(page).boundingBox())?.height).toBeGreaterThan(150)
    await button(page, 'Zoom in').tap()
    await button(page, 'Reset run view').tap()
    await button(page, 'Clear balls').tap()
    await page.setViewportSize({ width: 375, height: 750 })
    await button(page, 'Details').tap()
    const dialog = page.getByRole('dialog')
    await choose(dialog.getByLabel('Ski hill', { exact: true }), { value: 'hart' })
    await expect(page).toHaveURL(/hill=hart/)
    await ready(page)
    await expect(page.getByText(/30 m terrain/)).toHaveCount(0)
    await choose(run(page), { value: 'way-1429139067' })
    await expect(run(page)).toContainText('Easy run 1')
    await button(page, 'Back to map').tap()
    await expect(page).not.toHaveURL(/show=fall-line/)
  })

  test('Field can open a run and receives the selection back', async ({ page }) => {
    const messages: FieldSkiMessage[] = []
    await page.exposeFunction('receiveSkiMessage', (data: string) => messages.push(JSON.parse(data)))
    await page.addInitScript(() => {
      const host = window as Window & typeof globalThis & { receiveSkiMessage(data: string): void }
      Object.assign(window, { ReactNativeWebView: { postMessage: (data: string) => host.receiveSkiMessage(data) } })
    })
    await page.route('https://**', (route) => route.abort())
    await page.goto(skiMapPath({ hill: 'hart', item: 'way-1429139067' }, 'fall-line'))
    await ready(page)
    await expect(page.locator('[data-ski-fall-line]')).toBeVisible()
    await expect(button(page, 'Main menu')).toHaveCount(0)
    await choose(run(page), { value: 'way-1429139071' })
    await expect.poll(() => messages).toContainEqual({ type: 'ski-selection', hill: 'hart', item: 'way-1429139071' })
  })
})

test('keeps the explorer off Nordic and summer maps even with a copied winter address', async ({ page }) => {
  await page.route('https://**', (route) => route.abort())
  for (const query of ['hill=otway', 'hill=hart&season=summer']) {
    await page.goto('/dev/ski-hills/?show=fall-line&' + query)
    await expect(page.getByRole('group', { name: 'Season' })).toBeVisible({ timeout: 40000 })
    await expect(page.getByTestId('fall-explorer')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Explore fall line/ })).toHaveCount(0)
  }
})
