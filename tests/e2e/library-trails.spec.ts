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
