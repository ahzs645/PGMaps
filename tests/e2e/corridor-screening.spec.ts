import { test, expect, type Page } from '@playwright/test'
import { decode } from 'fast-png'
import { graphs, openFigure } from './figure-menu'

const url = '/dev/corridor?view=screening'
const sheet = /\/bc\.bin(?:-[\w-]+)?\.gz$/
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const result = (page: Page) => page.getByRole('region', { name: 'Final screening result' })
const ready = (page: Page) => expect(page.locator('[data-map-scale]')).toContainText(/km/, { timeout: 90000 })

test.describe('Corridor · wind and solar screening', () => {
  test.use({
    serviceWorkers: 'block',
    viewport: { width: 1280, height: 780 },
    deviceScaleFactor: 0.85,
  })
  test.setTimeout(180000)
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
  })

  test('the six layers render, captions follow scrolling and overlapping passes count once', async ({ page }) => {
    let downloads = 0
    page.on('request', (r) => {
      if (sheet.test(r.url())) downloads++
    })
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(url)
    await ready(page)
    await expect(result(page)).toContainText('144,375 km²')
    await expect(result(page)).toContainText('4,700 cells unscored')
    await expect(page.getByText(/Counting the 7,576/)).toBeVisible()
    const canvas = page.locator('.bc-scene canvas:not([hidden])')
    await expect(canvas).toHaveAttribute('aria-label', 'Stacked BC screening layers')
    const image = decode(await canvas.screenshot())
    let amber = 0,
      pink = 0
    for (let i = 0; i < image.data.length; i += image.channels) {
      const r = image.data[i],
        g = image.data[i + 1],
        b = image.data[i + 2]
      if (r > 155 && r > g && g > b + 18) amber++
      if (r > 150 && r > g + 40 && b > g + 18) pink++
    }
    expect(amber).toBeGreaterThan(100)
    expect(pink).toBeGreaterThan(100)
    const pixelsPerKm = () =>
      page
        .locator('[data-map-scale]')
        .evaluate(
          (node) =>
            (1000 * node.querySelector('button > :last-child')!.getBoundingClientRect().width) /
            Number(node.getAttribute('data-map-scale')),
        )
    const baseline = await pixelsPerKm()
    await button(page, 'Zoom in').click()
    await expect.poll(pixelsPerKm).toBeGreaterThan(baseline * 1.45)
    await button(page, 'Fit British Columbia').click()
    await expect.poll(pixelsPerKm).toBeCloseTo(baseline, 2)
    const first = button(page, 'Step 1 · Terrain')
    await button(page, 'Start from terrain').click()
    await expect(first).toHaveAttribute('aria-current', 'step')
    await button(page, 'Next stage').click()
    await expect(page).toHaveURL(/stage=wind/)
    await page.locator('.bc-captions').evaluate((element) => {
      element.scrollTop = element.clientHeight * 2
    })
    await expect(page).toHaveURL(/stage=solar/)
    await button(page, 'Step 4 · Line reach').click()
    await expect(page.getByText(/154,982 km² also lie/)).toBeVisible()
    await button(page, 'Step 5 · Exclusions').click()
    await expect(page.getByText(/remove 10,607 km²/)).toBeVisible()
    await button(page, 'Step 6 · Result').click()
    await button(page, 'Wind').click()
    await expect(result(page)).toContainText('37,871 km²')
    await button(page, 'Solar').click()
    await expect(result(page)).toContainText('114,080 km²')
    await button(page, 'Either').click()
    await expect(result(page)).toContainText('144,375 km²')
    await page.getByRole('checkbox', { name: 'Exclude BC protected lands' }).uncheck()
    await expect(result(page)).toContainText('154,982 km²')
    await button(page, 'Reset criteria').click()
    await expect(result(page)).toContainText('144,375 km²')
    expect(downloads).toBe(1)
    expect(errors).toEqual([])
  })

  test('a PG reading, a new limit and a GraphKit selection share one URL', async ({ page }) => {
    await page.goto(url + '&plan=1')
    await ready(page)
    await button(page, 'Inspect Prince George').click()
    const reading = page.getByRole('region', { name: 'Grid cell inspection' })
    await expect(reading).toContainText('Below resource minimum')
    await expect(reading).toContainText('4.8 m/s')
    await expect(reading).toContainText('1,000–1,100 kWh/kWp')
    await page.getByRole('slider', { name: 'Annual solar yield' }).press('ArrowLeft')
    await expect(reading).toContainText('Passes this screen')
    await expect(page).toHaveURL(/solar=1000/)
    await page.reload()
    await ready(page)
    await expect(reading).toContainText('Passes this screen')
    const grid = page.getByTestId('screening-grid')
    await grid.press('ArrowRight')
    await expect(page).toHaveURL(/cell=1206233/)
    await grid.press('Escape')
    await expect(reading).toHaveCount(0)
    await button(page, 'Reset criteria').click()
    const chart = graphs(page.locator('.bc-chart')).first()
    const graph = chart.getByRole('slider')
    await graph.press('End')
    await graph.press('Enter')
    await expect(page.getByRole('slider', { name: 'Line reach' })).toHaveValue('100')
    await expect(result(page)).toContainText('244,734 km²')
    await openFigure(chart)
    await expect(button(page, 'Edit report figure')).toBeVisible()
  })

  test('a failed download can be retried, and the map works without WebGL on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => {
      const normal = HTMLCanvasElement.prototype.getContext
      Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
        value: function (...args: unknown[]) {
          if (args[0] === 'webgl2') return null
          return Reflect.apply(normal, this, args)
        },
      })
    })
    await page.route(sheet, (route) => route.fulfill({ status: 503 }), { times: 1 })
    await page.goto(url)
    await expect(page.getByRole('alert')).toContainText('Couldn’t load the BC screening grid', { timeout: 80000 })
    await button(page, 'Retry').click()
    await ready(page)
    await expect(page.getByText('2D map · 3D unavailable')).toBeVisible()
    const map = page.locator('.bc-scene canvas:not([hidden])')
    await expect(map).toHaveAttribute('aria-label', 'BC screening map')
    const bounds = await map.boundingBox()
    await map.click({ position: { x: bounds!.width * 0.48, y: bounds!.height * 0.45 } })
    await expect(page.getByRole('region', { name: 'Grid cell inspection' })).toContainText('Nearest line')
    await button(page, 'Close cell inspection').click()
    await button(page, 'Data and method').click()
    await expect(page.getByRole('dialog')).toContainText('943,251 km²')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await button(page, 'Adjust screening criteria').click()
    await expect(page.getByRole('slider', { name: 'Wind at 100 m' })).toBeInViewport()
    await button(page, 'Back to map').click()
    await expect(page.getByRole('heading', { name: 'Wind & solar' })).toBeInViewport()
    const overflow = await page.getByTestId('bc-screening').evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })
})
