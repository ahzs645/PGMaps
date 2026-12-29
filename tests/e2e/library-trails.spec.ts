import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { choose } from './styled-select'

test.use({ viewport: { width: 1360, height: 890 } })

test('a GPX link needs a preview and a saved route survives reload', async ({ page }) => {
  const url = 'https://example.org/trail.gpx'
  await page.route(url, (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/gpx+xml',
      body: '<gpx version="1.1"><rte><name>Birch path</name><rtept lat="54" lon="-122"/><rtept lat="54.01" lon="-122"/></rte></gpx>',
    }),
  )
  await page.goto('/library?view=trails')
  await page.getByLabel('Paste a share link').fill(url)
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(page.getByTestId('library-import-preview')).toBeVisible()
  await expect(page.getByText('Items (0)', { exact: true })).toBeVisible()
  await page.getByTestId('library-import-save').click()
  await expect(page.getByText('1 saved', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByText('Birch path', { exact: true }).click()
  await page.getByRole('button', { name: 'Save out-and-back copy' }).click()
  await expect(page.getByText('Out and back · Birch path', { exact: true })).toBeVisible()
})

test('a loop drawn on the Library map exports its closing leg', async ({ page }) => {
  await page.goto('/library')
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await click('Trails')
  await click('Draw trail')
  await page.getByLabel('Trail name', { exact: true }).fill('New loop')
  await choose(page.getByLabel('Draw as'), 'Loop')
  const canvas = page.locator('.maplibregl-canvas').first()
  await expect(canvas).toHaveCSS('cursor', 'crosshair', { timeout: 15_000 })
  for (const [x, y] of [
    [300, 220],
    [420, 220],
    [360, 320],
  ])
    await canvas.click({ position: { x, y } })
  await click('Finish drawing')
  await click('Save trail')
  const downloaded = page.waitForEvent('download')
  await click('Export GPX')
  const gpx = await readFile(await (await downloaded).path(), 'utf8')
  const points = gpx.match(/<rtept [^>]+\/>/g)
  expect(points).toHaveLength(4)
  expect(points?.[0]).toEqual(points?.at(-1))
})

test.describe('phone-sized trail editor', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('taps update the collapsed panel and the trail can be saved from it', async ({ page }) => {
    await page.goto('/library?view=trails')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('Draw trail').click()
    await page.getByLabel('Trail name', { exact: true }).fill('Creek walk')
    await choose(page.getByLabel('Draw as'), 'Out and back')
    await expect(page.locator('.maplibregl-canvas').first()).toHaveCSS('cursor', 'crosshair', { timeout: 15_000 })
    await page.touchscreen.tap(135, 180)
    await page.touchscreen.tap(235, 250)
    await expect(page.getByText('2 points · Open panel to undo or save')).toBeVisible()
    await button('Show panel').click()
    await button('Save trail').click()
    await expect(page.getByRole('heading', { name: 'Creek walk' })).toBeVisible()
  })
})

test('BC guide previews a hike, keeps the original when editing, and exports credited GPX', async ({ page }) => {
  test.setTimeout(80000)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/library?view=trails')
  await button('Discover BC hikes').click()
  await page.getByLabel('Search BC hikes').fill('Shane Lake')
  await choose(page.getByLabel('Hike shape'), 'Loop')
  await page
    .getByRole('button', { name: /Shane Lake.*4.8 km/ })
    .first()
    .click()
  await expect(page.getByText('54 m', { exact: true })).toBeVisible()
  await expect(page.getByText('46 m', { exact: true })).toBeVisible()
  await expect(page.getByText('Technical grade unknown')).toBeVisible()
  await button('Save hike').click()
  await expect(page.getByRole('heading', { name: 'Shane Lake' })).toBeVisible()
  const download = page.waitForEvent('download')
  await button('Export GPX').click()
  const content = await readFile(await (await download).path(), 'utf8')
  expect(content).toContain('OpenStreetMap contributors')
  expect(content.match(/<rtept /g)).toHaveLength(100)
  await button('Edit a copy').click()
  await page.getByLabel('Trail name', { exact: true }).fill('My lake route')
  await page.getByLabel('Trail notes').fill('Meet at noon')
  await page.getByText('Enter coordinates or adjust points').click()
  await page.getByLabel('Point number', { exact: true }).fill('4')
  await page.getByLabel('Latitude, longitude', { exact: true }).fill('53.89, -122.84')
  await button('Replace point').click()
  await button('Reverse path').click()
  await button('Save trail').click()
  await expect(page.getByText('Meet at noon', { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByText('2 saved', { exact: true })).toBeVisible()
  await expect(page.getByText('Shane Lake', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('My lake route', { exact: true }).first()).toBeVisible()
})

test('phone-sized guide can save just the route without a network connection after loading', async ({
  page,
  context,
}) => {
  test.setTimeout(70000)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/library?view=trails')
  await page.getByRole('button', { name: 'Discover BC hikes' }).click()
  await page.getByLabel('Search BC hikes').fill('Shane Lake')
  await context.setOffline(true)
  await page
    .getByRole('button', { name: /Shane Lake.*4.8 km/ })
    .first()
    .click()
  await page.getByLabel('Include start and places').uncheck()
  await page.getByRole('button', { name: 'Save hike', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Export GPX', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Export with/ })).toHaveCount(0)
})

test('uphill direction, offline terrain, trip days and completion survive relaunch', async ({ page, context }) => {
  test.setTimeout(110000)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude: 49.37122, longitude: -123.09843, accuracy: 4 })
  await page.goto('/library?view=trails')
  await button('Discover BC hikes').click()
  await button('Search this map').click()
  await expect(page.getByText(/Trailheads in this map view/)).toBeVisible()
  await button('Near me').click()
  await expect(page.getByText(/Trailheads within 100 km/)).toBeVisible()
  await page.getByLabel('Search BC hikes').fill('Grouse Grind')
  const row = () => page.getByRole('button', { name: /Grouse Grind.*1.9 km/ }).first()
  await row().click()
  await button('Compare hike').click()
  await expect(page.getByText('Compare hikes · 1 of 3')).toBeVisible()
  await row().click()
  await button('Save hike').click()
  await expect(button('Edit a copy')).toBeDisabled()
  await expect(button('Save out-and-back copy')).toHaveCount(0)
  await expect(page.getByText(/Est. walk · 2/)).toBeVisible()
  await button('Terrain map').click()
  await button('Save terrain offline · BC guide').click()
  await expect(page.getByText(/Contours every/)).toBeVisible({ timeout: 20000 })
  await button('Plan days').click()
  await page.getByLabel('Stop name').fill('Test water')
  await page.getByLabel('Kilometres from start').fill('1')
  await button('Add water stop').click()
  await expect(page.getByText(/Test water · 1.00 km into day/)).toBeVisible()
  await button('Follow & record').click()
  await button('Navigate and record GPS').click()
  await expect(page.getByText(/GPS ±4 m/)).toBeVisible()
  await context.setGeolocation({ latitude: 49.3716, longitude: -123.0983, accuracy: 4 })
  await expect(page.getByText(/2 fixes/)).toBeVisible()
  await button('Save track and mark completed').click()
  await expect(page.getByText(/1 completed ·/)).toBeVisible()
  await page.reload()
  await page
    .getByRole('button', { name: /^Grouse Grind.*Point to point/ })
    .first()
    .click()
  await context.setOffline(true)
  await button('Terrain map').click()
  await expect(page.getByText(/Contours every/)).toBeVisible()
  await button('Before you go').click()
  await expect(page.getByText(/terrain saved/)).toBeVisible()
  await button('Check weather, fires and closures').click()
  await expect(page.getByText(/BC Parks advisories unavailable/)).toBeVisible()
})

test('moves draft points by dragging and saves connected sections without replacing the draft', async ({ page }) => {
  test.setTimeout(90000)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/library?view=trails')
  await button('Draw trail').click()
  await page.getByLabel('Trail name', { exact: true }).fill('Creek path')
  await page.getByText('Enter coordinates or adjust points').click()
  for (const coordinate of ['53.9, -122.85', '53.91, -122.84', '53.92, -122.83']) {
    await page.getByLabel('Latitude, longitude', { exact: true }).fill(coordinate)
    await button('Add point').click()
  }
  await button('Drag, snap, split or join').click()
  const svg = page.getByLabel('Drag a route point')
  await svg.scrollIntoViewIfNeeded()
  const b = (await svg.boundingBox())!
  const x = b.x + b.width / 2,
    y = b.y + b.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 22, y + 4, { steps: 6 })
  await page.mouse.up()
  await expect(page.getByText(/Point 2 of 3/)).toBeVisible()
  await expect(button('Undo edit')).toBeEnabled()
  await button('Save split at selected point').click()
  await expect(page.getByText(/Both sections are in your library/).first()).toBeVisible()
  await button('Save trail').click()
  await expect(page.getByRole('heading', { name: 'Creek path', exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByText('3 saved', { exact: true })).toBeVisible()
})
