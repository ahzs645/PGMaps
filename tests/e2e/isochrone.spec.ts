import { expect, test, type Page } from '@playwright/test'
import { choose } from './styled-select'

test.use({
  contextOptions: { reducedMotion: 'reduce' },
  launchOptions: {
    executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  },
})

async function openDemo(page: Page) {
  // Exercise the real, local network with optional contextual tiles unavailable.
  await page.route('https://**', (route) => route.abort())
  await page.goto('/dev/isochrone')
  await expect(page.getByRole('button', { name: 'Zoom in' })).toBeVisible()
  const dot = page.getByRole('slider', { name: 'Drag to set walking time' })
  await expect(dot).toHaveAttribute('aria-valuenow', '15')
  const box = (await dot.boundingBox())!
  return { dot, x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

test('Appearance updates the walking cards and map controls without losing the walk', async ({ page }) => {
  test.setTimeout(90000)
  await page.emulateMedia({ colorScheme: 'light' })
  const { dot } = await openDemo(page)
  const panel = page.locator('.walk-panel')
  const tools = page.locator('.walk-tools')
  const chip = page.getByRole('button', { name: 'Clear walking time' })
  const row = page.locator('.walk-result').first()
  await expect(panel).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(tools).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await dot.press('PageUp')
  await row.click()
  await page.getByRole('button', { name: 'Appearance', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Appearance' })
  await choose(dialog.getByRole('combobox', { name: 'Theme preset' }), 'Forest')
  await dialog.getByRole('button', { name: 'Apply theme', exact: true }).click()
  await expect(panel).toHaveCSS('border-radius', '14px')
  await expect(chip).toHaveCSS('background-color', 'rgb(33, 100, 71)')
  await expect(row).toHaveCSS('background-color', 'rgb(220, 236, 225)')
  await page.getByRole('button', { name: 'Toggle theme', exact: true }).click()
  for (const card of [
    panel,
    tools,
    page.locator('.walk-notice'),
    page.getByRole('textbox', { name: 'Search places' }),
  ]) {
    await expect(card).toHaveCSS('background-color', 'rgb(24, 40, 34)')
  }
  await expect(chip).toHaveCSS('background-color', 'rgb(145, 210, 168)')
  // The slider lives outside the toolkit wrapper. Its unfilled track needs the host CSS too.
  await expect(page.locator('.walk-budget .bg-primary\\/20')).toHaveCSS('background-color', 'rgba(145, 210, 168, 0.2)')
  await expect(row).toHaveCSS('background-color', 'rgb(38, 75, 57)')
  await expect(row).toHaveAttribute('aria-pressed', 'true')
  await expect(dot).toHaveAttribute('aria-valuenow', '20')
  await expect(page.getByRole('button', { name: 'Start here' })).toBeVisible()
})

test('drag previews the time, release filters search, and clearing restores all places', async ({ page }) => {
  test.setTimeout(90000)
  const { dot, x, y } = await openDemo(page)
  const search = page.getByRole('textbox', { name: 'Search places' })
  await search.fill('Golden Gate Bridge')
  await expect(page.getByText('0 places within reach')).toBeVisible()
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 140, y)
  await expect(page.locator('.walk-tip')).toContainText('min')
  await page.mouse.move(x + 310, y)
  await expect(dot).toHaveAttribute('aria-valuenow', '60')
  expect((await dot.boundingBox())!.x).toBeCloseTo(x - 24, 0)
  await page.mouse.up()
  await expect(page.locator('.walk-tip')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Clear walking time' })).toContainText('1 hr')
  await page.getByRole('button', { name: 'Open walking results table' }).click()
  const table = page.locator('[data-panel="data-table-panel"]')
  await expect(table.getByText(/Golden Gate Bridge Welcome Center/).first()).toBeVisible()
  await expect(table.getByText('The Outpost')).toHaveCount(0)
  await table.getByRole('button', { name: /close/i }).first().click()
  await page.locator('.walk-result').filter({ hasText: 'Welcome Center' }).first().click()
  await expect(page.getByRole('button', { name: 'Start here' })).toBeVisible()
  await page.getByRole('button', { name: 'Dismiss' }).click()
  await dot.press('Home')
  await expect(dot).toHaveAttribute('aria-valuenow', '1')
  await expect(page.getByText('0 places within reach')).toBeVisible()
  await page.getByRole('button', { name: 'Clear walking time' }).click()
  await expect(page.getByRole('button', { name: 'Add time limit' })).toBeVisible()
  await expect(page.locator('.walk-result').first()).toBeVisible()
  await page.getByRole('button', { name: 'Prince George' }).click()
  await expect(page.getByRole('button', { name: 'City Hall', exact: true })).toBeVisible()
  await expect(search).toHaveValue('')
  await expect(dot).toHaveAttribute('aria-valuenow', '15')
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  test('the walking tools have separate 44 px touch targets', async ({ page }) => {
    await openDemo(page)
    const controls = page.locator('.walk-zoom button')
    // Named, so a button added to the map says which one still needs its touch target checked.
    await expect
      .poll(() => controls.evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label'))))
      .toEqual([
        'Zoom in',
        'Zoom out',
        'Reset bearing to north',
        'Switch to 2D',
        'Recenter on start',
        'Use my location',
        'Save this map as a web page',
      ])
    const hit = await controls.evaluateAll((buttons) =>
      buttons.every((button) => {
        const { x, y, width, height } = button.getBoundingClientRect()
        return (
          width === 36 &&
          height === 36 &&
          [-21, 21].every(
            (offset) =>
              button.contains(document.elementFromPoint(x + width / 2, y + height / 2 + offset)) &&
              button.contains(document.elementFromPoint(x + width / 2 + offset, y + height / 2)),
          )
        )
      }),
    )
    expect(hit).toBe(true)
  })

  test('location stays inside coverage and the dot remains usable in landscape', async ({ page, context }) => {
    test.setTimeout(90000)
    await context.grantPermissions(['geolocation'])
    await context.setGeolocation({ latitude: 37.8, longitude: -122.45 })
    const { dot } = await openDemo(page)
    const locate = page.getByRole('button', { name: 'Use my location' })
    await locate.tap()
    await expect(page.getByRole('button', { name: 'My location', exact: true })).toBeVisible()
    await context.setGeolocation({ latitude: 40, longitude: -70 })
    await locate.tap()
    await expect(page.getByText(/within 200 m/)).toBeVisible()
    await page.getByRole('button', { name: 'Reset walk' }).tap()
    await expect(page.getByRole('button', { name: 'Presidio', exact: true })).toBeVisible()
    await page.setViewportSize({ width: 568, height: 320 })
    await dot.tap()
    const box = (await dot.boundingBox())!
    await page.mouse.move(box.x + 24, box.y + 24)
    await page.mouse.down()
    await page.mouse.move(box.x + 24, box.y - 106)
    await page.mouse.up()
    await expect(dot).toHaveAttribute('aria-valuenow', '60')
  })

  test('touch drag holds the origin fixed, cancels cleanly and commits on release', async ({ page }) => {
    test.setTimeout(90000)
    await page.emulateMedia({ colorScheme: 'dark' })
    const { dot, x, y } = await openDemo(page)
    await expect(page.locator('.walk-panel')).toHaveCSS('background-color', 'rgb(23, 23, 23)')
    const session = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', distance = 0) =>
      session.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y: y - distance }],
      })
    await touch('touchStart')
    await touch('touchMove', 72)
    await expect(page.locator('.walk-tip')).toBeVisible()
    await expect(page.locator('.walk-tip')).toHaveCSS('background-color', 'rgb(23, 23, 23)')
    expect((await dot.boundingBox())!.y).toBeCloseTo(y - 24, 0)
    await touch('touchCancel')
    await expect(dot).toHaveAttribute('aria-valuenow', '15')
    await touch('touchStart')
    await touch('touchMove', 170)
    await touch('touchEnd')
    await expect(dot).toHaveAttribute('aria-valuenow', '60')
    await expect(page.locator('.walk-tip')).toHaveCount(0)
    await page.getByRole('button', { name: /places within reach/ }).tap()
    await page.locator('.walk-result').first().tap()
    await expect(page.getByRole('button', { name: 'Start here' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  })
})
